import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import media from "../../fixtures/blizzard/character-media.json";
import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import { ListedBody } from "@/components/roster/ListedCard";
import { Roster } from "@/components/roster/Roster";
import { lookupView, type LookupResult } from "@/lib/blizzard";
import { DEMO_LISTED_NAMES, demoLookup } from "@/lib/demoblizzard";
import { FailureMemo, gatedLookup, listedKey, lookupListed, type ListedProfile } from "@/lib/listed";
import { RateLimiter } from "@/lib/ratelimit";
import type { ListedCard, SyncedCard } from "@/lib/roster";

// Every answer is constructed (fixtures/blizzard/README.md); nothing reaches Blizzard.

const cards = (n: number): ListedCard[] =>
  Array.from({ length: n }, (_, i) => ({ region: "us", name: `Name${"abcdefghijklmnop"[i]} Second` }));

const OK: LookupResult = {
  status: "ok",
  cached: false,
  view: lookupView({ region: "us", first: "Sandgraal", second: "Rizzen" }, { profile, equipment, media }, "2026-12-21T10:00:00.000Z"),
};

describe("lookupListed", () => {
  it("looks up five listed characters and none are synced", async () => {
    const got = lookupListed(cards(5), { lookup: () => Promise.resolve(OK) });
    expect(got.size).toBe(5);
    for (const p of got.values()) expect((await p).status).toBe("ok");
  });

  it("bounds the lookups per view and says which were left for their own page", async () => {
    let asked = 0;
    const got = lookupListed(cards(15), {
      max: 12,
      lookup: () => {
        asked += 1;
        return Promise.resolve(OK);
      },
    });
    const all = await Promise.all([...got.values()]);
    expect(asked).toBe(12);
    expect(all.filter((a) => a.status === "skipped")).toHaveLength(3);
  });

  it("runs at most the limit at once", async () => {
    let now = 0;
    let peak = 0;
    const got = lookupListed(cards(10), {
      concurrency: 3,
      lookup: async () => {
        now += 1;
        peak = Math.max(peak, now);
        await new Promise((r) => setTimeout(r, 5));
        now -= 1;
        return OK;
      },
    });
    await Promise.all(got.values());
    expect(peak).toBeLessThanOrEqual(3);
    expect(peak).toBeGreaterThan(1);
  });

  it("keeps one failure to its own card", async () => {
    const list = cards(3);
    const got = lookupListed(list, {
      lookup: (q) => {
        if (q.first === "Nameb") return Promise.reject(new Error("secret-token-xyz"));
        if (q.first === "Namec") return Promise.resolve({ status: "busy" });
        return Promise.resolve(OK);
      },
    });
    const by = (i: number) => got.get(listedKey(list[i] as ListedCard)) as Promise<ListedProfile>;
    expect((await by(0)).status).toBe("ok");
    expect((await by(1)).status).toBe("unavailable");
    expect((await by(2)).status).toBe("busy");
  });

  it("refuses a name that is not two names without asking", async () => {
    let asked = 0;
    const bad = [{ region: "us", name: "Single" }];
    const got = lookupListed(bad, { lookup: () => {
        asked += 1;
        return Promise.resolve(OK);
      } });
    expect((await got.get(listedKey(bad[0] as ListedCard)))?.status).toBe("invalid");
    expect(asked).toBe(0);
  });

  it("answers the demo's five: ok, ok, no gear, below level 10, busy", async () => {
    const got = lookupListed(DEMO_LISTED_NAMES.map((name) => ({ region: "us", name })), { lookup: demoLookup });
    const statuses = await Promise.all([...got.values()].map(async (p) => (await p).status));
    expect(statuses).toEqual(["ok", "ok", "ok", "not-found", "busy"]);
    const mage = (await got.get("us/frostbolt demo")) as Extract<LookupResult, { status: "ok" }>;
    expect(mage.view.fields.find((f) => f.key === "class")?.value).toBe("Mage");
    const bare = (await got.get("us/plain gearless")) as Extract<LookupResult, { status: "ok" }>;
    expect(bare.view.items).toBeNull();
  });
});

describe("the listed card", () => {
  it("shows level, class, race, guild and when Blizzard was asked", () => {
    const html = renderToStaticMarkup(<ListedBody profile={OK} />);
    expect(html).toContain('data-testid="listed-level">30<');
    expect(html).toContain("Warlock");
    expect(html).toContain("Undead");
    expect(html).toContain("From Blizzard, fetched");
    expect(html).not.toMatch(/claimed/i);
  });

  it.each(["not-found", "busy", "unavailable"] as const)("says %s in the site's words", (status) => {
    const html = renderToStaticMarkup(<ListedBody profile={{ status }} />);
    expect(html).toContain(`data-status="${status}"`);
    expect(html).not.toMatch(/error|claimed/i);
  });

  it("shows the class icon and keeps the portrait when Blizzard gives one", async () => {
    const got = (await demoLookup({ region: "us", first: "Frostbolt", second: "Demo" }));
    const html = renderToStaticMarkup(<ListedBody profile={got} />);
    expect(html).toContain("classicon_mage");
    expect(html).toContain("listed-portrait");
  });

  it("explains a character below level 10", () => {
    expect(renderToStaticMarkup(<ListedBody profile={{ status: "not-found" }} />)).toContain("below level 10");
  });
});

describe("the roster", () => {
  const synced = (name: string): SyncedCard => ({
    id: name,
    name,
    realm: "Rizzen",
    region: "us",
    level: 30,
    classToken: null,
    cls: null,
    race: null,
    spec: null,
    itemLevel: null,
    gains: null,
    syncedAt: null,
    unreadable: false,
  });

  it("some synced and some listed: both kinds of card and no setup button", () => {
    const html = renderToStaticMarkup(
      <Roster result={{ kind: "ok", synced: [synced("Mine")], listed: cards(2) }} />,
    );
    expect(html.match(/data-testid="roster-card"/g)).toHaveLength(1);
    expect(html.match(/data-testid="roster-listed"/g)).toHaveLength(2);
    expect(html).not.toContain('data-testid="setup-button"');
    expect(html).not.toMatch(/claimed/i);
  });

  it("only listed characters: one setup button, after the cards", () => {
    const html = renderToStaticMarkup(<Roster result={{ kind: "ok", synced: [], listed: cards(2) }} />);
    expect(html.match(/data-testid="setup-button"/g)).toHaveLength(1);
    expect(html.indexOf("setup-button")).toBeGreaterThan(html.lastIndexOf('data-testid="roster-listed"'));
  });

  it("a list that could not be read and nothing synced: says only that it could not be read", () => {
    const html = renderToStaticMarkup(<Roster result={{ kind: "ok", synced: [], listed: null }} />);
    expect(html).toContain("roster-listed-unavailable");
    expect(html).not.toContain("roster-none");
    expect(html).not.toContain("lists no characters");
  });

  it("a list that was read and is empty, nothing synced: says Blizzard lists none", () => {
    const html = renderToStaticMarkup(<Roster result={{ kind: "ok", synced: [], listed: [] }} />);
    expect(html).toContain("roster-none");
    expect(html).not.toContain("roster-listed-unavailable");
    expect(html).toContain("lists no characters");
  });

  it("none listed and none synced: points to setup", () => {
    const html = renderToStaticMarkup(<Roster result={{ kind: "ok", synced: [], listed: [] }} />);
    expect(html).toContain("/me#setup");
  });

  it("an unreadable list keeps the page and says why", () => {
    const html = renderToStaticMarkup(<Roster result={{ kind: "ok", synced: [synced("Mine")], listed: null }} />);
    expect(html).toContain("roster-listed-unavailable");
    expect(html).not.toContain("roster-none");
  });
});

describe("the one quiet note for what Blizzard left out", () => {
  it("names only what the companion adds", async () => {
    const { missingNote } = await import("@/components/readiness/Lookup");
    expect(missingNote(["specialization", "item level of each item", "guild", "portrait"], true)).toBe(
      "Blizzard's public profile has no specialization or per-item levels for this character; the companion adds them.",
    );
    // Someone else's character (Search): no promise about a companion.
    expect(missingNote(["specialization", "item level of each item"])).toBe(
      "Blizzard's public profile has no specialization or per-item levels for this character.",
    );
    // With no average either, the page has no item level at all to contradict (M31-12).
    expect(missingNote(["average item level", "item level of each item"])).toBe(
      "Blizzard's public profile has no item levels for this character.",
    );
    expect(missingNote(["guild", "faction"])).toBeNull();
    expect(missingNote(["equipment"], true)).toBe("Blizzard's public profile has no gear for this character; the companion adds it.");
  });
});

describe("the bounds over repeated views", () => {
  const MISSING = { status: "not-found" } as const;

  it("asks Blizzard once for a character without a profile, however often the page is viewed", async () => {
    let calls = 0;
    const memo = new FailureMemo();
    const limiter = new RateLimiter(60, 60_000);
    let t = 1_000_000;
    const view = () =>
      lookupListed(cards(12), {
        live: true,
        memo,
        limiter,
        cached: () => false,
        now: () => t,
        lookup: () => {
          calls += 1;
          return Promise.resolve(MISSING);
        },
      });
    for (let i = 0; i < 5; i += 1) await Promise.all(view().values());
    expect(calls).toBe(12);
    // After the memory runs out (not-found: five minutes) it asks again, once.
    t += 5 * 60_000 + 1;
    await Promise.all(view().values());
    expect(calls).toBe(24);
  });

  it("remembers busy for about a minute only", async () => {
    let calls = 0;
    const memo = new FailureMemo();
    let t = 0;
    const ask = gatedLookup({
      live: true,
      memo,
      limiter: new RateLimiter(60, 60_000),
      cached: () => false,
      now: () => t,
      lookup: () => {
        calls += 1;
        return Promise.resolve({ status: "busy" });
      },
    });
    const q = { region: "us", first: "Aaa", second: "Bbb" } as const;
    await ask(q);
    await ask(q);
    expect(calls).toBe(1);
    t += 61_000;
    await ask(q);
    expect(calls).toBe(2);
  });

  it("puts uncached lookups on the limiter; a card says to try again and the rest answer", async () => {
    let calls = 0;
    const list = cards(5);
    const got = lookupListed(list, {
      live: true,
      memo: new FailureMemo(),
      limiter: new RateLimiter(3, 60_000),
      cached: () => false,
      key: "client",
      lookup: () => {
        calls += 1;
        return Promise.resolve(OK);
      },
    });
    const statuses = (await Promise.all([...got.values()])).map((a) => a.status);
    expect(calls).toBe(3);
    expect(statuses.filter((s) => s === "rate-limited")).toHaveLength(2);
    expect(statuses.filter((s) => s === "ok")).toHaveLength(3);
    expect(renderToStaticMarkup(<ListedBody profile={{ status: "rate-limited" }} />)).toContain("Try again shortly");
  });

  it("does not spend the limiter on an answer the cache holds", async () => {
    const limiter = new RateLimiter(1, 60_000);
    const ask = gatedLookup({ live: true, memo: new FailureMemo(), limiter, cached: () => true, lookup: () => Promise.resolve(OK) });
    const q = { region: "us", first: "Aaa", second: "Bbb" } as const;
    for (let i = 0; i < 5; i += 1) expect((await ask(q)).status).toBe("ok");
  });
});

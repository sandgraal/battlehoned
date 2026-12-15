import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";

import media from "../../fixtures/blizzard/character-media.json";
import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import token from "../../fixtures/blizzard/token.json";
import l30 from "../../fixtures/character/level-30/char-gear.json";
import l13 from "../../fixtures/reports/char-gear.json";
import { CompareTable } from "@/components/character/slots/BnetCompare";
import { CACHE_MAX_MS, CACHE_TTL_MS, LookupCache, lookupView, resetToken, type Fetch } from "@/lib/blizzard";
import { compareGear, compareWithBlizzard, type CompareDeps } from "@/lib/compare";
import { RateLimiter } from "@/lib/ratelimit";

// The Blizzard answers are the fixtures in `fixtures/blizzard/` (constructed;
// no recorded answer exists). `fetch` is a stand-in: nothing reaches Blizzard.

const ENV = { BLIZZARD_CLIENT_ID: "constructedclientid000000000001", BLIZZARD_CLIENT_SECRET: "constructedSECRETvalue0000000099" };
const NOW = new Date("2026-12-14T12:00:00Z");
const ITEMS =
  lookupView({ region: "us", first: "Sandgraal", second: "Rizzen" }, { profile, equipment, media }, NOW.toISOString())
    .items ?? [];

function deps(asked: string[] = [], over: Partial<CompareDeps> = {}): CompareDeps {
  const fetchFn: Fetch = (url) => {
    asked.push(url);
    const path = new URL(url).pathname;
    const body = url.includes("oauth")
      ? token
      : path.endsWith("/equipment")
        ? equipment
        : path.endsWith("/character-media")
          ? media
          : profile;
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  };
  return {
    env: ENV,
    fetch: fetchFn,
    now: () => NOW,
    cache: new LookupCache(),
    limiter: new RateLimiter(10, 60_000),
    store: { env: {} },
    ...over,
  };
}

const results = (rows: ReturnType<typeof compareGear>) => new Map(rows.map((r) => [r.slot, r.result]));

beforeEach(() => {
  resetToken();
});

describe("compareGear against the Blizzard fixture", () => {
  it("matches the level 30 save's five returned slots", () => {
    const got = results(compareGear(l30.body, ITEMS, "us"));
    for (const slot of ["HEAD", "SHIRT", "CHEST", "FEET", "RANGED"]) expect(got.get(slot), slot).toBe("same");
    expect(got.get("NECK")).toBe("synced-only");
    expect(got.has("OFF_HAND")).toBe(false);
  });

  it("finds the chest the level 13 save wears differently", () => {
    expect(results(compareGear(l13.body, ITEMS, "us")).get("CHEST")).toBe("different");
  });

  it("tells a random suffix apart by name, only where names are English", () => {
    const gear = { slots: [{ slot: 1, item_id: 10289, name: "Durable Hat of Frost Wrath" }] };
    expect(results(compareGear(gear, ITEMS, "us")).get("HEAD")).toBe("different");
    expect(results(compareGear(gear, ITEMS, "kr")).get("HEAD")).toBe("same");
    expect(results(compareGear({}, ITEMS, "us")).get("HEAD")).toBe("blizzard-only");
  });
});

describe("compareWithBlizzard", () => {
  it("asks for the synced report's names, says when, and keeps the answer at most 30 days", async () => {
    const asked: string[] = [];
    const d = deps(asked);
    const first = await compareWithBlizzard("sandgraal-rizzen", "a", d);
    expect(first).toMatchObject({ status: "ok", fetchedAt: NOW.toISOString(), cached: false });
    expect(asked.some((u) => u.startsWith("https://us.api.blizzard.com/profile/wow/character/sandgraal-rizzen/equipment"))).toBe(true);
    const calls = asked.length;
    expect(await compareWithBlizzard("sandgraal-rizzen", "a", d)).toMatchObject({ cached: true });
    expect(asked.length).toBe(calls);
    expect(CACHE_TTL_MS).toBeLessThanOrEqual(CACHE_MAX_MS);

    const html = renderToStaticMarkup(<CompareTable result={first} />);
    expect(html).toContain("fetched");
    expect(html).toContain("14 Dec 2026");
    expect(html).toContain("Blizzard Entertainment");
  });

  it("asks Blizzard nothing without a client, past the limit, or for an unknown character", async () => {
    const asked: string[] = [];
    expect(await compareWithBlizzard("sandgraal-rizzen", "a", deps(asked, { env: {} }))).toMatchObject({ status: "error" });
    expect(await compareWithBlizzard("nobody", "a", deps(asked))).toMatchObject({ status: "error" });
    const limited = deps(asked, { limiter: new RateLimiter(0, 60_000) });
    limited.limiter?.take("a", NOW.getTime());
    expect(await compareWithBlizzard("sandgraal-rizzen", "a", limited)).toMatchObject({ status: "error" });
    expect(asked).toEqual([]);
  });
});

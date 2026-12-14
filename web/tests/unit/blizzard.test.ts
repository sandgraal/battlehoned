import { beforeEach, describe, expect, it } from "vitest";

import media from "../../fixtures/blizzard/character-media.json";
import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import token from "../../fixtures/blizzard/token.json";
import {
  CACHE_MAX_MS,
  CACHE_TTL_MS,
  LookupCache,
  lookupCharacter,
  lookupCredentials,
  lookupView,
  parseLookup,
  profileUrl,
  renderUrl,
  REPLY_MAX_BYTES,
  resetToken,
  type Fetch,
  type LookupQuery,
} from "@/lib/blizzard";

// Every Blizzard answer here is constructed (fixtures/blizzard/README.md):
// no recorded profile answer exists. Nothing reaches Blizzard: `fetch` is a
// stand-in that answers from the fixtures and records every request.

const ENV = { BLIZZARD_CLIENT_ID: "constructedclientid000000000001", BLIZZARD_CLIENT_SECRET: "constructedSECRETvalue0000000099" };
const Q: LookupQuery = { region: "us", first: "Sandgraal", second: "Rizzen" };
const NOW = new Date("2026-12-14T12:00:00Z");

function json(status: number, body: unknown): Response {
  return new Response(body === undefined ? "" : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

interface Asked {
  url: string;
  init: RequestInit;
}

function stand(over: Partial<Record<"token" | "profile" | "equipment" | "media", () => Response>> = {}) {
  const asked: Asked[] = [];
  const fetchFn: Fetch = (url, init) => {
    asked.push({ url, init });
    const u = new URL(url);
    if (u.href === "https://oauth.battle.net/token") return Promise.resolve((over.token ?? (() => json(200, token)))());
    if (u.pathname.endsWith("/equipment")) return Promise.resolve((over.equipment ?? (() => json(200, equipment)))());
    if (u.pathname.endsWith("/character-media")) return Promise.resolve((over.media ?? (() => json(200, media)))());
    return Promise.resolve((over.profile ?? (() => json(200, profile)))());
  };
  return { asked, fetchFn };
}

beforeEach(() => { resetToken(); });

describe("parseLookup: strict input", () => {
  it("accepts a region and two names of letters", () => {
    expect(parseLookup({ region: "US", name: " Sandgraal ", realm: "Rizzen" })).toEqual({ ok: true, query: Q });
  });

  it("reads 'First Second' or 'First-Second' in the name when no second name is given", () => {
    expect(parseLookup({ region: "us", name: "Sandgraal Rizzen" })).toEqual({ ok: true, query: Q });
    expect(parseLookup({ region: "us", name: "Sandgraal-Rizzen", realm: "" })).toEqual({ ok: true, query: Q });
  });

  it("accepts accented letters, normalized to NFC", () => {
    const r = parseLookup({ region: "eu", name: "Zoé", realm: "Ärger" });
    expect(r).toEqual({ ok: true, query: { region: "eu", first: "Zoé", second: "Ärger" } });
  });

  it.each([
    [{ region: "cn", name: "A", realm: "B" }, "region"],
    [{ region: "us.evil.example", name: "A", realm: "B" }, "region"],
    [{ region: "", name: "A", realm: "B" }, "region"],
    [{ name: "A", realm: "B" }, "region"],
    [{ region: "us", name: "", realm: "B" }, "name"],
    [{ region: "us", name: "Sand1", realm: "B" }, "name"],
    [{ region: "us", name: "../../oauth", realm: "B" }, "name"],
    [{ region: "us", name: "a%2fb", realm: "B" }, "name"],
    [{ region: "us", name: "A".repeat(25), realm: "B" }, "name"],
    [{ region: "us", name: "A".repeat(500), realm: "B" }, "name"],
    [{ region: "us", name: "A\u202eB", realm: "C" }, "name"],
    [{ region: "us", name: "Sandgraal", realm: "" }, "realm"],
    [{ region: "us", name: "Sandgraal", realm: "Riz zen" }, "realm"],
    [{ region: "us", name: "Sandgraal", realm: "Rizzen?x=1" }, "realm"],
    [{ region: "us", name: ["A"], realm: "B" }, "name"],
    [{ region: "us", name: "A B C" }, "name"],
  ])("refuses %j on %s", (input, field) => {
    const r = parseLookup(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.field).toBe(field);
  });
});

describe("profileUrl: the host is fixed by the region", () => {
  it.each([
    ["us", "https://us.api.blizzard.com/"],
    ["eu", "https://eu.api.blizzard.com/"],
    ["kr", "https://kr.api.blizzard.com/"],
    ["tw", "https://tw.api.blizzard.com/"],
  ] as const)("%s → %s", (region, host) => {
    const url = profileUrl({ region, first: "Zoé", second: "Rizzen" }, "/equipment");
    expect(url.startsWith(host)).toBe(true);
    expect(url).toContain("/profile/wow/character/zo%C3%A9-rizzen/equipment?");
    expect(new URL(url).searchParams.get("namespace")).toBe(`profile-forever-${region}`);
  });
});

describe("lookupCredentials", () => {
  it("needs both halves, well formed", () => {
    expect(lookupCredentials({})).toBeNull();
    // playwright.config.ts sets both to "none" so e2e can never ask Blizzard.
    expect(lookupCredentials({ BLIZZARD_CLIENT_ID: "none", BLIZZARD_CLIENT_SECRET: "none" })).toBeNull();
    expect(lookupCredentials({ BLIZZARD_CLIENT_ID: ENV.BLIZZARD_CLIENT_ID })).toBeNull();
    expect(lookupCredentials({ ...ENV, BLIZZARD_CLIENT_SECRET: "short" })).toBeNull();
    expect(lookupCredentials({ ...ENV, BLIZZARD_CLIENT_ID: "has space in it" })).toBeNull();
    expect(lookupCredentials(ENV)).toEqual({ clientId: ENV.BLIZZARD_CLIENT_ID, secret: ENV.BLIZZARD_CLIENT_SECRET });
  });
});

describe("lookupView: a field Blizzard does not return is missing, never guessed", () => {
  const view = lookupView(Q, { profile, equipment, media }, NOW.toISOString());

  it("shows what the profile gives", () => {
    const f = Object.fromEntries(view.fields.map((x) => [x.key, x.value]));
    expect(view.name).toBe("Sandgraal Rizzen");
    expect(f.level).toBe("30");
    expect(f.race).toBe("Undead");
    expect(f.class).toBe("Warlock");
    expect(f.guild).toBe("Booty Bay Cartel");
    expect(f.ruleset).toBe("Roleplay PvP");
    expect(f.average_item_level).toBe("31");
    expect(f.last_login).toBe("2025-12-01T02:00:00.000Z");
    expect(view.fetchedAt).toBe(NOW.toISOString());
  });

  it("marks the specialization missing: the constructed profile has none", () => {
    expect(view.fields.find((x) => x.key === "spec")?.value).toBeNull();
    expect(view.missing).toContain("specialization");
  });

  it("marks every item's level missing: Forever's equipment carries none", () => {
    expect(view.items?.length).toBe(5);
    for (const it of view.items ?? []) expect(it.itemLevel).toBeNull();
    expect(view.missing).toContain("item level of each item");
  });

  it("does not work an item level out from anything else", () => {
    // The profile's own average is kept as the profile's, and no item gets it.
    expect(view.items?.some((i) => i.itemLevel === 31 || i.itemLevel === 30)).toBe(false);
  });

  it("keeps an item level when Blizzard gives one", () => {
    const withLevel = structuredClone(equipment) as { equipped_items: Record<string, unknown>[] };
    const first = withLevel.equipped_items[0];
    if (!first) throw new Error("no item");
    first.level = { value: 32, display_string: "Item Level 32" };
    const v = lookupView(Q, { profile, equipment: withLevel, media }, NOW.toISOString());
    expect(v.items?.[0]?.itemLevel).toBe(32);
    expect(v.items?.[1]?.itemLevel).toBeNull();
  });

  it("marks a field missing when it is absent, null or the wrong type", () => {
    const p = { ...profile, level: "30", race: null, guild: undefined, average_item_level: { value: "x" } };
    const v = lookupView(Q, { profile: p, equipment: null, media: null }, NOW.toISOString());
    const f = Object.fromEntries(v.fields.map((x) => [x.key, x.value]));
    expect(f.level).toBeNull();
    expect(f.race).toBeNull();
    expect(f.guild).toBeNull();
    expect(f.average_item_level).toBeNull();
    expect(v.items).toBeNull();
    expect(v.portrait).toBeNull();
    expect(v.missing).toEqual(
      expect.arrayContaining(["level", "race", "guild", "average item level", "equipment", "portrait"]),
    );
  });

  it("reads an item's quality from its type, whatever the reply's language", () => {
    expect(view.items?.map((i) => i.quality)).toEqual(["uncommon", "common", "uncommon", "rare", "rare"]);
    const korean = structuredClone(equipment) as { equipped_items: { quality: { type: string; name: string } }[] };
    for (const row of korean.equipped_items) row.quality.name = "\ud76c\uadc0";
    const v = lookupView({ ...Q, region: "kr" }, { profile, equipment: korean, media }, NOW.toISOString());
    expect(v.items?.map((i) => i.quality)).toEqual(["uncommon", "common", "uncommon", "rare", "rare"]);
  });

  it("links each item to Wowhead by its id", () => {
    expect(view.items?.[0]?.wowhead).toBe("https://www.wowhead.com/forever/item=10289");
  });

  it("takes the portrait only from Blizzard's render host", () => {
    expect(view.portrait).toMatch(/^https:\/\/render\.worldofwarcraft\.com\/.+-avatar\.jpg$/);
    for (const bad of [
      "http://render.worldofwarcraft.com/a.jpg",
      "https://render.worldofwarcraft.com.evil.example/a.jpg",
      "https://evil.example/a.jpg",
      "https://render.worldofwarcraft.com/a.jpg?x=1",
      "https://render.worldofwarcraft.com/../a.jpg",
      "javascript:alert(1)",
    ]) {
      expect(renderUrl(bad)).toBeNull();
    }
  });

  it("shows hostile text from an answer as visible codes", () => {
    const v = lookupView(Q, { profile: { ...profile, guild: { name: "a\u202eb" } }, equipment, media }, NOW.toISOString());
    expect(v.fields.find((x) => x.key === "guild")?.value).toBe("a⟨U+202E⟩b");
  });
});

describe("lookupCharacter", () => {
  it("says it is not configured, and asks nothing, without the client", async () => {
    const { asked, fetchFn } = stand();
    expect(await lookupCharacter(Q, { env: {}, fetch: fetchFn, cache: new LookupCache() })).toEqual({
      status: "not-configured",
    });
    expect(asked).toEqual([]);
  });

  it("asks for a token, then the profile, the equipment and the portrait, on fixed hosts only", async () => {
    const { asked, fetchFn } = stand();
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.cached).toBe(false);
      expect(r.view.fetchedAt).toBe(NOW.toISOString());
    }
    expect(asked.map((a) => new URL(a.url).host)).toEqual([
      "oauth.battle.net",
      "us.api.blizzard.com",
      "us.api.blizzard.com",
      "us.api.blizzard.com",
    ]);
    for (const a of asked) {
      expect(a.init.redirect).toBe("error");
      expect(a.init.cache).toBe("no-store");
    }
    // The secret goes to the token address only, the token to the API only.
    const tokenHeaders = asked[0]?.init.headers as Record<string, string>;
    expect(tokenHeaders.Authorization).toMatch(/^Basic /);
    for (const a of asked.slice(1)) {
      const h = a.init.headers as Record<string, string>;
      expect(h.Authorization).toBe(`Bearer ${token.access_token}`);
      expect(JSON.stringify(a)).not.toContain(ENV.BLIZZARD_CLIENT_SECRET);
    }
  });

  it("answers from its cache for a day, then asks again; never past 30 days", async () => {
    const cache = new LookupCache();
    const { asked, fetchFn } = stand();
    await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache });
    const again = await lookupCharacter(
      { ...Q, first: "SANDGRAAL" },
      { env: ENV, fetch: fetchFn, now: () => new Date(NOW.getTime() + 60_000), cache },
    );
    expect(again.status === "ok" && again.cached).toBe(true);
    if (again.status === "ok") expect(again.view.fetchedAt).toBe(NOW.toISOString());
    const before = asked.length;
    const later = await lookupCharacter(Q, {
      env: ENV,
      fetch: fetchFn,
      now: () => new Date(NOW.getTime() + CACHE_TTL_MS),
      cache,
    });
    expect(later.status === "ok" && later.cached).toBe(false);
    expect(asked.length).toBeGreaterThan(before);
    expect(CACHE_TTL_MS).toBeLessThanOrEqual(CACHE_MAX_MS);
    expect(CACHE_MAX_MS).toBe(30 * 24 * 60 * 60 * 1000);
    expect(() => new LookupCache(CACHE_MAX_MS + 1)).toThrow();
  });

  it("keeps at most its limit of entries", () => {
    const cache = new LookupCache(CACHE_TTL_MS, 2);
    const v = lookupView(Q, { profile, equipment, media }, NOW.toISOString());
    for (const first of ["Aa", "Bb", "Cc"]) cache.set({ ...Q, first }, v, NOW.getTime());
    expect(cache.size).toBe(2);
    expect(cache.get({ ...Q, first: "Aa" }, NOW.getTime())).toBeNull();
  });

  it.each([
    ["profile 404", { profile: () => json(404, { code: 404, detail: "Not Found" }) }, "not-found"],
    ["profile 429", { profile: () => json(429, { detail: "secret upstream words" }) }, "busy"],
    ["token 401", { token: () => json(401, { error: "invalid_client" }) }, "busy"],
    ["profile 500", { profile: () => json(500, { detail: "upstream stack trace" }) }, "unavailable"],
    ["profile not JSON", { profile: () => new Response("<html>oops</html>", { status: 200 }) }, "unavailable"],
    ["token unreadable", { token: () => json(200, { access_token: "x" }) }, "unavailable"],
    [
      "profile too large",
      { profile: () => new Response("x".repeat(1024 * 1024 + 1), { status: 200 }) },
      "unavailable",
    ],
  ] as const)("%s → %s, with none of Blizzard's words", async (_name, over, status) => {
    const { fetchFn } = stand(over);
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r).toEqual({ status });
  });

  it("cancels a chunked answer as soon as it passes 1 MiB, with no Content-Length", async () => {
    let sent = 0;
    let cancelled = false;
    const chunk = new Uint8Array(64 * 1024).fill(0x20);
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const { fetchFn } = stand({ profile: () => new Response(endless, { status: 200 }) });
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r).toEqual({ status: "unavailable" });
    expect(cancelled).toBe(true);
    expect(sent).toBeLessThanOrEqual(REPLY_MAX_BYTES + 3 * chunk.byteLength);
  });

  it("refuses a declared Content-Length over 1 MiB without reading it", async () => {
    const { fetchFn } = stand({
      profile: () => new Response("{}", { status: 200, headers: { "Content-Length": String(REPLY_MAX_BYTES + 1) } }),
    });
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r).toEqual({ status: "unavailable" });
  });

  it("reads a chunked answer under the limit whole", async () => {
    const text = JSON.stringify(profile);
    const bytes = new TextEncoder().encode(text);
    const half = Math.floor(bytes.length / 2);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.slice(0, half));
        controller.enqueue(bytes.slice(half));
        controller.close();
      },
    });
    const { fetchFn } = stand({ profile: () => new Response(stream, { status: 200 }) });
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r.status).toBe("ok");
  });

  it.each([
    ["the token", "token"],
    ["the profile", "profile"],
    ["the equipment", "equipment"],
    ["the portrait", "media"],
  ] as const)("cancels the body of an error reply to %s", async (_what, which) => {
    let cancelled = false;
    const errorReply = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"detail":"no"}'));
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 500 },
      );
    const { fetchFn } = stand({ [which]: errorReply });
    await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(cancelled).toBe(true);
  });

  it("is unavailable when the network fails, and does not throw", async () => {
    const fetchFn: Fetch = () => Promise.reject(new Error("ECONNRESET at 10.0.0.1"));
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r).toEqual({ status: "unavailable" });
  });

  it("shows a character whose equipment Blizzard lacks, with the equipment missing", async () => {
    const { fetchFn } = stand({ equipment: () => json(404, {}), media: () => json(500, {}) });
    const r = await lookupCharacter(Q, { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache() });
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.view.items).toBeNull();
      expect(r.view.portrait).toBeNull();
      expect(r.view.missing).toEqual(expect.arrayContaining(["equipment", "portrait"]));
    }
  });
});

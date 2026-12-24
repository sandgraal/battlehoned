import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import itemSearch from "../../fixtures/blizzard/item-search.json";
import token from "../../fixtures/blizzard/token.json";
import { resetToken, type Fetch } from "@/lib/blizzard";
import { gapsView } from "@/lib/explorer";
import { treeRows } from "@/lib/exploretree";
import { ItemCache, parseItemSearch, searchItems, searchUrl, staticNamespace } from "@/lib/gamedata";
import { handleQueueRequest, handleReadRequest } from "@/lib/requestRoutes";
import { RateLimiter } from "@/lib/ratelimit";
import { KINDS } from "@/components/lookupitems/PcSearch";
import { LOOKUP_KINDS, readRequestBody, requestProblem, resultLines, shareProblem, viewOf } from "@/lib/requests";

// Read requests from the site (M27-24 to M27-26). Stand-in clients and
// constructed Blizzard answers: nothing reaches Supabase or Blizzard (ADR-0012).

const ORIGIN = "https://site.example";
const ENV = {
  NEXT_PUBLIC_SITE_URL: ORIGIN,
  NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
  SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
};
const TOKEN = "alice.token.value";
const GOOD = "abcdefgh12345678";

function database(error: { code?: string; message: string } | null = null, row: unknown = null) {
  const inserted: unknown[] = [];
  const keys: string[] = [];
  const client = (config: { publishableKey: string }, tok: string) => {
    keys.push(config.publishableKey);
    return {
      auth: { getUser: () => Promise.resolve({ error: tok === TOKEN ? null : new Error("bad") }) },
      from: () => ({
        insert: (r: unknown) => {
          inserted.push(r);
          return { select: () => ({ single: () => Promise.resolve({ data: error ? null : { id: "r1", expires_at: "later" }, error }) }) };
        },
        select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
      }),
    };
  };
  return { client, inserted, keys };
}

const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/requests`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json", cookie: `__Host-wl_access=${TOKEN}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const limiter = () => new RateLimiter(100, 60_000);

describe("input checks", () => {
  it("refuses an over-long or non-printable share string before it is queued", () => {
    expect(shareProblem("x".repeat(131073))).toMatch(/too long/);
    expect(shareProblem("abc\tdefghi")).toMatch(/printable ASCII/);
    expect(shareProblem("abc\u202edefghi")).toMatch(/printable ASCII/);
    expect(shareProblem("short")).toMatch(/at least 8/);
    expect(shareProblem(GOOD)).toBeNull();
    expect(shareProblem("line one\nline two")).toBeNull();
  });

  it("holds paths and commands to the database's allowlist", () => {
    expect(requestProblem("tree", { flavor: null, path: "../x", explain: true })).not.toBeNull();
    expect(requestProblem("tree", { flavor: null, path: "C:\\x", explain: true })).not.toBeNull();
    expect(requestProblem("tree", { flavor: null, path: "Interface/AddOns", explain: true })).toBeNull();
    expect(requestProblem("log tail", {})).toBe("unknown command");
    expect(requestProblem("share show", { text: GOOD, extra: 1 })).not.toBeNull();
    expect(requestProblem("lookup", { flavor: null, text: "x".repeat(101), kind: null, limit: 5 })).not.toBeNull();
    expect(readRequestBody({ command: "share show", args: { text: GOOD } })).not.toBeNull();
  });
});

describe("POST /api/requests", () => {
  const body = { command: "share show", args: { text: GOOD } };

  it("queues the command and arguments only, with the publishable key", async () => {
    const db = database();
    const res = await handleQueueRequest(post(body), { env: ENV, client: db.client, limiter: limiter() });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(db.inserted).toEqual([{ command: "share show", args: { text: GOOD } }]);
    expect(db.keys).toEqual(["sb_publishable_x"]);
    expect(JSON.stringify(await res.json())).not.toContain("sb_secret_x");
  });

  it.each([
    ["another origin", { origin: "https://evil.example" }, 403],
    ["no origin", { origin: "" }, 403],
    ["not json", { "content-type": "text/plain" }, 415],
    ["no session", { cookie: "" }, 401],
  ])("refuses %s", async (_, headers, status) => {
    const db = database();
    const res = await handleQueueRequest(post(body, headers), { env: ENV, client: db.client, limiter: limiter() });
    expect(res.status).toBe(status);
    expect(db.inserted).toEqual([]);
  });

  it("refuses a bad string without asking the database", async () => {
    const db = database();
    const res = await handleQueueRequest(post({ command: "share show", args: { text: "tab\there!!" } }), {
      env: ENV,
      client: db.client,
      limiter: limiter(),
    });
    expect(res.status).toBe(400);
    expect(db.inserted).toEqual([]);
  });

  it("maps the database's limits to words", async () => {
    const res = await handleQueueRequest(post(body), { env: ENV, client: database({ code: "54000", message: "x" }).client, limiter: limiter() });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ kind: "too-many" });
  });
});

describe("GET /api/requests", () => {
  const get = (q: string) => new Request(`${ORIGIN}/api/requests?${q}`, { headers: { cookie: `__Host-wl_access=${TOKEN}` } });
  const id = "11111111-2222-4333-8444-555555555555";

  it("shows a pending request as waiting and an answered one as its result", async () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const pending = await handleReadRequest(get(`id=${id}`), {
      env: ENV,
      client: database(null, { status: "pending", expires_at: future }).client,
      limiter: limiter(),
    });
    expect((await pending.json()) as unknown).toEqual({ status: "pending", expiresAt: future });
    const answered = await handleReadRequest(get(`id=${id}`), {
      env: ENV,
      client: database(null, { status: "answered", result: { words: "ok" }, answered_at: "t" }).client,
      limiter: limiter(),
    });
    expect(((await answered.json()) as { result: unknown }).result).toEqual({ words: "ok" });
  });

  it("answers 401 with no session, 400 for a stray parameter", async () => {
    const anon = new Request(`${ORIGIN}/api/requests?id=${id}`);
    expect((await handleReadRequest(anon, { env: ENV, client: database().client, limiter: limiter() })).status).toBe(401);
    expect((await handleReadRequest(get(`id=${id}&x=1`), { env: ENV, client: database().client, limiter: limiter() })).status).toBe(400);
  });
});

describe("a result is text", () => {
  it("shows markup and control characters as plain, visible text", () => {
    const lines = resultLines({ name: "<img src=x onerror=alert(1)>\u202e", rows: [{ a: "\u0007" }] });
    expect(lines[0]).toBe("name: <img src=x onerror=alert(1)>⟨U+202E⟩");
    expect(lines[1]).toBe("rows[0].a: ⟨U+0007⟩");
  });

  it("is bounded and drops an unknown reason to a fixed word", () => {
    const big = resultLines({ list: Array.from({ length: 1000 }, (_, i) => i) });
    expect(big.length).toBe(401);
    expect(big.at(-1)).toMatch(/more lines not shown/);
    expect(viewOf({ status: "refused", reason: "<script>" })).toEqual({ status: "refused", reason: "other" });
    expect(viewOf({ status: "pending", expires_at: "2020-01-01T00:00:00Z" })).toEqual({ status: "expired" });
  });
});

describe("explorer views", () => {
  it("reads a gaps report and drops what is not the expected type", () => {
    const view = gapsView({ files: 3, bytes: 2048, truncated: false, groups: [{ name: "Cache\u202e", places: 2, files: 3, bytes: 2048, kind: "folder", gaps: [{ path: "Cache/a" }] }, 7] }, "t");
    expect(view?.groups).toHaveLength(1);
    expect(view?.groups[0]?.name).toBe("Cache⟨U+202E⟩");
    expect(gapsView({ groups: "no" }, null)).toBeNull();
  });

  it("reads tree rows and says nothing for a non-tree", () => {
    expect(treeRows({ nope: 1 })).toBeNull();
    const t = treeRows({ items: [{ path: "WTF", kind: "folder", size: null, verdict: { level: "safe" } }, "x"], truncated: false });
    expect(t?.rows).toEqual([{ path: "WTF", kind: "folder", size: null, verdict: "safe", what: null }]);
  });
});

describe("item search (Game Data API)", () => {
  const CREDS = { BLIZZARD_CLIENT_ID: "constructedclientid000000000001", BLIZZARD_CLIENT_SECRET: "constructedSECRETvalue0000000099" };
  const NOW = new Date("2026-12-14T12:00:00Z");
  function stand() {
    const asked: string[] = [];
    const fetchFn: Fetch = (url) => {
      asked.push(url);
      const u = new URL(url);
      const json = u.host === "oauth.battle.net" ? token : itemSearch;
      return Promise.resolve(new Response(JSON.stringify(json), { status: 200 }));
    };
    return { asked, fetchFn };
  }

  it("checks input, names the static namespace and a fixed host", () => {
    expect(parseItemSearch({ region: "xx", text: "linen" }).ok).toBe(false);
    expect(parseItemSearch({ region: "us", text: "a" }).ok).toBe(false);
    const p = parseItemSearch({ region: "eu", text: "Linen & Cloth" });
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const url = new URL(searchUrl(p.query));
    expect(url.host).toBe("eu.api.blizzard.com");
    expect(url.searchParams.get("namespace")).toBe(staticNamespace("eu"));
    expect(url.searchParams.get("name.en_GB")).toBe("Linen & Cloth");
  });

  it("maps the constructed answer, shows missing fields as missing, and caches", async () => {
    resetToken();
    const { asked, fetchFn } = stand();
    const cache = new ItemCache();
    const p = parseItemSearch({ region: "us", text: "linen" });
    if (!p.ok) throw new Error("input");
    const first = await searchItems(p.query, { env: CREDS, fetch: fetchFn, now: () => NOW, cache });
    expect(first.status).toBe("ok");
    if (first.status !== "ok") return;
    expect(first.view.items.map((i) => i.id)).toEqual([2589, 6948]);
    expect(first.view.items[0]?.itemLevel).toBe(5);
    expect(first.view.items[1]?.itemLevel).toBeNull();
    expect(first.view.items[1]?.name).toBe("Hearthstone <b>bold</b>⟨U+202E⟩");
    const second = await searchItems(p.query, { env: CREDS, fetch: fetchFn, now: () => new Date(NOW.getTime() + 3600_000), cache });
    expect(second).toMatchObject({ status: "ok", cached: true });
    expect(asked.filter((u) => u.includes("/search/item"))).toHaveLength(1);
    // a day later it asks again
    await searchItems(p.query, { env: CREDS, fetch: fetchFn, now: () => new Date(NOW.getTime() + 25 * 3600_000), cache });
    expect(asked.filter((u) => u.includes("/search/item"))).toHaveLength(2);
  });

  it("is not configured without the keys, and the cache never exceeds 30 days", async () => {
    const p = parseItemSearch({ region: "us", text: "linen" });
    if (!p.ok) throw new Error("input");
    expect(await searchItems(p.query, { env: {} })).toEqual({ status: "not-configured" });
    expect(() => new ItemCache(31 * 24 * 3600_000)).toThrow(/30 days/);
  });
});

describe("the kinds the lookup page offers", () => {
  it("are the four the migration's _valid_request accepts, and no spell", () => {
    const sql = readFileSync(new URL("../../supabase/migrations/20261215140000_requests.sql", import.meta.url), "utf-8");
    const branch = sql.slice(sql.indexOf("elsif command = 'lookup' then"));
    const accepted = /\(args ->> 'kind'\) in \(([^)]*)\)/.exec(branch)?.[1]?.match(/'([a-z]+)'/g)?.map((k) => k.slice(1, -1));
    expect(accepted).toEqual(["item", "npc", "quest", "object"]);
    expect([...LOOKUP_KINDS]).toEqual(accepted);
    expect(KINDS.map(([v]) => v).filter((v) => v !== "")).toEqual(accepted);
    expect(KINDS.map(([, l]) => l.toLowerCase()).join(" ")).not.toContain("spell");
  });
});

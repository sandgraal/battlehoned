import { describe, expect, it } from "vitest";

import { handleConnection } from "@/lib/authRoutes";
import { CODE_LIFE_MS, nextDelay, progress, readConnection } from "@/lib/connection";
import { RateLimiter } from "@/lib/ratelimit";

// Has a computer connected (M30-03). The database client is a stand-in (ADR-0012).

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const C = "00000000-0000-4000-8000-00000000000c";

describe("progress", () => {
  const before = { devices: [A], sent: [A] };
  it("waits while no new computer is there, whoever else is and has sent", () => {
    expect(progress(before, { devices: [A], sent: [A] })).toBe("waiting");
    expect(progress(before, { devices: [], sent: [] })).toBe("waiting");
  });
  it("is connected once a computer that was not there is, and sent once that one has sent", () => {
    expect(progress(before, { devices: [A, B], sent: [A] })).toBe("connected");
    expect(progress(before, { devices: [A, B], sent: [A, B] })).toBe("sent");
    // Another computer's send is not the new one's.
    expect(progress(before, { devices: [A, B, C], sent: [A, C] })).toBe("sent");
    expect(progress(before, { devices: [A, B], sent: [C] })).toBe("connected");
  });
  it("takes a first computer for the new one when there was none", () => {
    expect(progress({ devices: [], sent: [] }, { devices: [B], sent: [] })).toBe("connected");
  });
});

describe("readConnection", () => {
  it("takes ids of computers and nothing else", () => {
    expect(readConnection({ devices: [A], sent: [] })).toEqual({ devices: [A], sent: [] });
    for (const bad of [null, [], {}, { devices: [A] }, { devices: ["x"], sent: [] }, { devices: [A], sent: [1] }]) {
      expect(readConnection(bad)).toBeNull();
    }
  });
});

describe("nextDelay", () => {
  it("looks every few seconds at first and slows down, never faster than 5 seconds", () => {
    expect(nextDelay(0)).toBe(5_000);
    expect(nextDelay(2 * 60_000)).toBe(10_000);
    expect(nextDelay(10 * 60_000)).toBe(30_000);
    expect(nextDelay(CODE_LIFE_MS)).toBe(30_000);
  });
});

describe("GET /api/account/connection", () => {
  const ENV = {
    NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
    SUPABASE_SERVICE_ROLE_KEY: "sb_secret_x",
  };
  const TOKEN = "alice.token.value";
  const request = (cookie = `__Host-wl_access=${TOKEN}`) =>
    new Request("https://site.example/api/account/connection", { headers: cookie ? { cookie } : {} });

  function database(tables: Record<string, { data: unknown[] | null; error: unknown }>) {
    const asked: { table: string; columns: string; key: string }[] = [];
    const client = (config: { publishableKey: string }, token: string) => ({
      auth: { getUser: () => Promise.resolve({ error: token === TOKEN ? null : new Error("bad") }) },
      from: (table: string) => ({
        select: (columns: string) => {
          asked.push({ table, columns, key: config.publishableKey });
          return { order: () => ({ limit: () => Promise.resolve(tables[table] ?? { data: [], error: null }) }) };
        },
      }),
    });
    return { client, asked };
  }
  const limiter = () => new RateLimiter(100, 60_000);

  it("answers the ids of the player's computers that are not removed, and of those that sent", async () => {
    const db = database({
      devices: {
        data: [
          { id: A, revoked_at: null },
          { id: B, revoked_at: "2026-12-01T00:00:00Z" },
          { id: C, revoked_at: null, token_hash: "never" },
        ],
        error: null,
      },
      sync_log: { data: [{ device_id: C }, { device_id: C }, { device_id: null }], error: null },
    });
    const res = await handleConnection(request(), { env: ENV, client: db.client, limiter: limiter() });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ devices: [A, C], sent: [C] });
    // As the player, with the publishable key; only id columns are read.
    expect(db.asked.map((a) => a.key)).toEqual(["sb_publishable_x", "sb_publishable_x"]);
    expect(db.asked.map((a) => a.columns).join(" ")).not.toMatch(/token|secret/);
  });

  it("refuses a request with no session, or one the database refuses, and asks nothing", async () => {
    const db = database({});
    for (const cookie of ["", "__Host-wl_access=someone.else.token"]) {
      const res = await handleConnection(request(cookie), { env: ENV, client: db.client, limiter: limiter() });
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(db.asked).toEqual([]);
  });

  it("says so, in fixed words, when the database fails or it is not set up", async () => {
    const failing = database({ devices: { data: null, error: { message: "boom wli_secret" } } });
    const res = await handleConnection(request(), { env: ENV, client: failing.client, limiter: limiter() });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect((await handleConnection(request(), { env: {}, limiter: limiter() })).status).toBe(503);
  });

  it("is rate-limited per address", async () => {
    const db = database({});
    const tight = new RateLimiter(1, 60_000);
    const go = () => handleConnection(request(), { env: ENV, client: db.client, limiter: tight });
    expect((await go()).status).toBe(200);
    expect((await go()).status).toBe(429);
  });
});

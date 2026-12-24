import { beforeEach, describe, expect, it } from "vitest";

import media from "../../fixtures/blizzard/character-media.json";
import equipment from "../../fixtures/blizzard/equipment.json";
import profile from "../../fixtures/blizzard/profile.json";
import token from "../../fixtures/blizzard/token.json";
import { LookupCache, resetToken, type Fetch } from "@/lib/blizzard";
import { handleLookup } from "@/lib/lookupRoute";
import { clientKey, RateLimiter } from "@/lib/ratelimit";

// The route's input check, configuration, rate limit and outcomes. Blizzard's
// answers are the constructed ones in fixtures/blizzard/; nothing is asked of
// the live service.

const ENV = { BLIZZARD_CLIENT_ID: "constructedclientid000000000001", BLIZZARD_CLIENT_SECRET: "constructedSECRETvalue0000000099" };
const NOW = new Date("2026-12-14T12:00:00Z");

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function stand(profileStatus = 200) {
  const asked: string[] = [];
  const fetchFn: Fetch = (url) => {
    asked.push(url);
    const u = new URL(url);
    if (u.host === "oauth.battle.net") return Promise.resolve(reply(token));
    if (u.pathname.endsWith("/equipment")) return Promise.resolve(reply(equipment));
    if (u.pathname.endsWith("/character-media")) return Promise.resolve(reply(media));
    return Promise.resolve(profileStatus === 200 ? reply(profile) : reply({ detail: "UPSTREAM-SECRET-WORDS" }, profileStatus));
  };
  return { asked, fetchFn };
}

function req(query: string, ip = "203.0.113.7"): Request {
  return new Request(`http://localhost/api/lookup?${query}`, { headers: { "x-forwarded-for": `${ip}, 10.0.0.1` } });
}

beforeEach(() => { resetToken(); });

describe("GET /api/lookup", () => {
  it("answers 200 with the character, when it was fetched, and the source", async () => {
    const { fetchFn } = stand();
    const res = await handleLookup(req("region=us&name=Sandgraal&realm=Rizzen"), {
      env: ENV,
      fetch: fetchFn,
      now: () => NOW,
      cache: new LookupCache(),
      limiter: new RateLimiter(10, 60_000),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const body = (await res.json()) as { character: { name: string; missing: string[] }; fetched_at: string; source: string };
    expect(body.character.name).toBe("Sandgraal Rizzen");
    expect(body.fetched_at).toBe(NOW.toISOString());
    expect(body.source).toContain("Blizzard");
    expect(body.character.missing).toContain("item level of each item");
  });

  it.each([
    ["region=cn&name=A&realm=B", "region"],
    ["region=us&name=A1&realm=B", "name"],
    ["region=us&name=A&realm=..%2Fx", "realm"],
    ["region=us&name=A&realm=B&host=evil.example", null],
    ["name=A&realm=B", "region"],
  ])("refuses %s with 400 and asks nothing", async (query, field) => {
    const { asked, fetchFn } = stand();
    const res = await handleLookup(req(query), { env: ENV, fetch: fetchFn, limiter: new RateLimiter(10, 60_000) });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; field: string | null };
    expect(body.error).toBe("invalid");
    expect(body.field).toBe(field);
    expect(asked).toEqual([]);
  });

  it("says lookup is not configured, with 503, when the client is not set", async () => {
    const { asked, fetchFn } = stand();
    const res = await handleLookup(req("region=us&name=Sandgraal&realm=Rizzen"), { env: {}, fetch: fetchFn });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("not-configured");
    expect(body.message).toMatch(/not configured/i);
    expect(asked).toEqual([]);
  });

  it("limits each address, and answers 429 with Retry-After", async () => {
    const { fetchFn } = stand();
    const limiter = new RateLimiter(2, 60_000);
    const deps = { env: ENV, fetch: fetchFn, now: () => NOW, cache: new LookupCache(), limiter };
    const q = "region=us&name=Sandgraal&realm=Rizzen";
    expect((await handleLookup(req(q), deps)).status).toBe(200);
    expect((await handleLookup(req(q), deps)).status).toBe(200);
    const third = await handleLookup(req(q), deps);
    expect(third.status).toBe(429);
    expect(Number(third.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another address has its own window.
    expect((await handleLookup(req(q, "198.51.100.2"), deps)).status).toBe(200);
  });

  it("never passes Blizzard's own words on", async () => {
    for (const [status, expected] of [
      [404, 404],
      [429, 503],
      [500, 502],
    ] as const) {
      resetToken();
      const { fetchFn } = stand(status);
      const res = await handleLookup(req("region=us&name=Sandgraal&realm=Rizzen"), {
        env: ENV,
        fetch: fetchFn,
        now: () => NOW,
        cache: new LookupCache(),
        limiter: new RateLimiter(10, 60_000),
      });
      expect(res.status).toBe(expected);
      const text = await res.text();
      expect(text).not.toContain("UPSTREAM-SECRET-WORDS");
      expect(text).not.toContain(ENV.BLIZZARD_CLIENT_SECRET);
    }
  });
});

describe("rate limiting", () => {
  it("opens a new window after the old one ends", () => {
    const l = new RateLimiter(1, 1000);
    expect(l.take("a", 0).ok).toBe(true);
    expect(l.take("a", 500)).toEqual({ ok: false, retryAfter: 1 });
    expect(l.take("a", 1000).ok).toBe(true);
  });

  const h = (o: Record<string, string>) => new Headers(o);

  it("reads x-real-ip first, then the forwarded addresses", () => {
    expect(clientKey(h({ "x-real-ip": "198.51.100.9", "x-forwarded-for": "203.0.113.7" }))).toBe("198.51.100.9");
    expect(clientKey(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
    expect(clientKey(h({}))).toBe("unknown");
  });

  it("passes a malformed value over to the next one, never to a forged key", () => {
    expect(clientKey(h({ "x-real-ip": "<script>", "x-forwarded-for": "203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientKey(h({ "x-forwarded-for": "nonsense, 999.1.1.1, 203.0.113.8" }))).toBe("203.0.113.8");
    expect(clientKey(h({ "x-forwarded-for": "1.2.3, ::g" }))).toBe("unknown");
    expect(clientKey(h({ "x-real-ip": "203.0.113.7:443" }))).toBe("unknown");
  });

  it("keys IPv6 by its /64, so one host cannot rotate addresses inside it", () => {
    const a = clientKey(h({ "x-real-ip": "2001:db8:1:2::1" }));
    const b = clientKey(h({ "x-real-ip": "2001:0db8:0001:0002:ffff:ffff:ffff:ffff" }));
    expect(a).toBe("2001:db8:1:2::/64");
    expect(b).toBe(a);
    expect(clientKey(h({ "x-real-ip": "2001:db8:1:3::1" }))).not.toBe(a);
    expect(clientKey(h({ "x-real-ip": "::1" }))).toBe("0:0:0:0::/64");
    expect(clientKey(h({ "x-real-ip": "64:ff9b::192.0.2.1" }))).toBe("64:ff9b:0:0::/64");
  });

  it("keys an IPv4-mapped IPv6 address as its IPv4 address", () => {
    expect(clientKey(h({ "x-real-ip": "::ffff:203.0.113.7" }))).toBe("203.0.113.7");
  });

  it("limits a whole /64 together", () => {
    const l = new RateLimiter(1, 60_000);
    expect(l.take(clientKey(h({ "x-real-ip": "2001:db8::1" })), 0).ok).toBe(true);
    expect(l.take(clientKey(h({ "x-real-ip": "2001:db8::2" })), 1).ok).toBe(false);
  });

  it("forgets the oldest addresses past its limit", () => {
    const l = new RateLimiter(1, 60_000, 2);
    l.take("a", 0);
    l.take("b", 0);
    l.take("c", 0);
    expect(l.take("a", 1).ok).toBe(true);
  });
});

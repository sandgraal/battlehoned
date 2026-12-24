import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { handleDeleteAccount, handleSignOut } from "@/lib/authRoutes";
import type { PlayerStore } from "@/lib/bnetauth";
import { createRenewer, type Renewer } from "@/lib/renew";
import { expiresAt, sessionCookies, SIGNED_IN_S, signedInAt, withSession } from "@/lib/sessioncookies";

import { AuthStandIn } from "../authstandin";

// M31-18: a sign-in lasts 30 days. Supabase Auth is a stand-in that rotates
// refresh tokens as the real one documents; every token is constructed.

let renewer: Renewer;
vi.mock("@/lib/renew", async (original) => ({
  ...(await original<typeof import("@/lib/renew")>()),
  renewSession: (...args: Parameters<Renewer>) => renewer(...args),
}));
const { proxy } = await import("@/proxy");

const CONFIG = { url: "https://example.supabase.co", publishableKey: "sb_publishable_constructed" };
const DAY = 86_400_000;
const HOUR = 3_600_000;

let auth: AuthStandIn;
let lines: string[];
const server = (timeoutMs = 50) =>
  createRenewer({ fetch: auth.fetch, now: () => auth.now(), log: (l) => lines.push(l), timeoutMs });

beforeEach(() => {
  auth = new AuthStandIn();
  lines = [];
  renewer = server();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://site.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", CONFIG.url);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", CONFIG.publishableKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const H = new Headers();
const jar = (access?: string, refresh?: string) => withSession("theme=dark", access ?? null, refresh ?? null);
const go = (path: string, cookie: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(`https://site.example${path}`, { method: init.method, headers: { ...init.headers, cookie } }));
/** The Cookie header the page or route is given; null when it is the browser's own. */
const given = (res: Response) => res.headers.get("x-middleware-request-cookie");
const maxAge = (cookies: string[], name: string) =>
  Number(/Max-Age=(\d+)/.exec(cookies.find((c) => c.startsWith(`${name}=`)) ?? "")?.[1]);

describe("a renewal", () => {
  it("answers with new tokens and what is left of the 30 days", async () => {
    const s = auth.signIn(10 * DAY);
    const r = await server()(CONFIG, s.refresh, H);
    expect(r).toMatchObject({ kind: "renewed", expiresIn: 3600 });
    if (r.kind !== "renewed") return;
    expect(r.refreshToken).not.toBe(s.refresh);
    expect(Math.abs(r.left - (20 * DAY) / 1000)).toBeLessThan(3);
  });

  it("keeps the end the sign-in set, however often it is renewed", async () => {
    const s = auth.signIn();
    let token = s.refresh;
    for (let day = 1; day < 30; day++) {
      auth.ahead = day * DAY;
      const r = await server()(CONFIG, token, H);
      if (r.kind !== "renewed") throw new Error(`day ${day}: ${r.kind}`);
      expect(Math.abs(r.left - (30 - day) * 86_400)).toBeLessThan(3);
      token = r.refreshToken;
    }
    auth.ahead = 30 * DAY + 1000;
    // A visitor who kept the cookie past its Max-Age gets nothing, and the session is gone.
    expect(await server()(CONFIG, token, H)).toEqual({ kind: "ended" });
    expect(auth.sessions.size).toBe(0);
  });

  it("ends a session whose token does not say when it began", async () => {
    const strange = createRenewer({
      log: (l) => lines.push(l),
      fetch: () => Promise.resolve(Response.json({ access_token: "no.claims.here", refresh_token: "refresh99999", expires_in: 3600 })),
    });
    expect(await strange(CONFIG, "refresh00001", H)).toEqual({ kind: "ended" });
    expect(lines).toEqual(["session renewal: no sign-in time in the token"]);
  });

  it.each([
    [400, { error_code: "refresh_token_not_found" }, "ended"],
    [400, { error_code: "refresh_token_already_used" }, "ended"],
    [400, { error_code: "session_expired" }, "ended"],
    [400, { error: "invalid_grant" }, "ended"],
    [400, { error_code: "something_new" }, "unavailable"],
    [401, { message: "Invalid API key" }, "unavailable"],
    [409, { error_code: "conflict" }, "unavailable"],
    [429, { error_code: "over_request_rate_limit" }, "unavailable"],
    [500, { error_code: "session_not_found" }, "unavailable"],
    [200, { access_token: "x; Path=/evil", refresh_token: "refresh99999" }, "unavailable"],
  ])("takes %i %j as %s", async (status, body, kind) => {
    const r = createRenewer({ log: () => undefined, fetch: () => Promise.resolve(Response.json(body, { status })) });
    expect((await r(CONFIG, "refresh00001", H)).kind).toBe(kind);
  });

  it("never sends on what is no refresh token", async () => {
    for (const bad of ["short", "has spaces in it", "a".repeat(600)]) {
      expect(await server()(CONFIG, bad, H)).toEqual({ kind: "ended" });
    }
    expect(auth.asked).toBe(0);
  });

  it("leaves an auth server that is down alone for ten seconds", async () => {
    const s = auth.signIn();
    const one = server();
    auth.mode = "down";
    expect((await one(CONFIG, s.refresh, H)).kind).toBe("unavailable");
    auth.mode = "up";
    expect((await one(CONFIG, s.refresh, H)).kind).toBe("unavailable");
    expect(auth.asked).toBe(0);
    auth.ahead = 10_001;
    expect((await one(CONFIG, s.refresh, H)).kind).toBe("renewed");
    expect(lines).toEqual(["session renewal: status=503"]);
  });

  it("gives up on one that does not answer", async () => {
    auth.mode = "silent";
    const from = Date.now();
    expect((await server(30)(CONFIG, "refresh00001", H)).kind).toBe("unavailable");
    expect(Date.now() - from).toBeLessThan(1000);
  });

  it("asks for one address only so often", async () => {
    const one = server();
    for (let i = 0; i < 40; i++) await one(CONFIG, `unknown${String(i).padStart(5, "0")}`, H);
    expect(auth.asked).toBe(20);
  });
});

describe("requests that arrive together", () => {
  it("share one call in one server", async () => {
    const s = auth.signIn();
    const one = server();
    const all = await Promise.all(Array.from({ length: 10 }, () => one(CONFIG, s.refresh, H)));
    expect(all.every((r) => r.kind === "renewed")).toBe(true);
    expect(auth.asked).toBe(1);
  });

  it("end with one session and one refresh token across ten servers", async () => {
    const s = auth.signIn();
    const all = await Promise.all(Array.from({ length: 10 }, () => server()(CONFIG, s.refresh, H)));
    expect(new Set(all.map((r) => (r.kind === "renewed" ? r.refreshToken : r.kind))).size).toBe(1);
    expect(auth).toMatchObject({ asked: 10, rotated: 1 });
    expect([...auth.sessions.keys()]).toEqual([s.session]);
  });

  it("lose nothing when the answer never reached the browser", async () => {
    const s = auth.signIn();
    const lost = await server()(CONFIG, s.refresh, H);
    auth.ahead = 5 * HOUR;
    const again = await server()(CONFIG, s.refresh, H);
    if (lost.kind !== "renewed" || again.kind !== "renewed") throw new Error("not renewed");
    expect(again.refreshToken).toBe(lost.refreshToken);
  });

  it("the stand-in does end a session for a token reused late", async () => {
    const s = auth.signIn();
    const b = await server()(CONFIG, s.refresh, H);
    if (b.kind !== "renewed") throw new Error("not renewed");
    await server()(CONFIG, b.refreshToken, H);
    auth.ahead = HOUR;
    expect(await server()(CONFIG, s.refresh, H)).toEqual({ kind: "ended" });
    expect(auth.sessions.size).toBe(0);
  });
});

describe("the proxy", () => {
  it.each(["/characters", "/api/shell"])("renews for %s, for this request and for the browser", async (path) => {
    const s = auth.signIn();
    const res = await go(path, jar(undefined, s.refresh));
    const set = res.headers.getSetCookie();
    expect(set).toHaveLength(2);
    for (const c of set) expect(c).toMatch(/; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
    expect(maxAge(set, "wl_access")).toBe(3600);
    expect(maxAge(set, "wl_refresh")).toBeGreaterThan(SIGNED_IN_S - 5);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const pairs = set.map((c) => c.split(";")[0] ?? "");
    expect(given(res)).toBe(["theme=dark", ...pairs].join("; "));
  });

  it("renews a token in its last minute or one it cannot read, and leaves a good one", async () => {
    const s = auth.signIn();
    for (const access of [auth.access(s.session, 30), "stand.in.token"]) {
      expect((await go("/me", jar(access, s.refresh))).headers.getSetCookie()).toHaveLength(2);
    }
    const asked = auth.asked;
    const res = await go("/me", jar(s.access, s.refresh));
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(given(res)).toBeNull();
    expect(auth.asked).toBe(asked);
  });

  it("asks nobody without a refresh cookie: visitors, and the one-hour sign-ins from before", async () => {
    for (const cookie of [jar(), jar("old.access.token")]) {
      const res = await go("/me", cookie);
      expect([res.headers.getSetCookie(), given(res), res.headers.get("cache-control")]).toEqual([[], null, null]);
    }
    expect((await go("/", jar())).headers.get("x-middleware-rewrite")).toBeNull();
    expect(auth.asked).toBe(0);
  });

  it("does not renew for files, the sign-in itself or the scheduled jobs", async () => {
    const s = auth.signIn();
    for (const path of ["/robots.txt", "/icon.png", "/api/auth/bnet/start", "/api/auth/bnet/callback", "/api/cron/purge-art"]) {
      expect((await go(path, jar(undefined, s.refresh))).headers.getSetCookie(), path).toEqual([]);
    }
    expect(auth.asked).toBe(0);
  });

  it("draws the signed-in home page when only the refresh cookie is left", async () => {
    const res = await go("/", jar(undefined, auth.signIn().refresh));
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://site.example/home-signed-in");
    expect(given(res)).toContain("wl_access=");
  });

  it("clears both cookies of a refused token, and does not come back", async () => {
    const res = await go("/me", jar(undefined, "refresh00000"));
    const set = res.headers.getSetCookie();
    expect(set.map((c) => c.split(";").slice(0, 2).join(";"))).toEqual(["wl_access=; Max-Age=0", "wl_refresh=; Max-Age=0"]);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(given(res)).toBe("theme=dark");
    expect(res.headers.get("location")).toBeNull();
  });

  it("keeps the cookies through an outage, and the last minute of a token", async () => {
    const s = auth.signIn();
    auth.mode = "down";
    const gone = await go("/me", jar(auth.access(s.session, -5), s.refresh));
    expect(gone.headers.getSetCookie()).toEqual([]);
    expect(given(gone)).toBe(`theme=dark; wl_refresh=${s.refresh}`);
    const last = auth.access(s.session, 30);
    expect(given(await go("/me", jar(last, s.refresh)))).toContain(`wl_access=${last}`);
  });

  it("moves a visitor of the old address without touching a cookie", async () => {
    vi.stubEnv("REDIRECT_OLD_SITE_ADDRESS", "1");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://battlehoned.com");
    const res = await go("/me", jar(undefined, auth.signIn().refresh), { headers: { host: "wowlab-peach.vercel.app" } });
    expect(res.headers.get("location")).toBe("https://battlehoned.com/me");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(auth.asked).toBe(0);
  });

  it("puts a token in no header but the cookies, and in no log line", async () => {
    const s = auth.signIn();
    const res = await go("/me", jar(undefined, s.refresh));
    const secrets = res.headers.getSetCookie().map((c) => /=([^;]+)/.exec(c)?.[1] ?? "");
    for (const [name, value] of res.headers) {
      if (/^(set-cookie|x-middleware-(request-|set-)cookie)$/.test(name)) continue;
      for (const t of [...secrets, s.refresh]) expect(value, name).not.toContain(t);
    }
    auth.mode = "down";
    await go("/me", jar(undefined, s.refresh));
    expect(lines.join("\n")).not.toContain(s.refresh);
  });
});

describe("ending it", () => {
  const store = (over: Partial<PlayerStore> = {}) => {
    const revoked: string[] = [];
    const s = {
      userOf: () => Promise.resolve("user-1"),
      signOut: (t: string) => (revoked.push(t), Promise.resolve()),
      removeArt: () => Promise.resolve(),
      deleteAccount: () => Promise.resolve(),
      ...over,
    } as unknown as PlayerStore;
    return { s, revoked };
  };
  const post = (path: string, cookie: string) =>
    new Request(`https://site.example${path}`, { method: "POST", headers: { origin: "https://site.example", cookie } });

  it.each(["/api/auth/signout", "/api/account/delete", "/api/account/unlink"])(
    "%s gets a renewed session, and only the route sets cookies",
    async (path) => {
      const s = auth.signIn();
      const res = await go(path, jar(undefined, s.refresh), { method: "POST" });
      expect(res.headers.getSetCookie()).toEqual([]);
      const cookie = given(res) ?? "";
      const { s: st, revoked } = store();
      const done = await (path.endsWith("signout") ? handleSignOut : handleDeleteAccount)(post(path, cookie), { store: st });
      expect(done.status).toBe(200);
      expect(done.headers.getSetCookie().filter((c) => c.includes("Max-Age=0"))).toHaveLength(2);
      if (path.endsWith("signout")) expect(revoked).toEqual([/wl_access=([^;]+)/.exec(cookie)?.[1]]);
    },
  );

  it("says it did not work while the session cannot be named or checked", async () => {
    const { s } = store({ userOf: () => Promise.reject(new Error("getUser")) });
    for (const run of [handleSignOut, handleDeleteAccount]) {
      for (const cookie of ["wl_refresh=refresh00001", "wl_access=ACCESSTOKEN"]) {
        const res = await run(post("/x", cookie), { store: s });
        expect(res.status).toBe(502);
        expect(res.headers.getSetCookie()).toEqual([]);
      }
    }
  });
});

describe("the cookies", () => {
  it("never outlive the sign-in", () => {
    const set = sessionCookies({ accessToken: "a", expiresIn: 3600, refreshToken: "r" }, 120, true);
    expect([maxAge(set, "wl_access"), maxAge(set, "wl_refresh")]).toEqual([120, 120]);
  });

  it("read a token's times, or say they are not there", () => {
    const s = auth.signIn(DAY);
    expect(Math.abs((signedInAt(s.access) ?? 0) - (Date.now() - DAY))).toBeLessThan(2000);
    expect(expiresAt(s.access)).toBeGreaterThan(Date.now());
    for (const bad of ["", "a.b.c", "stand.in.token"]) expect([signedInAt(bad), expiresAt(bad)]).toEqual([null, null]);
  });
});

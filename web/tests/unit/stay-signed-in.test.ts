import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignOutFailed } from "@/components/account/SignOutButton";
import { handleDeleteAccount, handleSignOut } from "@/lib/authRoutes";
import type { PlayerStore } from "@/lib/bnetauth";
import { createRenewer, type Renewer } from "@/lib/renew";
import { expiresAt, heldSession, sessionCookies, SIGNED_IN_S, signedInAt, withSession, type Held } from "@/lib/sessioncookies";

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
/** A server whose token endpoint answers this; the signing keys are the stand-in's. */
const answering = (reply: Response) =>
  createRenewer({
    log: (l) => lines.push(l),
    fetch: (input, init) =>
      new URL(input instanceof Request ? input.url : input).pathname.endsWith("jwks.json")
        ? auth.fetch(input, init)
        : Promise.resolve(reply.clone()),
  });
const jar = (access?: string, refresh?: string) =>
  withSession("theme=dark", { access: access ?? null, refresh: refresh ?? null }, true);
/** The browser an hour after signing in: its access token has run out. */
const old = (s: { session: string; refresh: string }): Held => ({ access: auth.access(s.session, -5), refresh: s.refresh });
const idle = (s: { session: string; refresh: string }) => withSession("theme=dark", old(s), true);
const go = (path: string, cookie: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(`https://site.example${path}`, { method: init.method, headers: { ...init.headers, cookie } }));
/** The Cookie header the page or route is given; null when it is the browser's own. */
const given = (res: Response) => res.headers.get("x-middleware-request-cookie");
const maxAge = (cookies: string[], name: string) =>
  Number(/Max-Age=(\d+)/.exec(cookies.find((c) => c.startsWith(`__Host-${name}=`)) ?? "")?.[1]);

describe("a renewal", () => {
  it("answers with new tokens and what is left of the 30 days", async () => {
    const s = auth.signIn(10 * DAY);
    const r = await server()(CONFIG, old(s), H);
    expect(r).toMatchObject({ kind: "renewed", expiresIn: 3600 });
    if (r.kind !== "renewed") return;
    expect(r.refreshToken).not.toBe(s.refresh);
    expect(Math.abs(r.left - (20 * DAY) / 1000)).toBeLessThan(3);
  });

  it("keeps the end the sign-in set, however often it is renewed", async () => {
    const s = auth.signIn();
    let token = s.refresh;
    let access = s.access;
    for (let day = 1; day < 30; day++) {
      auth.ahead = day * DAY;
      const r = await server()(CONFIG, { access, refresh: token }, H);
      if (r.kind !== "renewed") throw new Error(`day ${day}: ${r.kind}`);
      expect(Math.abs(r.left - (30 - day) * 86_400)).toBeLessThan(3);
      token = r.refreshToken;
      access = r.accessToken;
    }
    auth.ahead = 30 * DAY + 1000;
    // A visitor who kept the cookie past its Max-Age gets nothing, and the session is gone.
    expect(await server()(CONFIG, { access, refresh: token }, H)).toEqual({ kind: "ended" });
    expect(auth.sessions.size).toBe(0);
  });

  it("ends a session whose token does not say when it began", async () => {
    const s = auth.signIn();
    const claims = Buffer.from(JSON.stringify({ session_id: s.session })).toString("base64url");
    const strange = answering(Response.json({ access_token: `head.${claims}.sig`, refresh_token: "refresh99999", expires_in: 3600 }));
    expect(await strange(CONFIG, old(s), H)).toEqual({ kind: "ended" });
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
    expect((await answering(Response.json(body, { status }))(CONFIG, old(auth.signIn()), H)).kind).toBe(kind);
  });

  it("never sends on what is no refresh token", async () => {
    for (const bad of ["short", "has spaces in it", "a".repeat(600)]) {
      expect(await server()(CONFIG, { access: auth.signIn().access, refresh: bad }, H)).toEqual({ kind: "unproved" });
    }
    expect(auth.asked).toBe(0);
  });

  it("leaves an auth server that is down alone for ten seconds", async () => {
    const s = auth.signIn();
    const one = server();
    auth.mode = "down";
    expect((await one(CONFIG, old(s), H)).kind).toBe("unavailable");
    auth.mode = "up";
    expect((await one(CONFIG, old(s), H)).kind).toBe("unavailable");
    expect(auth.asked).toBe(0);
    auth.ahead = 10_001;
    expect((await one(CONFIG, old(s), H)).kind).toBe("renewed");
    expect(lines).toEqual(["session renewal: status=503"]);
  });

  it("gives up on one that does not answer", async () => {
    auth.mode = "silent";
    const from = Date.now();
    expect((await server(30)(CONFIG, old(auth.signIn()), H)).kind).toBe("unavailable");
    expect(Date.now() - from).toBeLessThan(1000);
  });

  it("asks for one session and for one address only so often", async () => {
    const one = server();
    const s = auth.signIn();
    const made = (i: number) => `unknown${String(i).padStart(5, "0")}`;
    for (let i = 0; i < 40; i++) await one(CONFIG, { ...old(s), refresh: made(i) }, H);
    expect(auth.asked).toBe(10);
    for (let i = 0; i < 40; i++) await one(CONFIG, { ...old(auth.signIn()), refresh: made(i) }, H);
    expect(auth.asked).toBe(20);
    // Another address is not held back by this one.
    const elsewhere = new Headers({ "x-real-ip": "203.0.113.9" });
    expect((await one(CONFIG, old(auth.signIn()), elsewhere)).kind).toBe("renewed");
  });
});

describe("requests that arrive together", () => {
  it("share one call in one server", async () => {
    const s = auth.signIn();
    const one = server();
    const held = old(s);
    const all = await Promise.all(Array.from({ length: 10 }, () => one(CONFIG, held, H)));
    expect(all.every((r) => r.kind === "renewed")).toBe(true);
    expect(auth.asked).toBe(1);
  });

  it("end with one session and one refresh token across ten servers", async () => {
    const s = auth.signIn();
    const all = await Promise.all(Array.from({ length: 10 }, () => server()(CONFIG, old(s), H)));
    expect(new Set(all.map((r) => (r.kind === "renewed" ? r.refreshToken : r.kind))).size).toBe(1);
    expect(auth).toMatchObject({ asked: 10, rotated: 1 });
    expect([...auth.sessions.keys()]).toEqual([s.session]);
  });

  it("lose nothing when the answer never reached the browser", async () => {
    const s = auth.signIn();
    const lost = await server()(CONFIG, old(s), H);
    auth.ahead = 5 * HOUR;
    const again = await server()(CONFIG, old(s), H);
    if (lost.kind !== "renewed" || again.kind !== "renewed") throw new Error("not renewed");
    expect(again.refreshToken).toBe(lost.refreshToken);
  });

  it("the stand-in does end a session for a token reused late", async () => {
    const s = auth.signIn();
    const b = await server()(CONFIG, old(s), H);
    if (b.kind !== "renewed") throw new Error("not renewed");
    await server()(CONFIG, { access: b.accessToken, refresh: b.refreshToken }, H);
    auth.ahead = HOUR;
    expect(await server()(CONFIG, old(s), H)).toEqual({ kind: "ended" });
    expect(auth.sessions.size).toBe(0);
  });
});

describe("proof that this browser held a session", () => {
  const forged = () => new AuthStandIn().signIn(); // The right shape and key name, signed by somebody else.

  it("is a signed access token, expired or not", async () => {
    const s = auth.signIn();
    expect((await server()(CONFIG, { access: auth.access(s.session, -20 * 86_400), refresh: s.refresh }, H)).kind).toBe("renewed");
  });

  it("is asked for before Supabase is: made-up cookies make no call", async () => {
    const one = server();
    const s = auth.signIn();
    const [head = "", body = "", sig = ""] = s.access.split(".");
    const none = Buffer.from(JSON.stringify({ alg: "none", kid: "key-1" })).toString("base64url");
    const access = [null, "stand.in.token", forged().access, `${head}.${body}.`, `${none}.${body}.${sig}`];
    for (const a of access) expect(await one(CONFIG, { access: a, refresh: s.refresh }, H)).toEqual({ kind: "unproved" });
    expect([auth.asked, auth.keyFetches]).toEqual([0, 1]);
    const res = await go("/me", jar(undefined, "refresh00001"));
    expect(res.headers.getSetCookie().every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(auth.asked).toBe(0);
  });

  it("does not work with another session's refresh token, which then ends", async () => {
    const [mine, other] = [auth.signIn(), auth.signIn()];
    expect(await server()(CONFIG, { ...old(mine), refresh: other.refresh }, H)).toEqual({ kind: "unproved" });
    expect([...auth.sessions.keys()]).toEqual([mine.session]);
  });

  it("follows a new signing key with one more fetch, and unknown keys with one a minute", async () => {
    const one = server();
    await one(CONFIG, old(auth.signIn()), H);
    expect(auth.keyFetches).toBe(1);
    auth.rotateKey("key-2");
    auth.ahead = 61_000;
    const both = await Promise.all([auth.signIn(), auth.signIn()].map((s) => one(CONFIG, old(s), H)));
    expect(both.map((r) => r.kind)).toEqual(["renewed", "renewed"]);
    expect(auth.keyFetches).toBe(2);
    const asked = auth.asked;
    const stranger = new AuthStandIn();
    for (let i = 0; i < 20; i++) {
      stranger.rotateKey(`stranger-${i}`);
      // Kept, not cleared: Supabase's own copy of its keys may be minutes old.
      const got = await one(CONFIG, { access: stranger.signIn().access, refresh: "refresh00001" }, H);
      expect(got.kind).toBe("unavailable");
    }
    expect([auth.keyFetches, auth.asked]).toEqual([2, asked]);
    auth.ahead = 122_000;
    await one(CONFIG, { access: stranger.signIn().access, refresh: "refresh00001" }, H);
    expect(auth.keyFetches).toBe(3);
  });

  it("cannot be given while the keys cannot be fetched, and is looked for again soon", async () => {
    auth.keysUp = false;
    const one = server();
    const s = auth.signIn();
    for (let i = 0; i < 5; i++) expect((await one(CONFIG, old(s), H)).kind).toBe("unavailable");
    expect([auth.asked, auth.keyFetches]).toEqual([0, 1]);
    auth.keysUp = true;
    auth.ahead = 10_001;
    expect((await one(CONFIG, old(s), H)).kind).toBe("renewed");
    // Keys already held outlive a failed fetch.
    auth.keysUp = false;
    auth.ahead = 2 * HOUR;
    expect((await one(CONFIG, old(auth.signIn()), H)).kind).toBe("renewed");
    expect(lines).toEqual(Array(2).fill("session renewal: the signing keys could not be fetched"));
  });

  it("cannot be given when Supabase lists no key it can use", async () => {
    const s = auth.signIn();
    const held = old(s);
    auth.keys = [];
    const one = server();
    for (let i = 0; i < 5; i++) expect(await one(CONFIG, held, H)).toEqual({ kind: "unavailable" });
    expect([auth.asked, auth.keyFetches]).toEqual([0, 1]);
    expect(lines).toEqual(["session renewal: Supabase lists no ES256 signing key"]);
  });

  it("must come from this project's auth address", async () => {
    const s = auth.signIn();
    auth.url = "https://other.supabase.co";
    expect(await server()(CONFIG, old(s), H)).toEqual({ kind: "unproved" });
    expect(auth.asked).toBe(0);
  });
});

describe("the names without the prefix, on https", () => {
  it("count as signed out and go, whatever they hold", async () => {
    const s = auth.signIn();
    for (const access of [s.access, auth.access(s.session, -5), "stand.in.token"]) {
      const res = await go("/me", `theme=dark; wl_access=${access}; wl_refresh=${s.refresh}`);
      expect(given(res)).toBe("theme=dark");
      expect(res.headers.getSetCookie().map((c) => c.split(";").slice(0, 2).join(";"))).toEqual([
        "wl_access=; Max-Age=0",
        "wl_refresh=; Max-Age=0",
      ]);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
    }
    expect(auth.asked).toBe(0);
  });

  it("never win over the prefixed ones, nor fill in for one", async () => {
    const [mine, planted] = [auth.signIn(), auth.signIn()];
    const res = await go("/me", `wl_access=${planted.access}; wl_refresh=${planted.refresh}; __Host-wl_access=${mine.access}`);
    expect(given(res)).toBe(`__Host-wl_access=${mine.access}`);
    expect(res.headers.getSetCookie().map((c) => c.split(";")[0])).toEqual(["wl_access=", "wl_refresh="]);
  });

  it("are not read by a route either; on http on this machine they are the only ones", () => {
    const cookie = "wl_access=a; wl_refresh=r; __Host-wl_access=b";
    expect(heldSession(new Headers({ cookie }))).toEqual({ access: "b", refresh: null });
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(heldSession(new Headers({ cookie, host: "127.0.0.1:3107" }))).toEqual({ access: "a", refresh: "r" });
    expect(heldSession(new Headers({ cookie, host: "evil.example" }))).toEqual({ access: "b", refresh: null });
  });
});

describe("the proxy", () => {
  it.each(["/characters", "/api/shell"])("renews for %s, for this request and for the browser", async (path) => {
    const s = auth.signIn();
    const res = await go(path, idle(s));
    const set = res.headers.getSetCookie();
    // The two, and the names from before the prefix, which go.
    expect(set.map((c) => c.split("=")[0])).toEqual(["__Host-wl_access", "__Host-wl_refresh", "wl_access", "wl_refresh"]);
    for (const c of set) expect(c).toMatch(/; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
    expect(maxAge(set, "wl_access")).toBeGreaterThan(SIGNED_IN_S - 5);
    expect(maxAge(set, "wl_refresh")).toBeGreaterThan(SIGNED_IN_S - 5);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const pairs = set.slice(0, 2).map((c) => c.split(";")[0] ?? "");
    expect(given(res)).toBe(["theme=dark", ...pairs].join("; "));
  });

  it("renews a token in its last minute, and leaves a good one", async () => {
    const s = auth.signIn();
    expect((await go("/me", jar(auth.access(s.session, 30), s.refresh))).headers.getSetCookie()).toHaveLength(4);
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
      expect((await go(path, idle(s))).headers.getSetCookie(), path).toEqual([]);
    }
    expect(auth.asked).toBe(0);
  });

  it("draws the signed-in home page when the access token has run out", async () => {
    const res = await go("/", idle(auth.signIn()));
    expect(res.headers.get("x-middleware-rewrite")).toBe("https://site.example/home-signed-in");
    expect(given(res)).toContain("__Host-wl_access=");
  });

  it("clears both cookies of a refused token, and does not come back", async () => {
    const res = await go("/me", jar(auth.access(auth.signIn().session, -5), "refresh00000"));
    const set = res.headers.getSetCookie();
    expect(set.map((c) => c.split(";").slice(0, 2).join(";"))).toEqual(
      ["wl_access", "wl_refresh", "__Host-wl_access", "__Host-wl_refresh"].map((name) => `${name}=; Max-Age=0`),
    );
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(given(res)).toBe("theme=dark");
    expect(res.headers.get("location")).toBeNull();
  });

  it("keeps the cookies through an outage, and the last minute of a token", async () => {
    const s = auth.signIn();
    auth.mode = "down";
    const gone = await go("/me", jar(auth.access(s.session, -5), s.refresh));
    expect(gone.headers.getSetCookie()).toEqual([]);
    expect(given(gone)).toBe(`theme=dark; __Host-wl_refresh=${s.refresh}`);
    const last = auth.access(s.session, 30);
    expect(given(await go("/me", jar(last, s.refresh)))).toContain(`wl_access=${last}`);
  });

  it("moves a visitor of the old address without touching a cookie", async () => {
    vi.stubEnv("REDIRECT_OLD_SITE_ADDRESS", "1");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://battlehoned.com");
    const res = await go("/me", idle(auth.signIn()), { headers: { host: "wowlab-peach.vercel.app" } });
    expect(res.headers.get("location")).toBe("https://battlehoned.com/me");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(auth.asked).toBe(0);
  });

  it("puts a token in no header but the cookies, and in no log line", async () => {
    const s = auth.signIn();
    const res = await go("/me", idle(s));
    const secrets = res.headers.getSetCookie().map((c) => /=([^;]+)/.exec(c)?.[1] ?? "");
    for (const [name, value] of res.headers) {
      if (/^(set-cookie|x-middleware-(request-|set-)cookie)$/.test(name)) continue;
      for (const t of [...secrets, s.refresh]) expect(value, name).not.toContain(t);
    }
    auth.mode = "down";
    await go("/me", idle(s));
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
      const res = await go(path, idle(s), { method: "POST" });
      expect(res.headers.getSetCookie()).toEqual([]);
      const cookie = given(res) ?? "";
      const { s: st, revoked } = store();
      const done = await (path.endsWith("signout") ? handleSignOut : handleDeleteAccount)(post(path, cookie), { store: st });
      expect(done.status).toBe(200);
      expect(done.headers.getSetCookie().filter((c) => c.includes("Max-Age=0"))).toHaveLength(4);
      if (path.endsWith("signout")) expect(revoked).toEqual([/wl_access=([^;]+)/.exec(cookie)?.[1]]);
    },
  );

  /** A store that asks the stand-in, as the real one asks Supabase. */
  const real = () =>
    store({
      userOf: (t) => Promise.resolve(auth.answer("user", t, "")?.status === 200 ? "user-1" : null),
      signOut: (t) => (auth.answer("logout", t, ""), Promise.resolve()),
    }).s;

  it("goes through the refresh token when the access token is refused", async () => {
    const s = auth.signIn();
    const res = await handleSignOut(post("/api/auth/signout", idle(s)), { store: real(), renew: server() });
    expect([res.status, await res.json()]).toEqual([200, { signedOut: true, ended: true }]);
    expect(auth.sessions.size).toBe(0);
  });

  it("does not say it worked when it did not, and forgets the sign-in here when asked to", async () => {
    const s = auth.signIn();
    auth.mode = "down";
    const cookie = given(await go("/api/auth/signout", idle(s), { method: "POST" })) ?? "";
    const deps = { store: real(), renew: server() };
    const kept = await handleSignOut(post("/api/auth/signout", cookie), deps);
    expect([kept.status, kept.headers.getSetCookie()]).toEqual([502, []]);
    const anyway = await handleSignOut(post("/api/auth/signout?anyway=1", cookie), deps);
    expect([anyway.status, await anyway.json()]).toEqual([200, { signedOut: true, ended: false }]);
    expect(anyway.headers.getSetCookie()).toHaveLength(4);
    const foreign = new Request("https://site.example/api/auth/signout?anyway=1", { method: "POST", headers: { cookie } });
    expect((await handleSignOut(foreign, deps)).status).toBe(403);
  });

  it("keeps an unproved refresh token for the route, which says it cannot end it", async () => {
    const cookie = jar(undefined, "refresh00001");
    const res = await go("/api/auth/signout", cookie, { method: "POST" });
    expect(res.headers.getSetCookie()).toEqual([]);
    const done = await handleSignOut(post("/api/auth/signout", given(res) ?? ""), { store: real(), renew: server() });
    expect(done.status).toBe(502);
    expect(auth.asked).toBe(0);
  });

  it("offers it in words", () => {
    const out = renderToStaticMarkup(createElement(SignOutFailed, { busy: false, onAnyway: () => undefined }));
    expect(out).toContain("Remove from this browser anyway");
    expect(out).toContain("it ends by itself within 30 days");
  });

  it("says it did not work while the session cannot be named or checked", async () => {
    const { s } = store({ userOf: () => Promise.reject(new Error("getUser")) });
    for (const run of [handleSignOut, handleDeleteAccount]) {
      for (const cookie of ["__Host-wl_refresh=refresh00001", "__Host-wl_access=ACCESSTOKEN"]) {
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

  it("have the plain names, and no Secure, on http only", () => {
    const set = sessionCookies({ accessToken: "a", expiresIn: 3600, refreshToken: "r" }, 120, false);
    const flags = "Max-Age=120; Path=/; HttpOnly; SameSite=Lax";
    expect(set).toEqual([`wl_access=a; ${flags}`, `wl_refresh=r; ${flags}`]);
  });

  it("read a token's times, or say they are not there", () => {
    const s = auth.signIn(DAY);
    expect(Math.abs((signedInAt(s.access) ?? 0) - (Date.now() - DAY))).toBeLessThan(2000);
    expect(expiresAt(s.access)).toBeGreaterThan(Date.now());
    for (const bad of ["", "a.b.c", "stand.in.token"]) expect([signedInAt(bad), expiresAt(bad)]).toEqual([null, null]);
  });
});

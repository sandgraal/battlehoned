import { createHash } from "node:crypto";

import { describe, expect, it, vi } from "vitest";

import empty from "../../fixtures/blizzard/user-wow-empty.json";
import userWow from "../../fixtures/blizzard/user-wow.json";
import userinfo from "../../fixtures/blizzard/userinfo.json";
import token from "../../fixtures/blizzard/token.json";
import { handleCallback, handleDeleteAccount, handlePurge, handlePurgeArt, handleSignOut, handleStart } from "@/lib/authRoutes";
import {
  accountEmail,
  pepper,
  checkState,
  StoreError,
  readCharacters,
  type ClaimedCharacter,
  type Fetch,
  type PlayerStore,
} from "@/lib/bnetauth";
import { playerStore } from "@/lib/playerstore";
import { RateLimiter } from "@/lib/ratelimit";
import { ACCESS_COOKIE } from "@/lib/sessioncookies";

// Every Blizzard answer is constructed (fixtures/blizzard/README.md). Nothing
// reaches Blizzard or Supabase: fetch and the store are stand-ins.

const PEPPER = "constructed-pepper-0123456789";
const ENV = {
  NEXT_PUBLIC_SITE_URL: "https://site.example",
  BLIZZARD_CLIENT_ID: "constructedclientid000000000001",
  BLIZZARD_CLIENT_SECRET: "constructedSECRETvalue0000000099",
  BNET_ID_PEPPER: PEPPER,
};
const RANDOM = (n: number) => Buffer.alloc(n, 7);

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function blizzard(profile: unknown = userWow, asked: { url: string; init: RequestInit }[] = []): Fetch {
  return (url, init) => {
    asked.push({ url, init });
    if (url === "https://oauth.battle.net/token") return Promise.resolve(json(200, token));
    if (url === "https://oauth.battle.net/userinfo") return Promise.resolve(json(200, userinfo));
    if (url.includes(".api.blizzard.com/profile/user/wow")) {
      return Promise.resolve(url.startsWith("https://us.") ? json(200, profile) : json(404, {}));
    }
    return Promise.reject(new Error(`unexpected ${url}`));
  };
}

interface Calls {
  emails: string[];
  claimed: { userId: string; chars: ClaimedCharacter[] }[];
  deleted: string[];
  art: string[];
  sweeps: number;
  revoked: string[];
  purges: number;
}

function store(calls: Calls): PlayerStore {
  return {
    signIn(email) {
      calls.emails.push(email);
      return Promise.resolve({
        session: { accessToken: "ACCESSTOKEN123", expiresIn: 3600, refreshToken: "refreshtok01" },
        userId: "user-1",
      });
    },
    claim(userId, chars) {
      calls.claimed.push({ userId, chars });
      return Promise.resolve(chars.length);
    },
    hasListing() {
      return Promise.resolve(false);
    },
    purge() {
      calls.purges += 1;
      return Promise.resolve(3);
    },
    removeArt(id) {
      calls.art.push(id);
      return Promise.resolve();
    },
    sweepArt() {
      calls.sweeps += 1;
      return Promise.resolve(2);
    },
    deleteAccount(id) {
      calls.deleted.push(id);
      return Promise.resolve();
    },
    signOut(t) {
      calls.revoked.push(t);
      return Promise.resolve();
    },
    userOf(t) {
      return Promise.resolve(t === "ACCESSTOKEN123" ? "user-1" : null);
    },
  };
}

const calls = (): Calls => ({ emails: [], claimed: [], deleted: [], art: [], sweeps: 0, revoked: [], purges: 0 });

function startThenCookie(): { state: string; cookie: string; location: URL } {
  const res = handleStart(new Request("https://site.example/api/auth/bnet/start"), {
    env: ENV,
    random: RANDOM,
    limiter: new RateLimiter(10, 60_000),
  });
  const location = new URL(res.headers.get("location") ?? "");
  const set = res.headers.get("set-cookie") ?? "";
  const cookie = /wl_bnet_oauth=([^;]+)/.exec(set)?.[1] ?? "";
  return { state: location.searchParams.get("state") ?? "", cookie, location };
}

describe("start", () => {
  it("redirects to Battle.net with state and a PKCE challenge, and sets an HttpOnly cookie", () => {
    const res = handleStart(new Request("https://site.example/api/auth/bnet/start"), {
      env: ENV,
      random: RANDOM,
      limiter: new RateLimiter(10, 60_000),
    });
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.get("location") ?? "");
    expect(loc.origin + loc.pathname).toBe("https://oauth.battle.net/authorize");
    expect(loc.searchParams.get("client_id")).toBe(ENV.BLIZZARD_CLIENT_ID);
    expect(loc.searchParams.get("redirect_uri")).toBe("https://site.example/api/auth/bnet/callback");
    expect(loc.searchParams.get("scope")).toBe("openid wow.profile");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    // The secret never leaves the server.
    expect(res.headers.get("location")).not.toContain(ENV.BLIZZARD_CLIENT_SECRET);
    const verifier = cookie.split("=")[1]?.split(";")[0]?.split(".")[1] ?? "";
    expect(loc.searchParams.get("code_challenge")).toBe(createHash("sha256").update(verifier).digest("base64url"));
  });

  it("moves a start on another host to the canonical origin first, once", () => {
    const deps = { env: ENV, random: RANDOM, limiter: new RateLimiter(10, 60_000) };
    const elsewhere = (url: string) => handleStart(new Request(url, { headers: { host: new URL(url).host } }), deps);
    const moved = elsewhere("https://other.example/api/auth/bnet/start");
    expect(moved.status).toBe(303);
    expect(moved.headers.get("location")).toBe("https://site.example/api/auth/bnet/start?canonical=1");
    expect(moved.headers.get("set-cookie")).toBeNull();
    const there = elsewhere("https://site.example/api/auth/bnet/start?canonical=1");
    expect(there.headers.get("location")).toContain("https://oauth.battle.net/authorize");
    expect(there.headers.get("set-cookie")).toContain("wl_bnet_oauth=");
    // A proxy that rewrites Host must not loop.
    expect(elsewhere("https://other.example/api/auth/bnet/start?canonical=1").headers.get("location")).toContain(
      "oauth.battle.net",
    );
  });

  it("says not-configured without a client, and rate-limits", () => {
    const none = handleStart(new Request("https://site.example/x"), { env: { NEXT_PUBLIC_SITE_URL: "https://site.example" } });
    expect(none.headers.get("location")).toBe("/me?signin=not-configured");
    const limiter = new RateLimiter(1, 60_000);
    const deps = { env: ENV, random: RANDOM, limiter };
    expect(handleStart(new Request("https://site.example/x"), deps).status).toBe(303);
    expect(handleStart(new Request("https://site.example/x"), deps).status).toBe(429);
  });
});

describe("callback", () => {
  async function run(over: { state?: string; cookie?: string; query?: string; profile?: unknown } = {}) {
    const s = startThenCookie();
    const c = calls();
    const asked: { url: string; init: RequestInit }[] = [];
    const q = over.query ?? `code=abc123&state=${over.state ?? s.state}`;
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?${q}`, {
        headers: { cookie: `wl_bnet_oauth=${over.cookie ?? s.cookie}` },
      }),
      { env: ENV, fetch: blizzard(over.profile, asked), store: store(c) },
    );
    return { res, c, asked };
  }

  it("signs in on a constructed answer, claims the Forever characters, and sets session cookies", async () => {
    const { res, c, asked } = await run();
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/characters?signin=ok");
    expect(c.emails).toEqual([accountEmail("123456789", PEPPER)]);
    expect(c.emails[0]).not.toContain("123456789");
    // The server, not the player, supplies the list, for the id it just signed in.
    expect(c.claimed).toEqual([
      {
        userId: "user-1",
        chars: [
          { region: "us", first: "Sandgraal", second: "Rizzen" },
          { region: "us", first: "Otherchar", second: "Rizzen" },
        ],
      },
    ]);
    const cookies = res.headers.getSetCookie().join("\n");
    expect(cookies).toContain("wl_access=ACCESSTOKEN123");
    expect(cookies).toMatch(/wl_access=[^\n]*HttpOnly/);
    // The renewal key, for 30 days, out of the page's reach (M31-18).
    expect(cookies).toContain("__Host-wl_refresh=refreshtok01; Max-Age=2592000; Path=/; HttpOnly; SameSite=Lax; Secure");
    // The Battle.net token is in no cookie and no redirect.
    expect(cookies + (res.headers.get("location") ?? "")).not.toContain(token.access_token);
    const profile = asked.find((a) => a.url.startsWith("https://us.api.blizzard.com/profile/user/wow"));
    expect(profile?.url).toContain("namespace=profile-forever-us");
    expect(new Headers(profile?.init.headers).get("authorization")).toBe(`Bearer ${token.access_token}`);
    for (const a of asked) expect(a.init.redirect).toBe("error");
  });

  it("claims nothing when the profile lists no Forever characters", async () => {
    const { res, c } = await run({ profile: empty });
    expect(res.headers.get("location")).toBe("/characters?signin=ok");
    expect(c.claimed).toEqual([]);
    expect(c.emails.length).toBe(1);
  });

  it("refuses a wrong state, a missing cookie, and a denied sign-in", async () => {
    const bad = await run({ state: "x".repeat(32) });
    expect(bad.res.headers.get("location")).toBe("/me?signin=bad-state");
    expect(bad.c.emails).toEqual([]);
    expect(bad.asked).toEqual([]);
    const nocookie = await run({ cookie: "garbage" });
    expect(nocookie.res.headers.get("location")).toBe("/me?signin=bad-state");
    const denied = await run({ query: "error=access_denied&state=x" });
    expect(denied.res.headers.get("location")).toBe("/me?signin=denied");
  });

  it("turns a Blizzard failure into a fixed word and never echoes it", async () => {
    const s = startThenCookie();
    const c = calls();
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=abc&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}` },
      }),
      { env: ENV, fetch: () => Promise.resolve(json(500, { error: "SECRET-DETAIL" })), store: store(c) },
    );
    expect(res.headers.get("location")).toBe("/me?signin=unavailable");
    expect(c.emails).toEqual([]);
  });

  it("is not configured without a store", async () => {
    const res = await handleCallback(new Request("https://site.example/api/auth/bnet/callback?code=a&state=b"), {
      env: ENV,
      store: null,
    });
    expect(res.headers.get("location")).toBe("/me?signin=not-configured");
  });
});

describe("a failed claim", () => {
  it("does not cost the player their sign-in", async () => {
    const s = startThenCookie();
    const c = calls();
    const base = store(c);
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=abc&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}` },
      }),
      { env: ENV, fetch: blizzard(), store: { ...base, claim: () => Promise.reject(new Error("claim_characters")) } },
    );
    expect(res.headers.get("location")).toMatch(/^\/characters\?signin=ok/);
    expect(res.headers.getSetCookie().join("\n")).toContain("wl_access=ACCESSTOKEN123");
  });

  it("keeps a non-ASCII letters-only name that the database accepts", () => {
    const l = readCharacters({ wow_accounts: [{ characters: [{ name: "Zoë", surname: "Ábc" }] }] }, "us");
    expect(l.characters).toEqual([{ region: "us", first: "Zoë", second: "Ábc" }]);
  });
});

describe("a region that fails", () => {
  async function signIn(euStatus: number, existing: boolean) {
    const s = startThenCookie();
    const c = calls();
    const base = blizzard();
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=abc&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}` },
      }),
      {
        env: ENV,
        fetch: (url, init) => (url.startsWith("https://eu.") ? Promise.resolve(json(euStatus, {})) : base(url, init)),
        store: { ...store(c), hasListing: () => Promise.resolve(existing) },
      },
    );
    expect(res.headers.get("location")).toMatch(/^\/characters\?signin=ok/);
    return c.claimed.length;
  }

  it("never replaces an existing list with an incomplete one", async () => {
    expect(await signIn(500, true)).toBe(0);
    expect(await signIn(403, true)).toBe(0);
  });

  it("records what was read for a player with no list, and replaces when the region has no account", async () => {
    expect(await signIn(500, false)).toBe(1);
    expect(await signIn(404, true)).toBe(1);
  });
});

describe("what a failure says and logs", () => {
  async function fail(fetchFor: Fetch, over: Partial<PlayerStore> = {}) {
    const s = startThenCookie();
    const lines: string[] = [];
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=CODEVALUE&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}` },
      }),
      { env: ENV, fetch: fetchFor, store: { ...store(calls()), ...over }, log: (l) => lines.push(l) },
    );
    const logged = lines.join("\n");
    for (const secret of ["CODEVALUE", token.access_token, ENV.BLIZZARD_CLIENT_SECRET, "players.invalid", "123456789"]) {
      expect(logged).not.toContain(secret);
    }
    return { to: res.headers.get("location"), lines };
  }

  const at =
    (url: string, status: number): Fetch =>
    (asked, init) =>
      asked === url ? Promise.resolve(json(status, {})) : blizzard()(asked, init);

  it("names the Blizzard step and its status", async () => {
    expect(await fail(at("https://oauth.battle.net/token", 401))).toEqual({
      to: "/me?signin=unavailable",
      lines: ["bnet sign-in: step=token status=401"],
    });
    expect((await fail(at("https://oauth.battle.net/userinfo", 503))).lines).toEqual([
      "bnet sign-in: step=userinfo status=503",
    ]);
  });

  it("does not blame Battle.net for the site's own failure", async () => {
    const r = await fail(blizzard(), {
      signIn: (email) => Promise.reject(new StoreError("createUser", { status: 401, code: `bad ${email}` })),
    });
    expect(r).toEqual({ to: "/me?signin=site-error", lines: ["bnet sign-in: step=createUser status=401"] });
    const plain = await fail(blizzard(), { signIn: (email) => Promise.reject(new Error(email)) });
    expect(plain.lines).toEqual(["bnet sign-in: step=store.signIn status=none"]);
  });

  it("logs a failed claim and still signs in", async () => {
    const r = await fail(blizzard(), {
      claim: () => Promise.reject(new StoreError("claim_characters", { status: 404, code: "PGRST202" })),
    });
    expect(r.to).toMatch(/^\/characters\?signin=ok/);
    expect(r.lines).toEqual(["bnet sign-in: step=claim_characters status=404 code=PGRST202"]);
  });
});

describe("the Supabase keys", () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://db.example", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "anon-key" };

  it("refuses the publishable key as the service key, and says why", () => {
    for (const bad of ["sb_publishable_constructed", "anon-key"]) {
      const lines: string[] = [];
      expect(playerStore({ ...env, SUPABASE_SERVICE_ROLE_KEY: bad }, (l) => lines.push(l))).toBeNull();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("SUPABASE_SERVICE_ROLE_KEY holds the publishable key");
      expect(lines[0]).not.toContain(bad);
    }
    expect(playerStore({ ...env, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_constructed" })).not.toBeNull();
  });

  it("names the admin call that was refused", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(json(401, { message: "Invalid API key" })));
    try {
      const made = playerStore({ ...env, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_constructed" });
      await expect(made?.signIn("bnet-constructed@players.invalid")).rejects.toMatchObject({
        step: "createUser",
        status: 401,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("readCharacters", () => {
  it("skips unreadable names, dedupes, and treats an empty list as not listed", () => {
    const l = readCharacters(userWow, "us");
    expect(l.characters.map((x) => x.first)).toEqual(["Sandgraal", "Otherchar"]);
    expect(readCharacters(empty, "us").listed).toBe(false);
    expect(readCharacters("nonsense", "us").listed).toBe(false);
    expect(readCharacters({ wow_accounts: [{ characters: [{ name: "Aa", realm: { name: "Bb" } }, { name: "aa", realm: { name: "bb" } }] }] }, "eu").characters).toHaveLength(1);
  });

  it("checkState is exact", () => {
    expect(checkState(`${"a".repeat(32)}.${"b".repeat(43)}`, "a".repeat(32))).toBe("b".repeat(43));
    expect(checkState(`${"a".repeat(32)}.${"b".repeat(43)}`, "a".repeat(31) + "c")).toBeNull();
    expect(checkState(null, "x")).toBeNull();
  });
});

describe("delete account (unlink)", () => {
  const req = (headers: Record<string, string>) =>
    new Request("https://site.example/api/account/delete", { method: "POST", headers });

  it("deletes the signed-in player's account and clears the cookies", async () => {
    const c = calls();
    const res = await handleDeleteAccount(req({ origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` }), { env: ENV, store: store(c) });
    expect(res.status).toBe(200);
    expect(c.deleted).toEqual(["user-1"]);
    expect(res.headers.getSetCookie().join("\n")).toMatch(/wl_access=; .*Max-Age=0/);
  });

  it("removes the art files first, for the session's own id, never one from the request", async () => {
    const c = calls();
    const order: string[] = [];
    const st = store(c);
    const res = await handleDeleteAccount(
      new Request("https://site.example/api/account/delete?player=victim", {
        method: "POST",
        headers: { origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` },
        body: JSON.stringify({ userId: "victim" }),
      }),
      {
        env: ENV,
        store: {
          ...st,
          removeArt: (id) => (order.push("art"), st.removeArt(id)),
          deleteAccount: (id) => (order.push("account"), st.deleteAccount(id)),
        },
      },
    );
    expect(res.status).toBe(200);
    expect(order).toEqual(["art", "account"]);
    expect(c.art).toEqual(["user-1"]);
  });

  it("keeps the account and says so when the art files cannot be removed", async () => {
    const c = calls();
    const res = await handleDeleteAccount(req({ origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` }), {
      env: ENV,
      store: { ...store(c), removeArt: () => Promise.reject(new Error("art remove")) },
    });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "art-kept" });
    expect(c.deleted).toEqual([]);
    expect(res.headers.getSetCookie()).toEqual([]);
  });

  it("refuses a foreign origin, a missing origin and a signed-out caller", async () => {
    const c = calls();
    expect((await handleDeleteAccount(req({ origin: "https://evil.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` }), { env: ENV, store: store(c) })).status).toBe(403);
    expect((await handleDeleteAccount(req({ cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` }), { env: ENV, store: store(c) })).status).toBe(403);
    expect((await handleDeleteAccount(req({ origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=nope` }), { env: ENV, store: store(c) })).status).toBe(401);
    expect(c.deleted).toEqual([]);
    expect(c.art).toEqual([]);
  });
});

describe("signing in over an earlier session (M31-18)", () => {
  const over = async (st: Partial<PlayerStore>, c: Calls) => {
    const s = startThenCookie();
    const work: (() => Promise<void>)[] = [];
    const lines: string[] = [];
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=abc&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}; __Host-${ACCESS_COOKIE}=EARLIER-TOKEN` },
      }),
      {
        env: ENV,
        fetch: blizzard(),
        store: { ...store(c), userOf: () => Promise.resolve("user-0"), ...st },
        later: (w) => work.push(w),
        log: (l) => lines.push(l),
      },
    );
    expect(res.headers.get("location")).toBe("/characters?signin=ok");
    expect(c.revoked).toEqual([]);
    for (const w of work) await w();
    return lines;
  };

  it("ends the earlier one, after the answer", async () => {
    const c = calls();
    expect(await over({}, c)).toEqual([]);
    expect(c.revoked).toEqual(["EARLIER-TOKEN"]);
  });

  it("signs in all the same when that fails, and says so in the log", async () => {
    const lines = await over({ signOut: () => Promise.reject(new Error("signOut")) }, calls());
    expect(lines).toEqual(["bnet sign-in: the earlier session was not ended"]);
  });
});

describe("sign out", () => {
  const req = (headers: Record<string, string>) =>
    new Request("https://site.example/api/auth/signout", { method: "POST", headers });
  const mine = { origin: "https://site.example", cookie: `__Host-${ACCESS_COOKIE}=ACCESSTOKEN123` };

  it("revokes the session and clears both cookies", async () => {
    const c = calls();
    const res = await handleSignOut(req(mine), { env: ENV, store: store(c) });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(c.revoked).toEqual(["ACCESSTOKEN123"]);
    expect(c.deleted).toEqual([]);
    const cookies = res.headers.getSetCookie().join("\n");
    expect(cookies).toMatch(/wl_access=; .*Max-Age=0/);
    expect(cookies).toMatch(/wl_refresh=; .*Max-Age=0/);
  });

  it("refuses a foreign or missing origin", async () => {
    const c = calls();
    for (const headers of [{ ...mine, origin: "https://evil.example" }, { cookie: mine.cookie }]) {
      const res = await handleSignOut(req(headers), { env: ENV, store: store(c) });
      expect(res.status).toBe(403);
      expect(res.headers.getSetCookie()).toEqual([]);
    }
    expect(c.revoked).toEqual([]);
  });

  it("clears an expired session's cookies, and keeps them when revoking fails", async () => {
    const c = calls();
    const stale = await handleSignOut(req({ origin: mine.origin, cookie: `__Host-${ACCESS_COOKIE}=nope` }), {
      env: ENV,
      store: store(c),
    });
    expect(stale.status).toBe(200);
    expect(c.revoked).toEqual([]);
    const down = await handleSignOut(req(mine), {
      env: ENV,
      store: { ...store(c), signOut: () => Promise.reject(new Error("signOut")) },
    });
    expect(down.status).toBe(502);
    expect(down.headers.getSetCookie()).toEqual([]);
  });
});

describe("account address", () => {
  it("is keyed by the pepper, hides the id, and fails closed without one", async () => {
    const a = accountEmail("123456789", PEPPER);
    expect(a).toMatch(/^bnet-[0-9a-f]{64}@players\.invalid$/);
    expect(a).not.toBe(accountEmail("123456789", `${PEPPER}x`));
    expect(a).not.toBe(accountEmail("123456790", PEPPER));
    expect(pepper({})).toBeNull();
    expect(pepper({ BNET_ID_PEPPER: "short" })).toBeNull();
    const s = startThenCookie();
    const c = calls();
    const noPepper = { ...ENV, BNET_ID_PEPPER: "" };
    const res = await handleCallback(
      new Request(`https://site.example/api/auth/bnet/callback?code=abc&state=${s.state}`, {
        headers: { cookie: `wl_bnet_oauth=${s.cookie}` },
      }),
      { env: noPepper, fetch: blizzard(), store: store(c) },
    );
    expect(res.headers.get("location")).toBe("/me?signin=not-configured");
    expect(c.emails).toEqual([]);
  });
});

describe("30-day purge route", () => {
  const get = (auth?: string) =>
    new Request("https://site.example/api/cron/purge-claims", { headers: auth ? { authorization: auth } : {} });
  const env = { ...ENV, CRON_SECRET: "constructed-cron-secret-1" };

  it("purges only for the cron secret", async () => {
    const c = calls();
    const ok = await handlePurge(get("Bearer constructed-cron-secret-1"), { env, store: store(c) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ purged: 3 });
    expect(c.purges).toBe(1);
    for (const bad of [undefined, "Bearer wrong", "Bearer constructed-cron-secret-2"]) {
      expect((await handlePurge(get(bad), { env, store: store(c) })).status).toBe(401);
    }
    expect((await handlePurge(get("Bearer "), { env: ENV, store: store(c) })).status).toBe(401);
    expect(c.purges).toBe(1);
  });
});

describe("art sweep route", () => {
  const get = (auth?: string) =>
    new Request("https://site.example/api/cron/purge-art", { headers: auth ? { authorization: auth } : {} });
  const env = { ...ENV, CRON_SECRET: "constructed-cron-secret-1" };

  it("sweeps only for the cron secret", async () => {
    const c = calls();
    const ok = await handlePurgeArt(get("Bearer constructed-cron-secret-1"), { env, store: store(c) });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ removed: 2 });
    for (const bad of [undefined, "Bearer wrong"]) {
      expect((await handlePurgeArt(get(bad), { env, store: store(c) })).status).toBe(401);
    }
    expect((await handlePurgeArt(get("Bearer "), { env: ENV, store: store(c) })).status).toBe(401);
    expect(c.sweeps).toBe(1);
  });

  it("reports unavailable without leaking the cause", async () => {
    const c = calls();
    const res = await handlePurgeArt(get("Bearer constructed-cron-secret-1"), {
      env,
      store: { ...store(c), sweepArt: () => Promise.reject(new Error("SECRET-DETAIL")) },
    });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("SECRET");
  });
});

/**
 * The handlers behind `/api/auth/bnet/start`, `/api/auth/bnet/callback`,
 * `/api/auth/signout`, `/api/account/delete` (M26-09),
 * `/api/account/login-code` (M26-35), and `/api/plans` (queue, and M30-29's
 * look at one plan) and `/api/me/recent`
 * (M27-30). The route files only call these, so the
 * unit tests hand them a request, an environment, a stand-in `fetch` and a
 * stand-in store.
 *
 * Every answer is `private, no-store`. Failures redirect to `/me?signin=<word>` with
 * a fixed word; Blizzard's text never appears. The session cookies are in
 * `sessioncookies.ts`; `proxy.ts` renews them before a route here runs.
 */

import "server-only";

import { timingSafeEqual } from "node:crypto";

import {
  STATE_COOKIE,
  clearStateCookieHeader,
  completeSignIn,
  cookieValue,
  credentials,
  serverLog,
  StoreError,
  startSignIn,
  stateCookieHeader,
  type AuthDeps,
  type Failure,
  type PlayerStore,
} from "./bnetauth";
import { createInvite, playerClient, type Invite } from "./account";
import type { Connection } from "./connection";
import { supabaseConfig, type SupabaseConfig } from "./data";
import { LIVE_COLUMNS, recentRowsFetcher } from "./live";
import { ownOrigin, siteOrigin } from "./origin";
import { readPlan, queuePlan, type PlansClient } from "./plans";
import { playerSession, type AuthClient } from "./player";
import { playerStore } from "./playerstore";
import { clientKey, RateLimiter } from "./ratelimit";
import { renewSession, type Renewer } from "./renew";
import { clearedCookies, heldSession, sessionCookies, SIGNED_IN_S, type Held } from "./sessioncookies";

export interface AuthRouteDeps extends AuthDeps {
  store?: PlayerStore | null;
  limiter?: RateLimiter;
  renew?: Renewer;
  /** Runs what the answer does not wait for (`after` in the route). */
  later?: (work: () => Promise<void>) => void;
}

/** Ten sign-in starts a minute per address. */
export const signInLimiter = new RateLimiter(10, 60_000);

const secure = (origin: string): boolean => origin.startsWith("https://");

/** Whether the request came to the origin's host; true when it names none. */
function onOrigin(request: Request, origin: string): boolean {
  const host = request.headers.get("host")?.trim();
  if (!host) return true;
  try {
    return new URL(`${new URL(origin).protocol}//${host}`).host === new URL(origin).host;
  } catch {
    return false;
  }
}

function redirect(to: string, cookies: string[]): Response {
  const h = new Headers({ Location: to, "Cache-Control": "private, no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(null, { status: 303, headers: h });
}

function fail(failure: Failure, origin: string): Response {
  return redirect(`/me?signin=${failure}`, [clearStateCookieHeader(secure(origin))]);
}

export function handleStart(request: Request, deps: AuthRouteDeps = {}): Response {
  const env = deps.env ?? process.env;
  const origin = siteOrigin(env, request.headers);
  const creds = credentials(env);
  if (!origin || !creds) return redirect("/me?signin=not-configured", []);
  // The state cookie is host-only and `redirect_uri` is on the canonical
  // origin, so a sign-in started on another host would always come back without
  // its cookie. Start over there, once (the mark stops a loop behind a proxy
  // that rewrites Host).
  if (!onOrigin(request, origin) && !new URL(request.url).searchParams.has("canonical")) {
    return redirect(`${origin}/api/auth/bnet/start?canonical=1`, []);
  }
  const limit = (deps.limiter ?? signInLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) {
    return new Response("Too many sign-in attempts.", {
      status: 429,
      headers: { "Retry-After": String(limit.retryAfter), "Cache-Control": "private, no-store" },
    });
  }
  const started = startSignIn(origin, creds, deps.random);
  return redirect(started.location, [stateCookieHeader(started.cookie, secure(origin))]);
}

export async function handleCallback(request: Request, deps: AuthRouteDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const origin = ownOrigin(env, request.headers);
  if (!origin) return redirect("/me?signin=not-configured", []);
  const store = deps.store === undefined ? playerStore(env) : deps.store;
  if (!store) return fail("not-configured", origin);
  const q = new URL(request.url).searchParams;
  const result = await completeSignIn(
    { code: q.get("code"), state: q.get("state"), error: q.get("error") },
    cookieValue(request.headers.get("cookie"), STATE_COOKIE),
    origin,
    store,
    { ...deps, env },
  );
  if (!result.ok) return fail(result.failure, origin);
  const s = secure(origin);
  // The session this browser held until now is ended behind the answer: its
  // cookies are replaced here, and nothing else would ever end it (M31-18).
  const before = heldSession(request.headers.get("cookie"));
  if (before.access || before.refresh) {
    const later = deps.later ?? ((work) => void work());
    later(async () => {
      if (!(await endSession(before, request.headers, store, deps))) {
        (deps.log ?? serverLog)("bnet sign-in: the earlier session was not ended");
      }
    });
  }
  // The player lands on their characters; failures stay on /me (M30-01).
  return redirect("/characters?signin=ok", [
    clearStateCookieHeader(s),
    ...sessionCookies(result.session, SIGNED_IN_S, s),
  ]);
}

function json(status: number, body: unknown, cookies: string[] = []): Response {
  const h = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(JSON.stringify(body), { status, headers: h });
}

/** The session cookies, expired. */
const clearedSession = (origin: string): string[] => clearedCookies(secure(origin));

/** What the browser's session comes to: whose it is and a token that works, over, or nobody can say. */
type Live = { kind: "live"; access: string; userId: string } | { kind: "none" } | { kind: "unknown" };

/**
 * The browser's session, through the refresh token when the access token is
 * refused. `proxy.ts` has renewed an expired one by now, or left the refresh
 * token alone because it could not: that is "unknown", never "none".
 */
async function liveSession(held: Held, headers: Headers, store: PlayerStore, deps: AuthRouteDeps): Promise<Live> {
  try {
    const userId = held.access ? await store.userOf(held.access) : null;
    if (held.access && userId !== null) return { kind: "live", access: held.access, userId };
    if (!held.refresh) return { kind: "none" };
    const config = supabaseConfig(deps.env ?? process.env);
    if (!config) return { kind: "unknown" };
    const got = await (deps.renew ?? renewSession)(config, held, headers);
    if (got.kind === "ended") return { kind: "none" };
    if (got.kind !== "renewed") return { kind: "unknown" };
    const again = await store.userOf(got.accessToken);
    return again === null ? { kind: "none" } : { kind: "live", access: got.accessToken, userId: again };
  } catch {
    return { kind: "unknown" };
  }
}

/** End the browser's session at Supabase; false when it may still be there. */
async function endSession(held: Held, headers: Headers, store: PlayerStore, deps: AuthRouteDeps): Promise<boolean> {
  const live = await liveSession(held, headers, store, deps);
  if (live.kind !== "live") return live.kind === "none";
  try {
    await store.signOut(live.access);
    return true;
  } catch {
    return false;
  }
}

/** The site's origin when the POST names exactly it, else the refusal. */
function fromOwnOrigin(request: Request, env: Record<string, string | undefined>): Response | { origin: string } {
  const origin = ownOrigin(env, request.headers);
  if (!origin) return json(503, { error: "not-configured" });
  if (request.headers.get("origin") !== origin) return json(403, { error: "forbidden" });
  return { origin };
}

/** A POST from this site's own origin, with what the service-role actions need. */
function ownPost(request: Request, deps: AuthRouteDeps): Response | { origin: string; store: PlayerStore } {
  const env = deps.env ?? process.env;
  const own = fromOwnOrigin(request, env);
  if (own instanceof Response) return own;
  const { origin } = own;
  const store = deps.store === undefined ? playerStore(env) : deps.store;
  if (!store) return json(503, { error: "not-configured" });
  return { origin, store };
}

/**
 * Revoke this session and clear its cookies. With no session there is nothing
 * to revoke, and the cookies are cleared all the same. When it cannot be
 * revoked the cookies stay, so the player can try again, or ask with
 * `?anyway=1` to have them cleared: `ended` then says whether the session is
 * over at Supabase too.
 */
export async function handleSignOut(request: Request, deps: AuthRouteDeps = {}): Promise<Response> {
  const own = ownPost(request, deps);
  if (own instanceof Response) return own;
  const ended = await endSession(heldSession(request.headers.get("cookie")), request.headers, own.store, deps);
  const anyway = new URL(request.url).searchParams.get("anyway") === "1";
  if (!ended && !anyway) return json(502, { error: "unavailable" });
  return json(200, { signedOut: true, ended }, clearedSession(own.origin));
}

/**
 * Unlinking Battle.net and deleting the account are one act: Blizzard's terms
 * ask for the player's data to go when they de-link, and every row is keyed
 * to the account, so the account is deleted and every table cascades at once
 * (well inside the one-day promise). POST only, from this site's own origin.
 */
export async function handleDeleteAccount(request: Request, deps: AuthRouteDeps = {}): Promise<Response> {
  const own = ownPost(request, deps);
  if (own instanceof Response) return own;
  const live = await liveSession(heldSession(request.headers.get("cookie")), request.headers, own.store, deps);
  if (live.kind === "unknown") return json(502, { error: "unavailable" });
  if (live.kind === "none") return json(401, { error: "signed-out" });
  const { userId } = live;
  // The pictures go first, through the Storage API, for the id of the
  // verified session. When they cannot be removed the account is kept and the
  // player is told to retry. The alternative, deleting anyway and leaving the
  // files to the daily art_orphans() sweep, was not taken: this way nothing is
  // half-done and the player retries now instead of waiting for the sweep. The
  // cost: a lasting Storage outage blocks deletion until it recovers (M27-31;
  // the owner may overrule).
  try {
    await own.store.removeArt(userId);
  } catch {
    return json(502, { error: "art-kept" });
  }
  try {
    await own.store.deleteAccount(userId);
  } catch {
    return json(502, { error: "unavailable" });
  }
  return json(200, { deleted: true }, clearedSession(own.origin));
}

export interface LoginCodeDeps extends AuthRouteDeps {
  invite?: (config: SupabaseConfig, accessToken: string | undefined) => Promise<Invite>;
}

/**
 * A one-time code for `battlehoned sync login` (M26-35), asked for with the
 * player's own session: the service-role key is never used. The code is in
 * the answer's body only, never logged and never in a URL.
 */
export async function handleLoginCode(request: Request, deps: LoginCodeDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  const own = fromOwnOrigin(request, env);
  if (own instanceof Response) return own;
  const config = supabaseConfig(env);
  if (!config) return json(503, { error: "not-configured" });
  const access = heldSession(request.headers.get("cookie")).access ?? undefined;
  const made = await (deps.invite ?? createInvite)(config, access);
  if (made.kind === "code") return json(200, { code: made.code });
  if (made.kind === "signed-out") return json(401, { error: "signed-out" });
  if (made.kind === "too-many") return json(429, { error: "too-many" });
  // StoreError keeps only a numeric status and a short word as the code.
  const e = new StoreError("create_invite", made);
  (deps.log ?? serverLog)(`login code: step=${e.step} status=${e.status ?? "none"}${e.code ? ` code=${e.code}` : ""}`);
  return json(502, { error: "unavailable" });
}

// ─── the signed-in player's own requests (M27-30) ────────────────────────

/** Thirty plans a minute per address; the database holds a player to 20 waiting. */
export const planLimiter = new RateLimiter(30, 60_000);

/** Above the database's 196,608 bytes of plan body. */
const PLAN_MAX_CHARS = 256 * 1024;

export interface PlayerRouteDeps<C> extends AuthRouteDeps {
  /** A test's stand-in for the client that asks as the player. */
  client?: (config: SupabaseConfig, token: string) => C;
}

/** This request's player, from its own cookie, asking with the publishable key only. */
async function cookiePlayer<C extends AuthClient>(request: Request, config: SupabaseConfig, deps: PlayerRouteDeps<C>) {
  const access = heldSession(request.headers.get("cookie")).access ?? undefined;
  return playerSession<C>(config, {
    accessToken: () => Promise.resolve(access),
    client:
      deps.client ??
      ((c, t) => {
        const made: unknown = playerClient(c, t);
        return made as C;
      }),
  });
}

/**
 * Apply on my PC (M26-16): queue the posted plan in the player's own row. A
 * POST of JSON from this site's own origin, with the session cookie.
 */
export async function handleQueuePlan(
  request: Request,
  deps: PlayerRouteDeps<AuthClient & PlansClient> = {},
): Promise<Response> {
  const env = deps.env ?? process.env;
  const own = fromOwnOrigin(request, env);
  if (own instanceof Response) return own;
  const config = supabaseConfig(env);
  if (!config) return json(503, { error: "not-configured" });
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) {
    return json(415, { error: "not-json" });
  }
  const limit = (deps.limiter ?? planLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return json(429, { error: "rate-limited" });
  try {
    const session = await cookiePlayer(request, config, deps);
    if (!session) return json(401, { error: "signed-out" });
    const text = await request.text();
    if (text.length > PLAN_MAX_CHARS) return json(413, { error: "too-large" });
    let posted: unknown;
    try {
      posted = JSON.parse(text);
    } catch {
      return json(400, { error: "bad-plan" });
    }
    const plan = readPlan(posted);
    if (!plan) return json(400, { error: "bad-plan" });
    const result = await queuePlan(session.db, plan);
    const status = { queued: 200, "no-device": 409, "too-many": 429, "signed-out": 401, failed: 502 }[result.kind];
    return json(status, result);
  } catch {
    return json(502, { error: "unavailable" });
  }
}

/** Looks at one plan: 120 a minute per address. */
export const planPollLimiter = new RateLimiter(120, 60_000);

const PLAN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The part of the player's client this reads, so a test can stand in. */
export interface PlanReadClient extends AuthClient {
  from(table: "plans"): {
    select(columns: string): {
      eq(column: string, value: string): {
        eq(column: string, value: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
      };
    };
  };
}

/**
 * One queued plan's status and times, for the page that queued it (M30-29):
 * only the signed-in player's own row, never the plan's body. Reads only.
 */
export async function handleReadPlan(request: Request, deps: PlayerRouteDeps<PlanReadClient> = {}): Promise<Response> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return json(503, { error: "not-configured" });
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (id === null || [...params.keys()].some((k) => k !== "id")) return json(400, { error: "bad-request" });
  const limit = (deps.limiter ?? planPollLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return json(429, { error: "rate-limited" });
  try {
    const session = await cookiePlayer(request, config, deps);
    if (!session?.userId) return json(401, { error: "signed-out" });
    if (!PLAN_ID.test(id)) return json(200, { status: "missing" });
    const got = await session.db
      .from("plans")
      .select("status, created_at, decided_at, expires_at")
      .eq("player_id", session.userId)
      .eq("id", id)
      .maybeSingle();
    if (got.error) return json(502, { error: "unavailable" });
    if (typeof got.data !== "object" || got.data === null) return json(200, { status: "missing" });
    const row = got.data as Record<string, unknown>;
    return json(200, {
      status: row.status,
      createdAt: row.created_at,
      decidedAt: row.decided_at ?? null,
      expiresAt: row.expires_at ?? null,
    });
  } catch {
    return json(502, { error: "unavailable" });
  }
}

type RecentClient = AuthClient & Parameters<typeof recentRowsFetcher>[0];

/** A row cut to the columns the list reads, whatever the database sent. */
function listed(row: unknown): Record<string, unknown> {
  const from = (typeof row === "object" && row !== null ? row : {}) as Record<string, unknown>;
  return Object.fromEntries(LIVE_COLUMNS.split(",").map((column) => [column, from[column]]));
}

/**
 * The player's newest matches for the live list on `/me`, the allowlisted
 * columns only (`LIVE_COLUMNS`: never the summary). Reads only.
 */
export async function handleRecent(request: Request, deps: PlayerRouteDeps<RecentClient> = {}): Promise<Response> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return json(503, { error: "not-configured" });
  try {
    const session = await cookiePlayer(request, config, deps);
    if (!session?.userId) return json(401, { error: "signed-out" });
    return json(200, { rows: (await recentRowsFetcher(session.db, session.userId)()).map(listed) });
  } catch {
    return json(502, { error: "unavailable" });
  }
}

// ─── has a computer connected (M30-03) ───────────────────────────────────

/** Twenty looks a minute per address (the page looks every 5 seconds at most). */
export const connectionLimiter = new RateLimiter(20, 60_000);

interface ConnectionAnswer {
  data: unknown[] | null;
  error: unknown;
}

/** The part of the player's client this reads, so a test can stand in. */
export interface ConnectionClient extends AuthClient {
  from(table: "devices" | "sync_log"): {
    select(columns: string): {
      order(column: string, options: { ascending: boolean }): { limit(n: number): PromiseLike<ConnectionAnswer> };
    };
  };
}

const idOf = (row: unknown, key: string): string[] => {
  const v = typeof row === "object" && row !== null ? (row as Record<string, unknown>)[key] : null;
  return typeof v === "string" ? [v] : [];
};

/**
 * The player's computers that are connected now, and which have sent
 * something: the ids of their own computers, never a token or its hash. Read
 * as the player; null when it could not be read.
 */
export async function computersOf(db: Pick<ConnectionClient, "from">): Promise<Connection | null> {
  const [devices, log] = await Promise.all([
    db.from("devices").select("id, revoked_at").order("created_at", { ascending: false }).limit(100),
    db.from("sync_log").select("device_id").order("received_at", { ascending: false }).limit(50),
  ]);
  if (devices.error || log.error) return null;
  const live = (devices.data ?? []).filter(
    (row) => (typeof row === "object" && row !== null ? (row as Record<string, unknown>).revoked_at : null) == null,
  );
  return {
    devices: live.flatMap((row) => idOf(row, "id")),
    sent: [...new Set((log.data ?? []).flatMap((row) => idOf(row, "device_id")))],
  };
}

/**
 * Which of the player's computers are connected and which have sent
 * something, for the setup page's own look (M30-03). Reads only, as the
 * player: the ids of their own computers, never a token or its hash.
 */
export async function handleConnection(
  request: Request,
  deps: PlayerRouteDeps<ConnectionClient> = {},
): Promise<Response> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return json(503, { error: "not-configured" });
  const limit = (deps.limiter ?? connectionLimiter).take(clientKey(request.headers), (deps.now?.() ?? new Date()).getTime());
  if (!limit.ok) return json(429, { error: "rate-limited" });
  try {
    const session = await cookiePlayer(request, config, deps);
    if (!session) return json(401, { error: "signed-out" });
    const computers = await computersOf(session.db);
    return computers ? json(200, computers) : json(502, { error: "unavailable" });
  } catch {
    return json(502, { error: "unavailable" });
  }
}

/**
 * The daily 30-day purge (Blizzard's terms), called by the Vercel cron in
 * `vercel.json`. Vercel sends `Authorization: Bearer $CRON_SECRET`; with no
 * secret set, nothing is ever allowed.
 */
function cronAllowed(request: Request, env: Record<string, string | undefined>): boolean {
  const secret = env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(given);
  return secret.length >= 16 && got.length === want.length && timingSafeEqual(got, want);
}

export async function handlePurge(request: Request, deps: AuthRouteDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  if (!cronAllowed(request, env)) return json(401, { error: "unauthorized" });
  const store = deps.store === undefined ? playerStore(env) : deps.store;
  if (!store) return json(503, { error: "not-configured" });
  try {
    return json(200, { purged: await store.purge() });
  } catch {
    return json(502, { error: "unavailable" });
  }
}

/**
 * The daily sweep of `player-art` files whose account is gone (M27-31): what
 * `removeArt` missed. Same cron secret as the 30-day purge.
 */
export async function handlePurgeArt(request: Request, deps: AuthRouteDeps = {}): Promise<Response> {
  const env = deps.env ?? process.env;
  if (!cronAllowed(request, env)) return json(401, { error: "unauthorized" });
  const store = deps.store === undefined ? playerStore(env) : deps.store;
  if (!store) return json(503, { error: "not-configured" });
  try {
    return json(200, { removed: await store.sweepArt() });
  } catch {
    return json(502, { error: "unavailable" });
  }
}

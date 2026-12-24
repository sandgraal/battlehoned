/**
 * Battle.net sign-in (M26-09, ADR-0050): the app's own OAuth route
 * (authorization code with PKCE) and the claim of the characters Blizzard
 * lists for the account. Server-only. Pure of Next and Supabase: `fetch`, the
 * clock and the random source are injected, so tests replay recorded answers
 * and never reach Blizzard (ADR-0012).
 *
 * Rules this module keeps:
 *
 * - **The token is used once and dropped.** The Battle.net access token is
 *   held in memory for the one callback request, never stored, logged or
 *   put in a cookie. Nothing of Blizzard's is kept beyond a character's
 *   region, first name and second name, which the database
 *   re-checks (`claim_characters`) and expires after 30 days.
 * - **Fixed hosts.** The authorize, token, userinfo and profile hosts are
 *   constants; no address from an answer is followed. Redirects are errors.
 * - **No identifier is kept in the clear.** The player is found by an
 *   HMAC-SHA256 of the Battle.net account id under a server-only secret
 *   (`BNET_ID_PEPPER`, `accountEmail`), so the address cannot be reversed by
 *   trying every numeric id without the secret; no BattleTag, no e-mail. The
 *   id itself is not secret from Blizzard or from anyone holding the pepper.
 *   Rotating the pepper strands every account, so it is set once.
 * - **State and PKCE** are random, single-use, in an HttpOnly cookie that
 *   lives ten minutes, and compared in constant time.
 * - **Blizzard's errors are never echoed**; each failure is one fixed word.
 * - **The server log names the step that failed** with an HTTP status or an
 *   error code, never a token, code, secret, address or account id.
 * - **A field Blizzard does not return is missing, never guessed.** Whether
 *   `/profile/user/wow` lists Forever characters is unverified (M26-02,
 *   [verify]); an empty or unreadable list is `listed: false`, and nothing is
 *   claimed. There is no other way to claim a character.
 */

import "server-only";

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { REGIONS, type LookupRegion } from "./blizzard";
import { profileNamespace } from "./links";

export const AUTHORIZE_URL = "https://oauth.battle.net/authorize";
export const TOKEN_URL = "https://oauth.battle.net/token";
export const USERINFO_URL = "https://oauth.battle.net/userinfo";
export const SCOPE = "openid wow.profile";
export const STATE_COOKIE = "wl_bnet_oauth";
export const STATE_MAX_AGE_S = 600;
const REPLY_MAX_BYTES = 1024 * 1024;
const TIMEOUT_MS = 10_000;
const MAX_CHARACTERS = 50;

type Env = Record<string, string | undefined>;
export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface AuthDeps {
  env?: Env;
  fetch?: Fetch;
  now?: () => Date;
  random?: (n: number) => Buffer;
  /** Where the server's log lines go. */
  log?: Log;
}

export type Log = (line: string) => void;

/** A server log line, which the platform keeps. */
export const serverLog: Log = (line) => {
  console.error(line);
};

export const PEPPER_MIN = 16;

/** The server-only secret that keys the account address, or null (fail closed). */
export function pepper(env: Env): string | null {
  const v = env.BNET_ID_PEPPER?.trim() ?? "";
  return v.length >= PEPPER_MIN ? v : null;
}

export type Failure = "not-configured" | "denied" | "bad-state" | "unavailable" | "no-account" | "site-error";

export const FAILURE_WORDS: Record<Failure, string> = {
  "not-configured": "Battle.net sign-in is not open yet.",
  denied: "Battle.net sign-in was cancelled.",
  "bad-state": "That sign-in link expired or was not started here. Start again.",
  unavailable: "Battle.net did not answer. Try again in a minute.",
  "no-account": "Battle.net did not tell us who you are. Try again.",
  "site-error": "The site could not finish signing you in. Try again later.",
};

export interface Credentials {
  clientId: string;
  clientSecret: string;
}

export function credentials(env: Env): Credentials | null {
  const clientId = env.BLIZZARD_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.BLIZZARD_CLIENT_SECRET?.trim() ?? "";
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

const b64url = (b: Buffer): string => b.toString("base64url");

// ─── start ───────────────────────────────────────────────────────────────────

export interface Started {
  location: string;
  /** The cookie value to set (`state.verifier`), HttpOnly, for STATE_COOKIE. */
  cookie: string;
}

/** The authorize address and the cookie that binds the answer to this browser. */
export function startSignIn(origin: string, creds: Credentials, random: (n: number) => Buffer = randomBytes): Started {
  const state = b64url(random(24));
  const verifier = b64url(random(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const url = new URL(AUTHORIZE_URL);
  url.searchParams.set("client_id", creds.clientId);
  url.searchParams.set("redirect_uri", `${origin}/api/auth/bnet/callback`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPE);
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { location: url.toString(), cookie: `${state}.${verifier}` };
}

export function stateCookieHeader(value: string, secure: boolean): string {
  return `${STATE_COOKIE}=${value}; Max-Age=${STATE_MAX_AGE_S}; Path=/api/auth/bnet; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

export function clearStateCookieHeader(secure: boolean): string {
  return `${STATE_COOKIE}=; Max-Age=0; Path=/api/auth/bnet; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

/** The verifier when the cookie and the returned state agree, else null. */
export function checkState(cookie: string | null, state: string | null): string | null {
  if (!cookie || !state) return null;
  const m = /^([A-Za-z0-9_-]{16,64})\.([A-Za-z0-9_-]{16,128})$/.exec(cookie);
  if (!m) return null;
  const a = Buffer.from(m[1] ?? "");
  const b = Buffer.from(state);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return m[2] ?? null;
}

/** The value of one cookie from a Cookie header. */
export function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** A failed database or auth step, with only what is safe to log. */
export class StoreError extends Error {
  readonly status: number | undefined;
  readonly code: string | undefined;

  constructor(
    readonly step: string,
    error: { status?: unknown; code?: unknown } = {},
  ) {
    super(step);
    this.status = typeof error.status === "number" ? error.status : undefined;
    this.code = typeof error.code === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(error.code) ? error.code : undefined;
  }
}

/** One log line: the step, and the status or code. Never a message or a value. */
function failed(log: Log, step: string, e: unknown): void {
  const at = e instanceof StoreError ? e.step : step;
  const status = e instanceof StoreError || e instanceof Unavailable ? e.status : undefined;
  const code = e instanceof StoreError ? e.code : undefined;
  log(`bnet sign-in: step=${at} status=${status ?? "none"}${code ? ` code=${code}` : ""}`);
}

// ─── Blizzard calls ──────────────────────────────────────────────────────────

class Unavailable extends Error {
  /** The HTTP status Blizzard answered with, when it answered. */
  constructor(readonly status?: number) {
    super();
  }
}

async function readJson(res: Response): Promise<unknown> {
  const len = Number(res.headers.get("content-length") ?? "0");
  if (len > REPLY_MAX_BYTES) throw new Unavailable();
  const text = await res.text();
  if (text.length > REPLY_MAX_BYTES) throw new Unavailable();
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Unavailable();
  }
}

async function call(f: Fetch, url: string, init: RequestInit): Promise<unknown> {
  let res: Response;
  try {
    res = await f(url, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Unavailable();
  }
  if (!res.ok) throw new Unavailable(res.status);
  return readJson(res);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Trade the code for an access token. The token is returned, never kept. */
export async function exchangeCode(
  code: string,
  verifier: string,
  origin: string,
  creds: Credentials,
  f: Fetch,
): Promise<string> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: `${origin}/api/auth/bnet/callback`,
    code_verifier: verifier,
  });
  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64");
  const answer = await call(f, TOKEN_URL, {
    method: "POST",
    headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  const token = isRecord(answer) ? answer.access_token : undefined;
  if (typeof token !== "string" || token.length < 8 || token.length > 512) throw new Unavailable();
  return token;
}

/** The Battle.net account id from /userinfo (`id`, or `sub`), as digits. */
export async function fetchAccountId(token: string, f: Fetch): Promise<string | null> {
  const answer = await call(f, USERINFO_URL, { method: "GET", headers: { Authorization: `Bearer ${token}` } });
  if (!isRecord(answer)) return null;
  for (const v of [answer.id, answer.sub]) {
    const s = typeof v === "number" && Number.isSafeInteger(v) ? String(v) : typeof v === "string" ? v : "";
    if (/^[0-9]{1,20}$/.test(s)) return s;
  }
  return null;
}

/** The synthetic, non-deliverable address that identifies the account in Supabase Auth. */
export function accountEmail(accountId: string, secret: string): string {
  const h = createHmac("sha256", secret).update(`wowlab-bnet:${accountId}`).digest("hex");
  return `bnet-${h}@players.invalid`;
}

/**
 * One character Blizzard lists: the first name and the second name (the
 * surname on Forever, the realm on a retail-shaped answer). The database
 * joins them as "First-Second", the companion's form (`claim_characters`).
 */
export interface ClaimedCharacter {
  region: LookupRegion;
  first: string;
  second: string;
}

export interface Listing {
  /** Whether the answer listed at least one readable character. */
  listed: boolean;
  characters: ClaimedCharacter[];
}

/** A listing read from every region. */
export interface RegionListing extends Listing {
  /** False when a region failed, so this may not be the whole list. */
  complete: boolean;
}

const NAME = /^\p{L}{1,24}$/u;

function text(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (isRecord(v)) {
    if (typeof v.name === "string") return v.name;
    if (isRecord(v.name) && typeof v.name.en_US === "string") return v.name.en_US;
  }
  return null;
}

/**
 * Read `wow_accounts[].characters[]`. A Forever character is named by `name`
 * and `surname` (the second name, no realm); a retail-shaped one by `name`
 * and `realm`. Anything else is skipped, never guessed.
 */
export function readCharacters(answer: unknown, region: LookupRegion): Listing {
  const out: ClaimedCharacter[] = [];
  const seen = new Set<string>();
  const accounts = isRecord(answer) && Array.isArray(answer.wow_accounts) ? answer.wow_accounts : [];
  for (const account of accounts.slice(0, 20)) {
    const chars = isRecord(account) && Array.isArray(account.characters) ? account.characters : [];
    for (const c of chars) {
      if (!isRecord(c) || out.length >= MAX_CHARACTERS) continue;
      const first = typeof c.name === "string" ? c.name.normalize("NFC").trim() : "";
      const secondRaw = typeof c.surname === "string" ? c.surname : text(c.realm);
      const second = (secondRaw ?? "").normalize("NFC").trim();
      if (!NAME.test(first) || !NAME.test(second)) continue;
      const key = `${first.toLowerCase()}-${second.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ region, first, second });
    }
  }
  return { listed: out.length > 0, characters: out };
}

/**
 * The player's characters for each region Blizzard answers for. A 404 means no
 * account in that region; any other failure makes the list incomplete.
 */
export async function fetchListing(token: string, f: Fetch, log: Log = serverLog): Promise<RegionListing> {
  const all: ClaimedCharacter[] = [];
  let complete = true;
  for (const region of REGIONS) {
    const url = new URL(`https://${region}.api.blizzard.com/profile/user/wow`);
    url.searchParams.set("namespace", profileNamespace(region));
    try {
      const answer = await call(f, url.toString(), { method: "GET", headers: { Authorization: `Bearer ${token}` } });
      all.push(...readCharacters(answer, region).characters);
    } catch (e) {
      if (!(e instanceof Unavailable && e.status === 404)) {
        complete = false;
        failed(log, `profile-${region}`, e);
      }
    }
  }
  const characters = all.slice(0, MAX_CHARACTERS);
  return { listed: characters.length > 0, characters, complete };
}

// ─── the callback ────────────────────────────────────────────────────────────

/** What the callback needs from Supabase, behind an interface so tests need no database. */
export interface PlayerStore {
  /** Create or find the player for this synthetic address and open a session for them. */
  signIn(email: string): Promise<{ session: SessionTokens; userId: string }>;
  /** Record Blizzard's list for this player (service role; the caller never supplies it). */
  claim(userId: string, chars: ClaimedCharacter[]): Promise<number>;
  /** Whether this player already has a recorded list, read under their own session. */
  hasListing(accessToken: string): Promise<boolean>;
  /** Drop listings older than 30 days and un-claim what they marked (Blizzard's terms). */
  purge(): Promise<number>;
  /** Remove the player's `player-art` files through the Storage API (M27-31); throws on a list or remove error, and leaves what the API will not remove to the daily sweep. */
  removeArt(userId: string): Promise<void>;
  /** Remove the files of accounts already gone (`art_orphans()`); how many. */
  sweepArt(): Promise<number>;
  /** Delete the account; every table cascades from it. */
  deleteAccount(userId: string): Promise<void>;
  /** Revoke the session this access token belongs to; one already gone is fine. */
  signOut(accessToken: string): Promise<void>;
  /** The user id for a session access token, or null when it is refused. Throws when nobody could say. */
  userOf(accessToken: string): Promise<string | null>;
}

export interface SessionTokens {
  accessToken: string;
  expiresIn: number;
  /** What renews the session (`renew.ts`); without one the sign-in lasts as long as the access token. */
  refreshToken?: string;
}

export type CallbackResult =
  | { ok: true; session: SessionTokens; listed: boolean; claimed: number }
  | { ok: false; failure: Failure };

export async function completeSignIn(
  params: { code: string | null; state: string | null; error: string | null },
  cookie: string | null,
  origin: string,
  store: PlayerStore,
  deps: AuthDeps = {},
): Promise<CallbackResult> {
  const env = deps.env ?? process.env;
  const creds = credentials(env);
  const secret = pepper(env);
  if (!creds || secret === null) return { ok: false, failure: "not-configured" };
  if (params.error) return { ok: false, failure: "denied" };
  const verifier = checkState(cookie, params.state);
  if (verifier === null || !params.code || !/^[A-Za-z0-9_.~-]{1,512}$/.test(params.code)) {
    return { ok: false, failure: "bad-state" };
  }
  const f = deps.fetch ?? ((url, init) => fetch(url, init));
  const log = deps.log ?? serverLog;

  // Blizzard first: only a failure here may say Battle.net did not answer.
  let step = "token";
  let accountId: string | null;
  let listing: RegionListing;
  try {
    const token = await exchangeCode(params.code, verifier, origin, creds, f);
    step = "userinfo";
    accountId = await fetchAccountId(token, f);
    if (accountId === null) {
      log("bnet sign-in: step=userinfo status=no-account-id");
      return { ok: false, failure: "no-account" };
    }
    step = "profile";
    listing = await fetchListing(token, f, log);
  } catch (e) {
    failed(log, step, e);
    return { ok: false, failure: "unavailable" };
  }

  let session: SessionTokens;
  let userId: string;
  try {
    ({ session, userId } = await store.signIn(accountEmail(accountId, secret)));
  } catch (e) {
    failed(log, "store.signIn", e);
    return { ok: false, failure: "site-error" };
  }

  // An empty list claims nothing and changes nothing. `claim` replaces the
  // whole list, so an incomplete one (a region failed) is recorded only for a
  // player who has none yet: it must not drop the failed region's claims. A
  // listing nobody refreshes is purged after 30 days.
  let claimed = 0;
  if (listing.listed) {
    try {
      if (listing.complete || !(await store.hasListing(session.accessToken))) {
        claimed = await store.claim(userId, listing.characters);
      }
    } catch (e) {
      // Claiming is best effort: the player is signed in, and the next
      // sign-in claims again. A claim failure never costs them the session.
      failed(log, "store.claim", e);
    }
  }
  return { ok: true, session, listed: listing.listed, claimed };
}

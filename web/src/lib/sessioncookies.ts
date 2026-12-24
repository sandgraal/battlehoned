/**
 * The two cookies a sign-in sets (M26-09, M31-18), and what is read out of an
 * access token. Pure, so the proxy, the routes and the tests share it.
 *
 * - `wl_access`: Supabase's access token, which every read is made with. The
 *   token stops working after an hour; the cookie stays as long as the sign-in,
 *   because the expired token proves this browser held a session (`renew.ts`).
 *   So its presence means nothing: a reader asks Supabase, as they all do.
 * - `wl_refresh`: the key that renews it, for 30 days from the sign-in and
 *   never longer.
 *
 * Both are HttpOnly, SameSite=Lax and host-only. On https they are Secure and
 * carry the `__Host-` prefix, so no other host of the domain can set them. The
 * names without it are for http on this machine only: on https they are never
 * read, and `proxy.ts` clears them.
 */

import { ownOrigin } from "./origin";

export const ACCESS_COOKIE = "wl_access";
export const REFRESH_COOKIE = "wl_refresh";
const HOST = "__Host-";
const PLAIN = [ACCESS_COOKIE, REFRESH_COOKIE];

/** Every name either cookie may have. */
export const SESSION_COOKIES = [...PLAIN, ...PLAIN.map((name) => HOST + name)];

/** How long a sign-in lasts, counted from the sign-in and not extended by use. */
export const SIGNED_IN_S = 30 * 24 * 60 * 60;

/** Without a refresh token, an access token's cookie never outlives a day. */
const ACCESS_MAX_S = 86_400;

export interface CookieTokens {
  accessToken: string;
  /** Seconds the access token lasts. */
  expiresIn: number;
  refreshToken?: string;
}

export interface Held {
  access: string | null;
  refresh: string | null;
}

/** Whether this request came over https, which decides the names; only an http address of this machine is not. */
export function onHttps(headers: { get(name: string): string | null }): boolean {
  return ownOrigin(process.env, headers)?.startsWith("https://") ?? true;
}

/** The session under the names that count here. */
export function pickSession(get: (name: string) => string | undefined, secure: boolean): Held {
  const prefix = secure ? HOST : "";
  return { access: get(prefix + ACCESS_COOKIE) || null, refresh: get(prefix + REFRESH_COOKIE) || null };
}

/** The parts of a Cookie header. */
const parts = (header: string | null): string[] => (header ?? "").split(";").map((p) => p.trim()).filter((p) => p !== "");
const nameOf = (part: string): string => (part.split("=")[0] ?? "").trim();

/** The session a request carries, from its headers. */
export function heldSession(headers: { get(name: string): string | null }): Held {
  const all = parts(headers.get("cookie"));
  return pickSession((name) => {
    const part = all.find((p) => nameOf(p) === name);
    return part?.slice(part.indexOf("=") + 1).trim();
  }, onHttps(headers));
}

/** Whether the request carries a name without the prefix. */
export const hasPlainNames = (header: string | null): boolean => parts(header).some((p) => PLAIN.includes(nameOf(p)));

const flags = (secure: boolean): string => `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
const gone = (names: string[], secure: boolean): string[] => names.map((name) => `${name}=; Max-Age=0; ${flags(secure)}`);

/** The cookies of a session whose sign-in ends in `left` seconds; on https the names without the prefix go. */
export function sessionCookies(tokens: CookieTokens, left: number, secure: boolean): string[] {
  const prefix = secure ? HOST : "";
  const life = Math.max(1, left);
  const access = tokens.refreshToken ? life : Math.min(Math.max(60, tokens.expiresIn), ACCESS_MAX_S, life);
  const out = [`${prefix}${ACCESS_COOKIE}=${tokens.accessToken}; Max-Age=${access}; ${flags(secure)}`];
  if (tokens.refreshToken) out.push(`${prefix}${REFRESH_COOKIE}=${tokens.refreshToken}; Max-Age=${life}; ${flags(secure)}`);
  return secure ? [...out, ...plainGone()] : out;
}

/** The names without the prefix, expired, on https. */
export const plainGone = (): string[] => gone(PLAIN, true);

/** The session cookies, expired, under every name. */
export function clearedCookies(secure: boolean): string[] {
  return gone(secure ? SESSION_COOKIES : PLAIN, secure);
}

/** The request's Cookie header with another session; what is not given is left out. */
export function withSession(header: string | null, held: Held, secure: boolean): string {
  const prefix = secure ? HOST : "";
  const others = parts(header).filter((p) => !SESSION_COOKIES.includes(nameOf(p)));
  if (held.access) others.push(`${prefix}${ACCESS_COOKIE}=${held.access}`);
  if (held.refresh) others.push(`${prefix}${REFRESH_COOKIE}=${held.refresh}`);
  return others.join("; ");
}

/** A token's claims, unverified: only for tokens Supabase just gave us, or to guess whether one is still good. */
function claims(token: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** When the access token stops working, in ms; null when it does not say. */
export function expiresAt(token: string): number | null {
  const exp = claims(token)?.exp;
  return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
}

/**
 * When the player signed in, in ms: the oldest entry of the token's `amr`
 * claim. Supabase writes it from the session's own row, and a renewal does not
 * change it. Read only from a token Supabase has just answered with.
 */
export function signedInAt(token: string): number | null {
  const amr = claims(token)?.amr;
  const times = (Array.isArray(amr) ? (amr as unknown[]) : []).flatMap((entry) => {
    const at = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>).timestamp : null;
    return typeof at === "number" && Number.isFinite(at) && at > 0 ? [at * 1000] : [];
  });
  return times.length > 0 ? Math.min(...times) : null;
}

/** The session the token names; read only from a token Supabase has just answered with. */
export function sessionId(token: string): string | null {
  const id = claims(token)?.session_id;
  return typeof id === "string" ? id : null;
}

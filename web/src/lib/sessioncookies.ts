/**
 * The two cookies a sign-in sets (M26-09, M31-18), and what is read out of an
 * access token. Pure, so the proxy, the routes and the tests share it.
 *
 * - `wl_access`: Supabase's access token, which every read is made with. It
 *   goes when the token does (an hour, by the project's setting).
 * - `wl_refresh`: the key that renews it (`renew.ts`), for 30 days from the
 *   sign-in and never longer.
 *
 * Both are HttpOnly, SameSite=Lax, host-only, and Secure on https.
 */

export const ACCESS_COOKIE = "wl_access";
export const REFRESH_COOKIE = "wl_refresh";

/** How long a sign-in lasts, counted from the sign-in and not extended by use. */
export const SIGNED_IN_S = 30 * 24 * 60 * 60;

/** An access token's cookie never outlives a day, whatever the project's setting says. */
const ACCESS_MAX_S = 86_400;

export interface CookieTokens {
  accessToken: string;
  /** Seconds the access token lasts. */
  expiresIn: number;
  refreshToken?: string;
}

const flags = (secure: boolean): string => `Path=/; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;

/** The cookies of a session whose sign-in ends in `left` seconds. */
export function sessionCookies(tokens: CookieTokens, left: number, secure: boolean): string[] {
  const access = Math.max(1, Math.min(Math.max(60, tokens.expiresIn), ACCESS_MAX_S, left));
  const out = [`${ACCESS_COOKIE}=${tokens.accessToken}; Max-Age=${access}; ${flags(secure)}`];
  if (tokens.refreshToken) {
    out.push(`${REFRESH_COOKIE}=${tokens.refreshToken}; Max-Age=${Math.max(1, left)}; ${flags(secure)}`);
  }
  return out;
}

/** The session cookies, expired. */
export function clearedCookies(secure: boolean): string[] {
  return [ACCESS_COOKIE, REFRESH_COOKIE].map((name) => `${name}=; Max-Age=0; ${flags(secure)}`);
}

/** The request's Cookie header with other session cookies; what is not given is left out. */
export function withSession(header: string | null, access: string | null, refresh: string | null): string {
  const others = (header ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "" && ![ACCESS_COOKIE, REFRESH_COOKIE].includes((part.split("=")[0] ?? "").trim()));
  if (access) others.push(`${ACCESS_COOKIE}=${access}`);
  if (refresh) others.push(`${REFRESH_COOKIE}=${refresh}`);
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

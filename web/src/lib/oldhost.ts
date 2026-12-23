/**
 * The old site address sends page visitors to the new one (M30-15).
 *
 * Off until `REDIRECT_OLD_SITE_ADDRESS=1` is set in the deployment's
 * environment (a server variable, read on each request; Vercel applies a
 * changed variable to the next deployment), and then only when the
 * deployment's configured address (`NEXT_PUBLIC_SITE_URL`) is the new one.
 * While production still names the old host, the new host would send a
 * visitor who signs in back to the old one, and the old host would send them
 * on again: a loop. So the switch alone does nothing until the address is set.
 *
 * Only pages move. A redirect to another host drops the `Authorization`
 * header and the body of a POST, and a cookie never crosses hosts, so these
 * stay on the host they were called on, whatever its name:
 * - everything under `/api` (sign-in start and callback, sign-out, the login
 *   code, delete, the art and plan routes, and the Vercel crons);
 * - the other route handlers: `/sync/revoke`, `/live/feed`;
 * - `/_next`, the files the pages load;
 * - any request that is not a GET or a HEAD, or that carries an
 *   `Authorization` header.
 *
 * The CLI and the companion never call this host: they talk to Supabase
 * (`battlehoned/sync.py`). The exclusions are for browsers that opened a page
 * on the old host, and for anything else that may call it.
 */

import { configuredOrigin } from "./origin";
import { OLD_HOSTS, SITE_ADDRESS } from "./site";

type Env = Record<string, string | undefined>;

/** Paths that are never redirected. A prefix ends in `/`; the others are exact. */
export const STAYS: readonly string[] = ["/api/", "/_next/", "/sync/revoke", "/live/feed"];

export function oldHostRedirectOn(env: Env): boolean {
  return env.REDIRECT_OLD_SITE_ADDRESS === "1";
}

export function staysOnThisHost(pathname: string): boolean {
  return STAYS.some((s) => (s.endsWith("/") ? pathname.startsWith(s) || pathname === s.slice(0, -1) : pathname === s));
}

/** Where a request to the old address goes, or null when it stays. */
export function oldHostTarget(
  env: Env,
  request: { method: string; host: string | null; pathname: string; search: string; authorization: string | null },
): string | null {
  if (!oldHostRedirectOn(env)) return null;
  if (configuredOrigin(env) !== SITE_ADDRESS) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (request.authorization) return null;
  const host = (request.host ?? "").trim().toLowerCase();
  if (!OLD_HOSTS.includes(host)) return null;
  if (staysOnThisHost(request.pathname)) return null;
  return `${SITE_ADDRESS}${request.pathname}${request.search}`;
}

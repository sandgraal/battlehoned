/**
 * The site's public origin, for share links and (later) Open Graph images.
 *
 * Never hard-coded, because the deployment's host changed when the site got
 * its name (M30-15: `lib/site.ts` holds the addresses, this file picks the
 * one a deployment answers on), and never taken from a request header an
 * outsider controls
 * (a share link must not point at another site). In order:
 *
 * 1. `NEXT_PUBLIC_SITE_URL`, when it is a valid http(s) URL;
 * 2. on Vercel (`VERCEL` set), the deployment's own host from Vercel's
 *    system variables: `VERCEL_PROJECT_PRODUCTION_URL` in production,
 *    `VERCEL_BRANCH_URL` (else `VERCEL_URL`) in a preview, always over https;
 *    the branch address stays the same across pushes, so one Battle.net
 *    redirect URI serves a branch;
 * 3. the request's `Host` header, only in development, or when it names this
 *    machine (`localhost`, `127.0.0.1`, as the smoke tests serve it).
 *    `X-Forwarded-Host` is never read, and the scheme is http only for this
 *    machine, https otherwise; `X-Forwarded-Proto` is never read.
 *
 * Otherwise there is no origin, and the page shows no share link.
 */

import { OLD_HOSTS, SITE_HOST } from "./site";

type Env = Record<string, string | undefined>;
type Headers = { get(name: string): string | null };

const HOST = /^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/;
const LOCAL = /^(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

/** The configured origin, or null when unset or not an http(s) URL. */
export function configuredOrigin(env: Env): string | null {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** The deployment's own https origin on Vercel, or null off Vercel. */
export function vercelOrigin(env: Env): string | null {
  if (!env.VERCEL) return null;
  const production = env.VERCEL_ENV === "production";
  const candidates = production
    ? [env.VERCEL_PROJECT_PRODUCTION_URL, env.VERCEL_URL]
    : [env.VERCEL_BRANCH_URL, env.VERCEL_URL, env.VERCEL_PROJECT_PRODUCTION_URL];
  for (const raw of candidates) {
    const host = raw?.trim();
    if (host && HOST.test(host)) return `https://${host}`;
  }
  return null;
}

/**
 * The origin from the request's `Host` header: in development any plain host,
 * in production only this machine. Null otherwise.
 */
export function requestOrigin(env: Env, headers: Headers): string | null {
  const host = (headers.get("host") ?? "").trim();
  if (!host || !HOST.test(host)) return null;
  const local = LOCAL.test(host);
  if (!local && env.NODE_ENV !== "development") return null;
  return `${local ? "http" : "https"}://${host}`;
}

export function siteOrigin(env: Env, headers: Headers): string | null {
  return configuredOrigin(env) ?? vercelOrigin(env) ?? requestOrigin(env, headers);
}

/**
 * The origin a request to this site came to, for the checks that must hold on
 * either address while the site moves (M30-15): the sign-in callback, and the
 * `Origin` header of a POST from a page. It is the request's own `Host` when
 * that is one of the site's two addresses (`SITE_HOST`, `OLD_HOSTS`), and
 * `siteOrigin` otherwise. A header an outsider controls can pick only between
 * the site's own addresses here, never another site.
 */
export function ownOrigin(env: Env, headers: Headers): string | null {
  const host = (headers.get("host") ?? "").trim().toLowerCase();
  if (host === SITE_HOST || OLD_HOSTS.includes(host)) return `https://${host}`;
  return siteOrigin(env, headers);
}

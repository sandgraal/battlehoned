/**
 * The site's public origin, for share links and (later) Open Graph images.
 *
 * Never hard-coded: the deployment's host will change when the site gets its
 * name. `NEXT_PUBLIC_SITE_URL` wins when it is a valid http(s) URL; otherwise
 * the origin comes from the request's host, which Vercel sets. A host header
 * that is not a plain host name (and optional port) is refused, so a crafted
 * header cannot put another site's address into a share link.
 */

type Env = Record<string, string | undefined>;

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

const HOST = /^[A-Za-z0-9.-]{1,253}(:\d{1,5})?$/;

/** The origin from request headers, or null when they do not hold a sane host. */
export function requestOrigin(headers: { get(name: string): string | null }): string | null {
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0]?.trim();
  if (!host || !HOST.test(host)) return null;
  const proto = (headers.get("x-forwarded-proto") ?? "").split(",")[0]?.trim();
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const scheme = proto === "http" || proto === "https" ? proto : local ? "http" : "https";
  return `${scheme}://${host}`;
}

export function siteOrigin(
  env: Env,
  headers: { get(name: string): string | null },
): string | null {
  return configuredOrigin(env) ?? requestOrigin(headers);
}

/**
 * The headers every response carries: the quiet launch and plain hardening.
 * `next.config.ts` sends them; tests/unit/headers.test.ts and the Playwright
 * smoke tests check them.
 *
 * - X-Robots-Tag backs up the noindex metadata for responses that carry no
 *   HTML (robots.txt, errors, images).
 * - The Content-Security-Policy has no nonces yet, so scripts and styles
 *   allow 'unsafe-inline' (Next's inline bootstrap); everything else is this
 *   origin only, plus Supabase for the browser's own reads and Realtime, and
 *   Wowhead's icon host for item and spell icons (images only; M26-12), and
 *   Blizzard's render host for a looked-up character's portrait (M26-10).
 *   Development adds 'unsafe-eval', which Next's dev server needs.
 */

export function contentSecurityPolicy(dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://wow.zamimg.com https://render.worldofwarcraft.com",
    "font-src 'self'",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function securityHeaders(dev: boolean): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(dev) },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Frame-Options", value: "DENY" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    },
  ];
}

/**
 * The player's private pages. `/me` will carry the signed-in player's session
 * (M26-09), so a shared cache must never keep it: `private, no-store`.
 */
export const PRIVATE_PATHS = ["/me", "/me/:path*"] as const;

export function privateHeaders(): { key: string; value: string }[] {
  return [{ key: "Cache-Control", value: "private, no-store" }];
}

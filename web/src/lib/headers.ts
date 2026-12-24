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
 *   Blizzard's render host for a looked-up character's portrait (M26-10);
 *   `blob:` for a 3D model the player opens from their own files, and
 *   Supabase storage for their own pictures (M27-02).
 *   Development adds 'unsafe-eval', which Next's dev server needs.
 */

export function contentSecurityPolicy(dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://wow.zamimg.com https://render.worldofwarcraft.com https://*.supabase.co",
    "font-src 'self'",
    "connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co",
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
 * The pages that read, or will read, the signed-in player's session: a shared
 * cache must never keep them (`private, no-store`).
 */
export const PRIVATE_PATHS = [
  "/home-signed-in",
  "/me",
  "/me/:path*",
  "/characters",
  "/c/:path*",
  "/addons",
  "/addons/:path*",
  "/backups",
  "/keybinds",
  "/matches",
  "/economy",
  "/live",
  "/sync",
  "/explorer",
  "/crew",
  "/crew/:path*",
  "/search",
  "/api/shell",
] as const;

export function privateHeaders(): { key: string; value: string }[] {
  return [{ key: "Cache-Control", value: "private, no-store" }];
}

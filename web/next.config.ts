import type { NextConfig } from "next";

import { PRIVATE_PATHS, privateHeaders, securityHeaders } from "./src/lib/headers";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "./src/lib/sessioncookies";

const SESSION_COOKIES = [ACCESS_COOKIE, REFRESH_COOKIE];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // lib/reportstore reads this folder in demo mode, so it ships with the server.
  outputFileTracingIncludes: {
    "/**": ["./fixtures/reports/*.json"],
    // The best-item tables (M26-31) are read on the server by the pages that set gear against them.
    // Next's tracer finds those files by itself; this list is the fallback, so a page that fails to
    // trace still ships them. tests/unit/nextTraceKeys.test.ts keeps a key for every page that reads them.
    "/search": ["./src/generated/twink-best/**/*.json"],
    "/search/example": ["./src/generated/twink-best/**/*.json"],
    "/c/[id]": ["./src/generated/twink-best/**/*.json"],
    "/characters/listed/[region]/[name]": ["./src/generated/twink-best/**/*.json"],
  },
  // Pages that moved: the 3D viewer is in the centre of the character page (M28-03),
  // the codex is the timeline's look back and Look up is Search (M28-12).
  redirects() {
    return Promise.resolve([
      { source: "/c/:id/model", destination: "/c/:id", permanent: false },
      { source: "/c/:id/codex", destination: "/c/:id/timeline#look-back", permanent: false },
      { source: "/lookup/items", destination: "/search?type=item", permanent: false },
      { source: "/lookup/example", destination: "/search/example", permanent: false },
    ]);
  },
  // `/` fetched ahead by the router, which proxy.ts does not see: the same
  // choice between the static page and the signed-in one.
  rewrites() {
    return Promise.resolve({
      beforeFiles: SESSION_COOKIES.map((key) => ({
        source: "/",
        has: [
          { type: "cookie" as const, key },
          { type: "header" as const, key: "next-router-prefetch" },
        ],
        destination: "/home-signed-in",
      })),
      afterFiles: [],
      fallback: [],
    });
  },
  headers() {
    const dev = process.env.NODE_ENV === "development";
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders(dev) },
      ...PRIVATE_PATHS.map((source) => ({ source, headers: privateHeaders() })),
      // `/` is public and static, but not once a session cookie draws it (proxy.ts).
      ...SESSION_COOKIES.map((key) => ({
        source: "/",
        has: [{ type: "cookie" as const, key }],
        headers: privateHeaders(),
      })),
    ]);
  },
};

export default nextConfig;

import type { NextConfig } from "next";

import { PRIVATE_PATHS, privateHeaders, securityHeaders } from "./src/lib/headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // lib/reportstore reads this folder in demo mode, so it ships with the server.
  outputFileTracingIncludes: { "/**": ["./fixtures/reports/*.json"] },
  // The 3D viewer is in the centre of the character page (M28-03).
  redirects() {
    return Promise.resolve([{ source: "/c/:id/model", destination: "/c/:id", permanent: false }]);
  },
  headers() {
    const dev = process.env.NODE_ENV === "development";
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders(dev) },
      ...PRIVATE_PATHS.map((source) => ({ source, headers: privateHeaders() })),
    ]);
  },
};

export default nextConfig;

import type { NextConfig } from "next";

import { PRIVATE_PATHS, privateHeaders, securityHeaders } from "./src/lib/headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  headers() {
    const dev = process.env.NODE_ENV === "development";
    return Promise.resolve([
      { source: "/:path*", headers: securityHeaders(dev) },
      ...PRIVATE_PATHS.map((source) => ({ source, headers: privateHeaders() })),
    ]);
  },
};

export default nextConfig;

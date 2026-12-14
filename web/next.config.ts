import type { NextConfig } from "next";

import { securityHeaders } from "./src/lib/headers";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  headers() {
    const dev = process.env.NODE_ENV === "development";
    return Promise.resolve([{ source: "/:path*", headers: securityHeaders(dev) }]);
  },
};

export default nextConfig;

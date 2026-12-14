import type { MetadataRoute } from "next";

// Quiet launch (ADR-0050 decision 3): nothing is crawled.
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}

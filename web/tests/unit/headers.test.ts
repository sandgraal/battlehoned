import { describe, expect, it } from "vitest";

import { contentSecurityPolicy, PRIVATE_PATHS, privateHeaders, securityHeaders } from "@/lib/headers";

function header(name: string): string | undefined {
  return securityHeaders(false).find((h) => h.key === name)?.value;
}

describe("security headers", () => {
  it("sends the agreed Content-Security-Policy in production", () => {
    expect(header("Content-Security-Policy")).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data: https://wow.zamimg.com https://render.worldofwarcraft.com; font-src 'self'; " +
        "connect-src 'self' https://*.supabase.co wss://*.supabase.co; frame-ancestors 'none'; " +
        "base-uri 'none'; form-action 'self'; object-src 'none'; upgrade-insecure-requests",
    );
  });

  it("allows Wowhead's icon host for images only (M26-12)", () => {
    const csp = contentSecurityPolicy(false);
    const directives = csp.split("; ").filter((d) => d.includes("zamimg"));
    expect(directives).toEqual(["img-src 'self' data: https://wow.zamimg.com https://render.worldofwarcraft.com"]);
  });

  it("allows Blizzard's render host for images only (M26-10: a looked-up portrait)", () => {
    const csp = contentSecurityPolicy(false);
    const directives = csp.split("; ").filter((d) => d.includes("worldofwarcraft"));
    expect(directives).toEqual(["img-src 'self' data: https://wow.zamimg.com https://render.worldofwarcraft.com"]);
    // The lookup's server requests are not the browser's: no Blizzard host in connect-src.
    expect(csp).not.toContain("api.blizzard.com");
  });

  it("allows eval only in development", () => {
    expect(contentSecurityPolicy(false)).not.toContain("unsafe-eval");
    expect(contentSecurityPolicy(true)).toContain("'unsafe-eval'");
  });

  it("sends HSTS, noindex and the plain hardening headers", () => {
    expect(header("Strict-Transport-Security")).toBe("max-age=63072000; includeSubDomains");
    expect(header("X-Robots-Tag")).toContain("noindex");
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("X-Frame-Options")).toBe("DENY");
  });
});

describe("private pages", () => {
  it("/me is never kept by a shared cache (M26-08, ahead of M26-09's session)", () => {
    expect(PRIVATE_PATHS).toContain("/me");
    expect(privateHeaders()).toEqual([{ key: "Cache-Control", value: "private, no-store" }]);
  });
});

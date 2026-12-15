import { describe, expect, it } from "vitest";

import { configuredOrigin, requestOrigin, siteOrigin, vercelOrigin } from "@/lib/origin";

function hdrs(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

const PROD = { NODE_ENV: "production" };
const DEV = { NODE_ENV: "development" };

describe("site origin", () => {
  it("prefers NEXT_PUBLIC_SITE_URL, trimmed to its origin", () => {
    const env = { ...PROD, NEXT_PUBLIC_SITE_URL: "https://example.test/some/path", VERCEL: "1", VERCEL_URL: "x.vercel.app" };
    expect(siteOrigin(env, hdrs({ host: "other.test" }))).toBe("https://example.test");
  });

  it("ignores a NEXT_PUBLIC_SITE_URL that is not an http(s) URL", () => {
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "javascript:alert(1)" })).toBeNull();
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "not a url" })).toBeNull();
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "" })).toBeNull();
  });

  it("on Vercel uses the deployment's own host, over https", () => {
    const base = { ...PROD, VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "site.example.test", VERCEL_URL: "site-abc123.vercel.app" };
    expect(vercelOrigin({ ...base, VERCEL_ENV: "production" })).toBe("https://site.example.test");
    expect(vercelOrigin({ ...base, VERCEL_ENV: "preview" })).toBe("https://site-abc123.vercel.app");
    expect(vercelOrigin({ VERCEL_URL: "site-abc123.vercel.app" })).toBeNull();
    // A preview's branch address outlives the push; production ignores it.
    const branch = { ...base, VERCEL_BRANCH_URL: "site-git-x.vercel.app" };
    expect(vercelOrigin({ ...branch, VERCEL_ENV: "preview" })).toBe("https://site-git-x.vercel.app");
    expect(vercelOrigin({ ...branch, VERCEL_ENV: "production" })).toBe("https://site.example.test");
  });

  it("in production never takes the host from the request", () => {
    const evil = hdrs({ host: "evil.test", "x-forwarded-host": "evil.test", "x-forwarded-proto": "http" });
    expect(siteOrigin(PROD, evil)).toBeNull();
    // On Vercel the forged headers change nothing.
    const env = { ...PROD, VERCEL: "1", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "site.example.test" };
    expect(siteOrigin(env, evil)).toBe("https://site.example.test");
  });

  it("never reads X-Forwarded-Host or X-Forwarded-Proto", () => {
    const h = hdrs({ host: "dev.example.test", "x-forwarded-host": "evil.test", "x-forwarded-proto": "http" });
    expect(requestOrigin(DEV, h)).toBe("https://dev.example.test");
    expect(requestOrigin(DEV, hdrs({ "x-forwarded-host": "evil.test" }))).toBeNull();
  });

  it("accepts this machine's host in production, over http", () => {
    expect(requestOrigin(PROD, hdrs({ host: "127.0.0.1:3107" }))).toBe("http://127.0.0.1:3107");
    expect(requestOrigin(PROD, hdrs({ host: "localhost:3000" }))).toBe("http://localhost:3000");
  });

  it("refuses a host header that is not a plain host", () => {
    expect(requestOrigin(DEV, hdrs({ host: "evil.test/path" }))).toBeNull();
    expect(requestOrigin(DEV, hdrs({ host: "a.test@evil.test" }))).toBeNull();
    expect(requestOrigin(DEV, hdrs({}))).toBeNull();
  });
});

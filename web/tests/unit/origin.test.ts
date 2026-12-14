import { describe, expect, it } from "vitest";

import { configuredOrigin, requestOrigin, siteOrigin } from "@/lib/origin";

function hdrs(values: Record<string, string>) {
  return { get: (name: string) => values[name.toLowerCase()] ?? null };
}

describe("site origin", () => {
  it("prefers NEXT_PUBLIC_SITE_URL, trimmed to its origin", () => {
    const env = { NEXT_PUBLIC_SITE_URL: "https://example.test/some/path" };
    expect(siteOrigin(env, hdrs({ host: "other.test" }))).toBe("https://example.test");
  });

  it("ignores a NEXT_PUBLIC_SITE_URL that is not an http(s) URL", () => {
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "javascript:alert(1)" })).toBeNull();
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "not a url" })).toBeNull();
    expect(configuredOrigin({ NEXT_PUBLIC_SITE_URL: "" })).toBeNull();
  });

  it("falls back to the request host, https unless told otherwise", () => {
    expect(siteOrigin({}, hdrs({ host: "preview.example.test" }))).toBe("https://preview.example.test");
    expect(requestOrigin(hdrs({ "x-forwarded-host": "a.test", "x-forwarded-proto": "https", host: "b" }))).toBe(
      "https://a.test",
    );
    expect(requestOrigin(hdrs({ host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000");
  });

  it("refuses a host header that is not a plain host", () => {
    expect(requestOrigin(hdrs({ host: "evil.test/path" }))).toBeNull();
    expect(requestOrigin(hdrs({ host: "a.test@evil.test" }))).toBeNull();
    expect(requestOrigin(hdrs({}))).toBeNull();
  });
});

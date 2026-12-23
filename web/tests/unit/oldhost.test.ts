import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

import { oldHostTarget } from "@/lib/oldhost";
import { ownOrigin, siteOrigin } from "@/lib/origin";
import { setupLine, setupWeb } from "@/lib/setupline";

const OLD = "wowlab-peach.vercel.app";
const ON = { REDIRECT_OLD_SITE_ADDRESS: "1", NEXT_PUBLIC_SITE_URL: "https://battlehoned.com" };
const req = (over: Partial<Parameters<typeof oldHostTarget>[1]> = {}) => ({
  method: "GET",
  host: OLD,
  pathname: "/c/abc/readiness",
  search: "?x=1",
  authorization: null,
  ...over,
});

describe("the old address sends pages to the new one (M30-15)", () => {
  it("does nothing until REDIRECT_OLD_SITE_ADDRESS=1", () => {
    expect(oldHostTarget({}, req())).toBeNull();
    expect(oldHostTarget({ REDIRECT_OLD_SITE_ADDRESS: "true" }, req())).toBeNull();
    expect(oldHostTarget({ REDIRECT_OLD_SITE_ADDRESS: "" }, req())).toBeNull();
  });

  it("does nothing while production does not name the new address: that would loop", () => {
    const on = { REDIRECT_OLD_SITE_ADDRESS: "1" };
    expect(oldHostTarget(on, req())).toBeNull();
    expect(oldHostTarget({ ...on, NEXT_PUBLIC_SITE_URL: "" }, req())).toBeNull();
    expect(oldHostTarget({ ...on, NEXT_PUBLIC_SITE_URL: `https://${OLD}` }, req())).toBeNull();
    expect(oldHostTarget({ ...on, NEXT_PUBLIC_SITE_URL: "https://battlehoned.com.evil.example" }, req())).toBeNull();
    expect(oldHostTarget({ ...on, NEXT_PUBLIC_SITE_URL: "https://battlehoned.com/x" }, req())).not.toBeNull();
  });

  it("keeps the path and the query of a page", () => {
    expect(oldHostTarget(ON, req())).toBe("https://battlehoned.com/c/abc/readiness?x=1");
    expect(oldHostTarget(ON, req({ pathname: "/", search: "" }))).toBe("https://battlehoned.com/");
    expect(oldHostTarget(ON, req({ method: "HEAD" }))).not.toBeNull();
    expect(oldHostTarget(ON, req({ host: OLD.toUpperCase() }))).not.toBeNull();
  });

  it("never moves the new host, a preview or this machine", () => {
    for (const host of ["battlehoned.com", "x-git-branch.vercel.app", "127.0.0.1:3107", null]) {
      expect(oldHostTarget(ON, req({ host }))).toBeNull();
    }
  });

  it("never moves the API, the route handlers, the files, a POST or a call with Authorization", () => {
    for (const pathname of [
      "/api/auth/bnet/callback",
      "/api/auth/bnet/start",
      "/api/account/login-code",
      "/api/cron/purge-claims",
      "/api/requests",
      "/api",
      "/sync/revoke",
      "/live/feed",
      "/_next/static/chunks/a.js",
    ]) {
      expect(oldHostTarget(ON, req({ pathname })), pathname).toBeNull();
    }
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) expect(oldHostTarget(ON, req({ method }))).toBeNull();
    expect(oldHostTarget(ON, req({ authorization: "Bearer x" }))).toBeNull();
  });

  it("leaves every route handler of the app on the host it was called on", () => {
    const root = join(__dirname, "..", "..", "src", "app");
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? walk(p) : n === "route.ts" ? [p] : [];
      });
    const routes = walk(root).map((f) => "/" + relative(root, join(f, "..")).split("\\").join("/"));
    expect(routes.length).toBeGreaterThan(10);
    for (const r of routes) {
      expect(oldHostTarget(ON, req({ pathname: r.replace(/\[[^\]]+\]/g, "x") })), r).toBeNull();
    }
  });
});

describe("sign-in and POST checks hold on either address (M30-15)", () => {
  const env = { NEXT_PUBLIC_SITE_URL: "https://battlehoned.com" };
  const h = (host: string) => ({ get: (n: string) => (n === "host" ? host : null) });

  it("answers with the request's own address when it is one of the site's two", () => {
    expect(ownOrigin(env, h(OLD))).toBe(`https://${OLD}`);
    expect(ownOrigin(env, h("battlehoned.com"))).toBe("https://battlehoned.com");
    expect(ownOrigin({ NEXT_PUBLIC_SITE_URL: `https://${OLD}` }, h("battlehoned.com"))).toBe("https://battlehoned.com");
  });

  it("never takes another host from the header", () => {
    expect(ownOrigin(env, h("evil.example"))).toBe("https://battlehoned.com");
    expect(ownOrigin({}, h("evil.example"))).toBeNull();
    expect(siteOrigin(env, h(OLD))).toBe("https://battlehoned.com");
  });
});

describe("a setup line made on the old page carries the new address", () => {
  const configured = "https://battlehoned.com/";
  it("takes the configured address on an old page, the page's own elsewhere", () => {
    expect(setupWeb(`https://${OLD}`, configured)).toBe("https://battlehoned.com");
    expect(setupWeb(`https://${OLD}`, undefined)).toBe(`https://${OLD}`);
    expect(setupWeb(`https://${OLD}`, `https://${OLD}`)).toBe(`https://${OLD}`);
    expect(setupWeb("https://battlehoned.com", configured)).toBe("https://battlehoned.com");
    expect(setupWeb("http://127.0.0.1:3107", configured)).toBe("http://127.0.0.1:3107");
  });

  it("still makes a line the CLI takes", () => {
    const line = setupLine({ url: "https://abc.supabase.co", key: "sb_publishable_x" }, `wli_${"a".repeat(64)}`, setupWeb(`https://${OLD}`, configured));
    expect(line).toMatch(/^wls1\./);
  });
});

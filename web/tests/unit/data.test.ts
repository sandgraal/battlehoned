import { describe, expect, it } from "vitest";

import { dataSource, isRecapId, supabaseConfig, supabaseSource } from "@/lib/data";

describe("data source selection", () => {
  it("is demo when neither Supabase variable is set", () => {
    expect(dataSource({}).mode).toBe("demo");
    expect(supabaseConfig({})).toBeNull();
  });

  it("is demo when only one is set, or one is blank", () => {
    expect(supabaseConfig({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toBeNull();
    expect(supabaseConfig({ NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" })).toBeNull();
    expect(
      supabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "  ",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
      }),
    ).toBeNull();
  });

  it("refuses a plain-http URL other than localhost", () => {
    expect(
      supabaseConfig({
        NEXT_PUBLIC_SUPABASE_URL: "http://example.com",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "k",
      }),
    ).toBeNull();
  });

  it("is supabase when both are set; no request is made to build it", () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_constructed",
    };
    expect(dataSource(env).mode).toBe("supabase");
  });

  it("reads nothing private without a session", async () => {
    const env = {
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_constructed",
    };
    const config = supabaseConfig(env);
    if (!config) throw new Error("expected a config");
    const nobody = { accessToken: () => Promise.resolve(undefined) };
    expect(await supabaseSource(config, undefined, nobody).getHistory()).toEqual({ kind: "signed-out" });
  });

  it("accepts slugs and UUIDs as recap ids, nothing else", () => {
    expect(isRecapId("demo-wsg-0001")).toBe(true);
    expect(isRecapId("0b6f1c9e-2f43-4d8e-9a51-6b0f3c2d1e7a")).toBe(true);
    expect(isRecapId("a/b")).toBe(false);
    expect(isRecapId("x".repeat(65))).toBe(false);
    expect(isRecapId("id with space")).toBe(false);
  });
});

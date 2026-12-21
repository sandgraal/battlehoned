import { describe, expect, it } from "vitest";

import type { AiRuntimeConfig, AiSecrets } from "./env";
import {
  InMemoryRateLimiter,
  UpstashRateLimiter,
  createRateLimiter,
  userRateLimitKey,
  type FetchLike,
} from "./rate-limit";

describe("userRateLimitKey", () => {
  it("namespaces a user id", () => {
    expect(userRateLimitKey("abc123")).toBe("user_abc123");
  });
});

describe("InMemoryRateLimiter", () => {
  it("allows up to max within a window, then blocks, and reports remaining", async () => {
    const limiter = new InMemoryRateLimiter(2, 1000, () => 0);

    const first = await limiter.limit("k");
    expect(first).toMatchObject({ success: true, limit: 2, remaining: 1 });
    expect(await limiter.limit("k")).toMatchObject({ success: true, remaining: 0 });

    const blocked = await limiter.limit("k");
    expect(blocked.success).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.reset).toBe(1000);
  });

  it("resets in the next window", async () => {
    let now = 0;
    const limiter = new InMemoryRateLimiter(1, 1000, () => now);
    expect((await limiter.limit("k")).success).toBe(true);
    expect((await limiter.limit("k")).success).toBe(false);
    now = 1000;
    expect((await limiter.limit("k")).success).toBe(true);
  });

  it("counts each key independently", async () => {
    const limiter = new InMemoryRateLimiter(1, 1000, () => 0);
    expect((await limiter.limit("a")).success).toBe(true);
    expect((await limiter.limit("b")).success).toBe(true);
    expect((await limiter.limit("a")).success).toBe(false);
  });
});

/** A replayed Upstash pipeline response for `[INCR, PEXPIRE]` at a given count. */
function upstashFetch(counts: number[]): FetchLike {
  let call = 0;
  return async (_input, _init) => ({
    ok: true,
    status: 200,
    json: async () => [{ result: counts[call++] }, { result: 1 }],
  });
}

describe("UpstashRateLimiter", () => {
  it("allows while the INCR count is within max and blocks past it", async () => {
    const limiter = new UpstashRateLimiter({
      url: "https://example.upstash.io/",
      token: "token",
      max: 2,
      windowMs: 1000,
      fetch: upstashFetch([1, 2, 3]),
      now: () => 0,
    });
    expect((await limiter.limit("k")).success).toBe(true);
    expect((await limiter.limit("k")).success).toBe(true);
    const blocked = await limiter.limit("k");
    expect(blocked.success).toBe(false);
    expect(blocked.reset).toBe(1000);
  });

  it("sends the token as a bearer credential to the pipeline endpoint", async () => {
    let seenUrl = "";
    let seenAuth = "";
    const fetchImpl: FetchLike = async (input, init) => {
      seenUrl = input;
      seenAuth = init.headers["authorization"] ?? "";
      return { ok: true, status: 200, json: async () => [{ result: 1 }, { result: 1 }] };
    };
    const limiter = new UpstashRateLimiter({
      url: "https://example.upstash.io/",
      token: "sekret-token",
      max: 5,
      windowMs: 1000,
      fetch: fetchImpl,
      now: () => 0,
    });
    await limiter.limit("k");
    expect(seenUrl).toBe("https://example.upstash.io/pipeline");
    expect(seenAuth).toBe("Bearer sekret-token");
  });

  it("throws on a non-ok response", async () => {
    const limiter = new UpstashRateLimiter({
      url: "https://example.upstash.io",
      token: "token",
      max: 5,
      windowMs: 1000,
      fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    });
    await expect(limiter.limit("k")).rejects.toThrow(/status 500/);
  });

  it("throws on a malformed pipeline payload", async () => {
    const limiter = new UpstashRateLimiter({
      url: "https://example.upstash.io",
      token: "token",
      max: 5,
      windowMs: 1000,
      fetch: async () => ({ ok: true, status: 200, json: async () => [{ error: "WRONGTYPE" }] }),
    });
    await expect(limiter.limit("k")).rejects.toThrow(/valid INCR/);
  });
});

const baseConfig: AiRuntimeConfig = {
  model: "claude-opus-5",
  anthropicConfigured: false,
  rateLimitBackend: "memory",
  maxRequestBytes: 1024,
  maxOutputTokens: 100,
  rateLimit: { max: 3, windowMs: 1000 },
};

describe("createRateLimiter", () => {
  it("returns the in-memory limiter when the backend is memory", () => {
    const limiter = createRateLimiter(baseConfig, {} satisfies AiSecrets);
    expect(limiter).toBeInstanceOf(InMemoryRateLimiter);
  });

  it("returns the upstash limiter when configured, using the injected fetch", () => {
    const limiter = createRateLimiter(
      { ...baseConfig, rateLimitBackend: "upstash" },
      { upstashRedisRestUrl: "https://example.upstash.io", upstashRedisRestToken: "token" },
      upstashFetch([1]),
    );
    expect(limiter).toBeInstanceOf(UpstashRateLimiter);
  });

  it("falls back to memory when the backend says upstash but a secret is missing", () => {
    const limiter = createRateLimiter(
      { ...baseConfig, rateLimitBackend: "upstash" },
      { upstashRedisRestUrl: "https://example.upstash.io" },
    );
    expect(limiter).toBeInstanceOf(InMemoryRateLimiter);
  });
});

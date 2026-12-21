import { describe, expect, it } from "vitest";

import { AiEnvError, loadAiEnv } from "./env";
import { DEFAULT_AI_MODEL, MAX_OUTPUT_TOKENS, MAX_REQUEST_BYTES } from "./model";

const KEY = "sk-ant-abcdefghijklmnop";

describe("loadAiEnv", () => {
  it("treats an empty environment as unconfigured, not an error", () => {
    const { config, secrets } = loadAiEnv({});
    expect(config.anthropicConfigured).toBe(false);
    expect(config.model).toBe(DEFAULT_AI_MODEL);
    expect(config.rateLimitBackend).toBe("memory");
    expect(config.maxRequestBytes).toBe(MAX_REQUEST_BYTES);
    expect(config.maxOutputTokens).toBe(MAX_OUTPUT_TOKENS);
    expect(secrets.anthropicApiKey).toBeUndefined();
  });

  it("reports configured when a valid key is present, keeping it out of config", () => {
    const { config, secrets } = loadAiEnv({ ANTHROPIC_API_KEY: KEY });
    expect(config.anthropicConfigured).toBe(true);
    expect(secrets.anthropicApiKey).toBe(KEY);
    // The key is never mirrored into the non-secret config.
    expect(JSON.stringify(config)).not.toContain(KEY);
  });

  it("treats a blank key as absent", () => {
    const { config } = loadAiEnv({ ANTHROPIC_API_KEY: "   " });
    expect(config.anthropicConfigured).toBe(false);
  });

  it("rejects a too-short key without echoing its value", () => {
    let thrown: unknown;
    try {
      loadAiEnv({ ANTHROPIC_API_KEY: "short" });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AiEnvError);
    expect((thrown as Error).message).toContain("ANTHROPIC_API_KEY");
    expect((thrown as Error).message).not.toContain("short");
  });

  it("accepts a valid model override and rejects a malformed one", () => {
    expect(loadAiEnv({ ANTHROPIC_MODEL: "claude-sonnet-5" }).config.model).toBe("claude-sonnet-5");
    expect(() => loadAiEnv({ ANTHROPIC_MODEL: "gpt-4" })).toThrow(AiEnvError);
  });

  it("selects the upstash backend only when both variables are set", () => {
    const { config, secrets } = loadAiEnv({
      UPSTASH_REDIS_REST_URL: "https://example.upstash.io",
      UPSTASH_REDIS_REST_TOKEN: "token-value",
    });
    expect(config.rateLimitBackend).toBe("upstash");
    expect(secrets.upstashRedisRestUrl).toBe("https://example.upstash.io");
    expect(secrets.upstashRedisRestToken).toBe("token-value");
  });

  it("rejects a half-configured upstash pair", () => {
    expect(() => loadAiEnv({ UPSTASH_REDIS_REST_URL: "https://example.upstash.io" })).toThrow(
      AiEnvError,
    );
    expect(() => loadAiEnv({ UPSTASH_REDIS_REST_TOKEN: "token-value" })).toThrow(AiEnvError);
  });

  it("rejects a non-https upstash url", () => {
    expect(() =>
      loadAiEnv({
        UPSTASH_REDIS_REST_URL: "http://example.upstash.io",
        UPSTASH_REDIS_REST_TOKEN: "token-value",
      }),
    ).toThrow(AiEnvError);
  });

  it("applies validated numeric rate-limit overrides", () => {
    const { config } = loadAiEnv({ RATE_LIMIT_MAX: "5", RATE_LIMIT_WINDOW_MS: "1000" });
    expect(config.rateLimit).toEqual({ max: 5, windowMs: 1000 });
  });

  it("rejects a non-positive-integer override", () => {
    expect(() => loadAiEnv({ RATE_LIMIT_MAX: "0" })).toThrow(AiEnvError);
    expect(() => loadAiEnv({ RATE_LIMIT_MAX: "-3" })).toThrow(AiEnvError);
    expect(() => loadAiEnv({ RATE_LIMIT_WINDOW_MS: "1.5" })).toThrow(AiEnvError);
  });

  it("refuses to run in a browser bundle", () => {
    const globalWithWindow = globalThis as { window?: unknown };
    globalWithWindow.window = {};
    try {
      expect(() => loadAiEnv({})).toThrow(/server-only/);
    } finally {
      delete globalWithWindow.window;
    }
  });
});

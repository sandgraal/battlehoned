import { afterEach, describe, expect, it } from "vitest";

import { GET } from "./route";

const MANAGED = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_MODEL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "RATE_LIMIT_MAX",
  "RATE_LIMIT_WINDOW_MS",
] as const;

function clearEnv(): void {
  for (const key of MANAGED) delete process.env[key];
}

afterEach(clearEnv);

describe("GET /api/ai/health", () => {
  it("reports an unconfigured subsystem without leaking any secret", async () => {
    clearEnv();
    const response = GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      status: "ok",
      ai: { configured: false, model: "claude-opus-5" },
      rateLimit: { backend: "memory", max: expect.any(Number), windowMs: expect.any(Number) },
      limits: { maxRequestBytes: expect.any(Number), maxOutputTokens: expect.any(Number) },
    });
  });

  it("reports configured=true but never returns the key", async () => {
    clearEnv();
    process.env["ANTHROPIC_API_KEY"] = "sk-ant-abcdefghijklmnop";
    process.env["ANTHROPIC_MODEL"] = "claude-sonnet-5";
    const response = GET();
    const body = await response.json();
    expect(body.ai).toEqual({ configured: true, model: "claude-sonnet-5" });
    expect(JSON.stringify(body)).not.toContain("sk-ant-abcdefghijklmnop");
  });

  it("returns 503 with a variable-named, value-free detail on invalid env", async () => {
    clearEnv();
    process.env["ANTHROPIC_MODEL"] = "gpt-4";
    const response = GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.status).toBe("error");
    expect(body.detail).toContain("ANTHROPIC_MODEL");
    expect(body.detail).not.toContain("gpt-4");
  });
});

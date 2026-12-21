import { describe, expect, it } from "vitest";

import {
  AI_MODEL_SHAPE,
  DEFAULT_AI_MODEL,
  MAX_OUTPUT_TOKENS,
  MAX_REQUEST_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  isModelId,
} from "./model";

describe("model constant", () => {
  it("pins a well-formed claude model id as the default", () => {
    expect(isModelId(DEFAULT_AI_MODEL)).toBe(true);
    expect(DEFAULT_AI_MODEL.startsWith("claude-")).toBe(true);
  });
});

describe("isModelId", () => {
  for (const value of ["claude-opus-5", "claude-sonnet-5", "claude-fable-5-1", "claude-3.5"]) {
    it(`accepts ${value}`, () => {
      expect(isModelId(value)).toBe(true);
    });
  }

  for (const value of [
    "",
    "gpt-4",
    "Claude-Opus-5",
    "claude-",
    "claude-opus 5",
    "claude-opus_5",
    "sk-ant-secret-value",
    "claude-opus-5\n",
  ]) {
    it(`rejects ${JSON.stringify(value)}`, () => {
      expect(isModelId(value)).toBe(false);
    });
  }

  it("is a stateless pattern", () => {
    expect(AI_MODEL_SHAPE.flags).toBe("");
  });
});

describe("request and rate-limit caps", () => {
  it("are positive, sane bounds", () => {
    expect(MAX_REQUEST_BYTES).toBeGreaterThan(0);
    expect(MAX_OUTPUT_TOKENS).toBeGreaterThan(0);
    expect(RATE_LIMIT_MAX).toBeGreaterThan(0);
    expect(RATE_LIMIT_WINDOW_MS).toBeGreaterThan(0);
  });
});

import { describe, expect, it } from "vitest";

import {
  createAiLogger,
  fingerprintIp,
  formatAiLog,
  hashBody,
  redactSecrets,
  sha256Hex,
} from "./logging";

describe("sha256Hex", () => {
  it("is deterministic and 64 hex chars", () => {
    const a = sha256Hex("hello");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex("hello")).toBe(a);
    expect(sha256Hex("world")).not.toBe(a);
  });
});

describe("hashBody", () => {
  it("returns the hash and the utf-8 byte length, never the body", () => {
    const body = '{"secret":"do not log me"}';
    const { bodyHash, bodyBytes } = hashBody(body);
    expect(bodyHash).toBe(sha256Hex(body));
    expect(bodyBytes).toBe(Buffer.byteLength(body, "utf8"));
    expect(bodyHash).not.toContain("secret");
  });

  it("counts multibyte characters by byte, not code point", () => {
    expect(hashBody("é").bodyBytes).toBe(2);
  });
});

describe("fingerprintIp", () => {
  it("is stable, salted and non-reversible", () => {
    const salted = fingerprintIp("203.0.113.7", "salt-a");
    expect(salted).toMatch(/^ip_[0-9a-f]{64}$/);
    expect(salted).toBe(fingerprintIp("203.0.113.7", "salt-a"));
    // A different salt yields a different fingerprint (so it cannot be a plain hash).
    expect(fingerprintIp("203.0.113.7", "salt-b")).not.toBe(salted);
    // The raw address never appears.
    expect(salted).not.toContain("203.0.113.7");
  });
});

describe("redactSecrets", () => {
  it("replaces each secret and ignores short/blank ones", () => {
    const text = "key=sk-ant-abcdefgh token=blank";
    expect(redactSecrets(text, ["sk-ant-abcdefgh", undefined, ""])).toBe(
      "key=[redacted] token=blank",
    );
  });

  it("does not turn a blank secret into a wildcard", () => {
    expect(redactSecrets("anything", [""])).toBe("anything");
  });
});

describe("formatAiLog", () => {
  it("drops undefined fields and tags the level", () => {
    const line = formatAiLog({ event: "ai.request", route: "/api/ai/health", status: 200 });
    expect(JSON.parse(line)).toEqual({
      level: "info",
      event: "ai.request",
      route: "/api/ai/health",
      status: 200,
    });
  });
});

describe("createAiLogger", () => {
  it("writes one scrubbed line per record and never emits a secret", () => {
    const lines: string[] = [];
    const logger = createAiLogger({
      sink: (line) => lines.push(line),
      secrets: ["sk-ant-topsecret"],
    });
    logger.log({
      event: "ai.request",
      route: "/api/ai/health",
      // A secret should never be placed here; if a bug ever did, it is scrubbed.
      outcome: "leaked sk-ant-topsecret",
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("[redacted]");
    expect(lines[0]).not.toContain("sk-ant-topsecret");
  });
});

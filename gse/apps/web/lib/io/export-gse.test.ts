import { decode, type GseObject } from "@gse/core";
import { describe, expect, it } from "vitest";

import { buildExport } from "./export-gse";
import { sequenceBody } from "./gse-strings";

describe("buildExport", () => {
  it("produces a !GSE3! string that decodes and round-trips faithfully", () => {
    const out = buildExport(sequenceBody());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // Only `!GSE3!` out — never `!GSE3!+`, never a legacy string.
    expect(out.encoded.startsWith("!GSE3!")).toBe(true);
    expect(out.encoded.startsWith("!GSE3!+")).toBe(false);
    // Decodes back to the same kind and body (unknown fields preserved).
    const redecoded = decode(out.encoded);
    expect(redecoded.kind).toBe("sequence");
    // Re-encoding the decoded body yields the identical string: byte-round-trip.
    const again = buildExport(redecoded.value);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.encoded).toBe(out.encoded);
  });

  it("preserves an unknown MetaData field through export and re-decode", () => {
    const body = structuredClone(sequenceBody()) as Record<string, unknown>;
    const meta = (body["MetaData"] as Record<string, unknown>) ?? {};
    body["MetaData"] = { ...meta, TotallyUnknownKey: "keep-me" };
    const out = buildExport(body as GseObject);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const redecoded = decode(out.encoded).value as Record<string, unknown>;
    expect((redecoded["MetaData"] as Record<string, unknown>)["TotallyUnknownKey"]).toBe("keep-me");
  });

  it("never emits a Checksum even when the body carries one", () => {
    const body = structuredClone(sequenceBody()) as Record<string, unknown>;
    const meta = (body["MetaData"] as Record<string, unknown>) ?? {};
    body["MetaData"] = { ...meta, Checksum: "deadbeef" };
    const out = buildExport(body as GseObject);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const redecoded = decode(out.encoded).value as Record<string, unknown>;
    expect((redecoded["MetaData"] as Record<string, unknown>)["Checksum"]).toBeUndefined();
  });

  it("surfaces the string length against Discord's limits", () => {
    const out = buildExport(sequenceBody());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.discord.length).toBe(out.encoded.length);
    expect(out.discord.limit).toBe(2000);
    expect(out.discord.nitroLimit).toBe(4000);
    expect(out.discord.overLimit).toBe(out.encoded.length > 2000);
  });

  it("includes a human-readable wrapper and an activation guide", () => {
    const out = buildExport(sequenceBody());
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.wrapper.length).toBeGreaterThan(0);
    // Honesty: the wrapper never claims combat-state reactivity.
    expect(out.wrapper.join(" ")).toMatch(/cannot read/i);
    expect(out.activationSteps.length).toBeGreaterThan(0);
    expect(out.activationSteps.join(" ")).toMatch(/gse/i);
  });

  it("is not blocked when the model validates clean", () => {
    const out = buildExport(sequenceBody());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.report.errors.length).toBe(0);
      expect(out.blocked).toBe(false);
    }
  });

  it("is blocked when the model has a validation error", () => {
    // A Version whose only step overflows the 255-character block limit is an
    // `E_BLOCK_255` error, so the export must be blocked (copy disabled).
    const long = "/cast " + "A".repeat(300);
    const body = {
      MetaData: { Name: "Broken" },
      Versions: {
        1: { Actions: [{ Type: "Action", type: "macro", macro: long }] },
      },
    } as unknown as GseObject;
    const out = buildExport(body);
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.report.errors.length).toBeGreaterThan(0);
      expect(out.blocked).toBe(true);
    }
  });
});

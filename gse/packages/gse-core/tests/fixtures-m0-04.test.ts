import { describe, expect, it } from "vitest";

import { decode, encode } from "../src/index";
import { readFixture } from "./helpers/gse3-inputs";

/**
 * M0-04 — real-derived capture fixtures.
 *
 * These fixtures carry block sub-trees, macros and **real game Checksums** taken
 * byte-for-byte from the owner's GSE 3.3.33 exports (2026-09-16), re-wrapped
 * standalone off-client. They prove the hard invariant on a real Checksum-
 * bearing input: `decode()` PRESERVES `MetaData.Checksum` as an unknown field,
 * and `encode()` OMITS it (ADR-0004, `docs/GSE_FORMAT.md` §1.7). Fixtures are
 * decoder INPUTS; we never emit a Checksum.
 */

/** Every string value at `MetaData.Checksum`, at any depth. */
function checksumsAt(node: unknown): string[] {
  const out: string[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const meta = record["MetaData"];
      if (meta && typeof meta === "object") {
        const sum = (meta as Record<string, unknown>)["Checksum"];
        if (typeof sum === "string") out.push(sum);
      }
      Object.values(record).forEach(visit);
    }
  };
  visit(node);
  return out;
}

/** Any key literally named `Checksum`, at any depth. */
function hasChecksumKey(node: unknown): boolean {
  if (Array.isArray(node)) return node.some(hasChecksumKey);
  if (node && typeof node === "object") {
    const record = node as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(record, "Checksum")) return true;
    return Object.values(record).some(hasChecksumKey);
  }
  return false;
}

// Only the PII-free `allblocks` fixture keeps a real game Checksum. The
// `companion` fixture had its `MetaData.Author` scrubbed (real character@realm),
// which invalidates the game signature, so its stale Checksum was dropped.
const CHECKSUM_BEARERS: ReadonlyArray<[string, string]> = [
  ["sequence_1467_3333_12.1.0_allblocks_synthetic.gse3", "v1:197a1f40"],
];

describe("M0-04 real-derived captures — Checksum preserved on decode, omitted on encode", () => {
  it.each(CHECKSUM_BEARERS)("%s decode preserves the real game Checksum", (file, expected) => {
    const decoded = decode(readFixture(file));
    expect(checksumsAt(decoded.value)).toContain(expected);
  });

  it.each(CHECKSUM_BEARERS)("%s re-encode omits every Checksum", (file) => {
    const decoded = decode(readFixture(file));
    const reencoded = encode(decoded.kind, decoded.value);
    // The encoder never emits a Checksum (ADR-0004): the re-decoded model
    // carries no `Checksum` key anywhere, and no `MetaData.Checksum` value.
    const again = decode(reencoded);
    expect(hasChecksumKey(again.value)).toBe(false);
    expect(checksumsAt(again.value)).toHaveLength(0);
  });
});

describe("M0-04 real-derived captures — inert KeyPress/KeyRelease survive lossless", () => {
  it("FixtureAllBlocks preserves the inert KeyPress line and empty KeyRelease", () => {
    const decoded = decode(readFixture("sequence_1467_3333_12.1.0_allblocks_synthetic.gse3"));
    const version = (decoded.value as { Versions: Record<string, unknown> }).Versions["1"] as {
      KeyPress?: unknown;
      KeyRelease?: unknown;
    };
    // Modelled for round-trip, never compiled (GSE2 carry-over, `AGENTS.md`).
    expect(version.KeyPress).toEqual(["/target [@player]"]);
    expect(version.KeyRelease).toEqual([]);
  });
});

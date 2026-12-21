import { encode, type Sequence } from "@gse/core";
import { describe, expect, it } from "vitest";

import { decodeImportedMacro, isNoExportSequence } from "./import-macro";
import { RouteError } from "./pipeline";
import { realRetBundle } from "./test-support";

/**
 * The decode front door (M5-06). The pasted export is untrusted: a protected
 * envelope is refused, a malformed string is rejected as data, and only a
 * single sequence is critique-ready. No object is ever built from the
 * attacker's bytes — `@gse/core`'s codec raises a typed error the module maps
 * to a value-free `RouteError`.
 */

const bundle = realRetBundle();
const VALID_IMPORT = encode("sequence", bundle.sequence);

function outcomeOf(fn: () => unknown): { status: number; outcome: string } {
  try {
    fn();
  } catch (error) {
    if (error instanceof RouteError) return { status: error.httpStatus, outcome: error.outcome };
    throw error;
  }
  throw new Error("expected a RouteError");
}

describe("decodeImportedMacro", () => {
  it("decodes a valid !GSE3! sequence, preserving the model and its decode findings", () => {
    const { sequence, findings } = decodeImportedMacro(VALID_IMPORT);
    expect(sequence.Versions).toEqual(bundle.sequence.Versions);
    expect(sequence.MetaData.SpecID).toBe(70);
    expect(Array.isArray(findings)).toBe(true);
  });

  it("refuses a !GSE3!+ (packed / DRM) envelope as protected content (422), never decoding it", () => {
    expect(outcomeOf(() => decodeImportedMacro("!GSE3!+AAAApacked"))).toEqual({
      status: 422,
      outcome: "protected_content",
    });
  });

  it("rejects a malformed string as data (400)", () => {
    for (const bad of ["not a gse export", "!GSE3!not-base64!!!", "", "  "]) {
      const { status, outcome } = outcomeOf(() => decodeImportedMacro(bad));
      expect(status).toBe(400);
      expect(["malformed_import"]).toContain(outcome);
    }
  });

  it("refuses an unknown !GSE prefix by name (400)", () => {
    expect(outcomeOf(() => decodeImportedMacro("!GSE9!AAAA"))).toEqual({
      status: 400,
      outcome: "unknown_prefix",
    });
  });

  it("refuses a non-sequence object (a variable or macro) honestly (422)", () => {
    const macroExport = encode("macro", { Actions: ["/cast 1"] } as never);
    expect(outcomeOf(() => decodeImportedMacro(macroExport))).toEqual({
      status: 422,
      outcome: "not_a_sequence",
    });
  });
});

describe("isNoExportSequence", () => {
  function withMeta(noExport: unknown): Sequence {
    const sequence = structuredClone(bundle.sequence);
    (sequence.MetaData as Record<string, unknown>)["noExport"] = noExport;
    return sequence;
  }

  it("is false for a normal sequence with no noExport marker", () => {
    expect(isNoExportSequence(bundle.sequence)).toBe(false);
  });

  it("mirrors Lua truthiness: true, 1, 0 and '' are protected; false, null, undefined are not", () => {
    for (const truthy of [true, 1, 0, "", "yes", {}]) {
      expect(isNoExportSequence(withMeta(truthy))).toBe(true);
    }
    for (const falsy of [false, null, undefined]) {
      expect(isNoExportSequence(withMeta(falsy))).toBe(false);
    }
  });
});

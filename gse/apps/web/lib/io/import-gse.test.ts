import { decode } from "@gse/core";
import { describe, expect, it } from "vitest";

import { analyzeImport, nameForImport } from "./import-gse";
import {
  collectionString,
  LEGACY_GSE3_STRING,
  macroString,
  sequenceString,
  variableString,
} from "./gse-strings";

describe("analyzeImport", () => {
  it("imports a !GSE3! sequence to a sequence creation", () => {
    const outcome = analyzeImport(sequenceString());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.kind).toBe("sequence");
      expect(outcome.name).toBeTruthy();
    }
  });

  it("imports a !GSE3! collection to a collection creation", () => {
    const outcome = analyzeImport(collectionString());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.kind).toBe("collection");
  });

  it("imports a !GSE3! variable to a variable creation", () => {
    const outcome = analyzeImport(variableString());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.kind).toBe("variable");
      expect(outcome.name).toBe("InRange");
    }
  });

  it("imports a !GSE3! macro to a macro creation", () => {
    const outcome = analyzeImport(macroString());
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.kind).toBe("macro");
      expect(outcome.name).toBe("Startattack");
    }
  });

  it("imports a legacy pre-3.2.28 string to a sequence creation", () => {
    const outcome = analyzeImport(LEGACY_GSE3_STRING);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.kind).toBe("sequence");
      expect(outcome.name).toBe("SAM_FIXTURE");
    }
  });

  it("preserves unknown fields the decoder kept, unchanged", () => {
    // Decode the same string directly; the imported body must equal it exactly,
    // so nothing the import path touches drops or reshapes an unmodelled key.
    const str = sequenceString();
    const outcome = analyzeImport(str);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) expect(outcome.body).toEqual(decode(str).value);
  });

  it("tolerates surrounding whitespace a paste carries", () => {
    const outcome = analyzeImport(`\n  ${sequenceString()}  \n`);
    expect(outcome.ok).toBe(true);
  });

  describe("untrusted input — a string we cannot read is surfaced, not dropped", () => {
    it("reports an empty paste without escalating", () => {
      const outcome = analyzeImport("   ");
      expect(outcome).toMatchObject({ ok: false, category: "empty", needsAttention: false });
    });

    it("names an unrecognised !GSE…! prefix and asks to report it", () => {
      const outcome = analyzeImport("!GSE9!abcdef");
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.category).toBe("unknown-prefix");
        expect(outcome.needsAttention).toBe(true);
        expect(outcome.message).toContain("!GSE9!");
      }
    });

    it("refuses a protected !GSE3!+ export", () => {
      const outcome = analyzeImport("!GSE3!+abcdef");
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) expect(outcome.category).toBe("protected");
    });

    it("surfaces a malformed !GSE3! body and asks to report it", () => {
      const outcome = analyzeImport("!GSE3!not-valid-base64-@@@");
      expect(outcome.ok).toBe(false);
      if (!outcome.ok) {
        expect(outcome.category).toBe("malformed");
        expect(outcome.needsAttention).toBe(true);
      }
    });
  });
});

describe("nameForImport", () => {
  it("falls back to the kind label when the model carries no name", () => {
    expect(nameForImport("variable", {} as never)).toBe("Imported variable");
    expect(nameForImport("collection", {} as never)).toBe("Imported collection");
  });
});

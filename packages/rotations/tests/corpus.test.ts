/**
 * Corpus ingestion (M3-06): every attributed real-world GSE macro parses from
 * its committed Lua fixture, maps into the `@gse/core` model, decodes,
 * validates and round-trips through the same gate as the editor and wizard.
 * Tests replay committed fixtures only — no network, no live GSE.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { decode, encode, ProtectedContentError, type Sequence, validate } from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  type CorpusManifest,
  luaSequenceToModel,
  parseSequencesManifest,
  usesOnlyKnownBlocks,
} from "../src/corpus/index";

const CORPUS_DIR = join(import.meta.dirname, "..", "corpus");

const manifest: CorpusManifest = JSON.parse(
  readFileSync(join(CORPUS_DIR, "provenance.json"), "utf8"),
) as CorpusManifest;

function loadEntry(file: string): { name: string; sequence: Sequence } {
  const lua = readFileSync(join(CORPUS_DIR, file), "utf8");
  const parsed = parseSequencesManifest(lua);
  expect(parsed).toHaveLength(1); // one attributed sequence per fixture, no bulk-mirror
  const [first] = parsed;
  if (first === undefined) throw new Error(`no sequence parsed from ${file}`);
  return luaSequenceToModel(first.name, first.table);
}

describe("M3-06 corpus provenance", () => {
  it("has an attributed row for every entry", () => {
    expect(manifest.entries.length).toBeGreaterThanOrEqual(5);
    for (const row of manifest.entries) {
      expect(row.author).toBeTruthy();
      expect(row.sourceUrl).toMatch(/^https:\/\/github\.com\//);
      expect(row.pullDate).toBe("2026-09-16");
      expect(row.specId).toBeGreaterThan(0);
      expect(row.gameVersion).toBeTruthy();
    }
  });

  it("covers the templated specs 267 (Destruction) and 577 (Havoc)", () => {
    const templated = manifest.entries.filter((r) => r.templated).map((r) => r.specId);
    expect(templated).toContain(267);
    expect(templated).toContain(577);
  });

  it("refuses no DRM content: every source is a plain Lua table, never !GSE3!+", () => {
    for (const row of manifest.entries) {
      const lua = readFileSync(join(CORPUS_DIR, row.file), "utf8");
      expect(lua).not.toContain("!GSE3!+");
    }
  });
});

describe("M3-06 corpus ingestion", () => {
  for (const row of manifest.entries) {
    describe(`${row.spec} — ${row.sequenceName}`, () => {
      const { name, sequence } = loadEntry(row.file);

      it("parses to the sequence named in provenance", () => {
        expect(name).toBe(row.sequenceName);
        expect(sequence.MetaData.SpecID).toBe(row.specId);
        expect(sequence.MetaData.Author).toBe(row.author);
      });

      it("uses only known block types", () => {
        expect(usesOnlyKnownBlocks(sequence)).toBe(true);
      });

      it("encodes to a plain !GSE3! string (never !GSE3!+) and never throws ProtectedContentError", () => {
        let encoded = "";
        expect(() => {
          encoded = encode("sequence", sequence);
        }).not.toThrow();
        expect(encoded.startsWith("!GSE3!")).toBe(true);
        expect(encoded.startsWith("!GSE3!+")).toBe(false);
        // A protected model would have thrown; prove the negative holds here.
        expect(() =>
          encode("sequence", { ...sequence, MetaData: { ...sequence.MetaData } }),
        ).not.toThrow(ProtectedContentError);
      });

      it("decodes and round-trips byte-stably through @gse/core", () => {
        const encoded = encode("sequence", sequence);
        const decoded = decode(encoded);
        expect(decoded.kind).toBe("sequence");
        const reencoded = encode("sequence", decoded.value);
        expect(reencoded).toBe(encoded);
      });

      it("validates: the validator runs and returns compiled step counts", () => {
        const report = validate(sequence, {
          gameVersion: CURRENT_GAME_VERSION,
          source: "import",
        });
        // A report exists with a compiled step count for every version — the
        // validator ran the full gate. We do NOT assert zero errors: a real
        // third-party macro may break a limit, and that is a finding to report,
        // not a defect in ingestion (cf. M5-06 import-and-critique).
        expect(Object.keys(report.stepCount).length).toBe(Object.keys(sequence.Versions).length);
        for (const key of Object.keys(sequence.Versions)) {
          expect(report.stepCount[key]).toBeGreaterThan(0);
        }
      });
    });
  }
});

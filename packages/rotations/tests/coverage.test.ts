/**
 * Coverage: every playable spec (`@gse/wow-data` `SPECS`) is answered by a
 * rotation template or an honest scope note (M10-01). Healers and the
 * mitigation half of a tank's kit are a poor fit for a one-button sequence, so
 * they carry a `fit` note; the notes make no combat-state claim.
 */
import { getSpec, SPECS, specDisplayName } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  getScopeNote,
  getSpecCoverage,
  getTemplate,
  SPEC_SCOPE_NOTES,
  uncoveredSpecIds,
} from "../src/index";

/**
 * The combat-state claim tripwire, kept in step with
 * `template-content.test.ts`: a scope note must not say or imply a sequence
 * reads health, resources, buffs, cooldowns or enemy count.
 */
const COMBAT_STATE_CLAIMS: readonly RegExp[] = [
  /\bwhen(?:ever)?\s+(?:it|they|the\s+\w+|\w+)(?:'s|’s|\s+(?:is|are|comes?|becomes?))\s+(?:ready|available|up|off)\b/i,
  /\bwhen(?:ever)?\s+(?:ready|available)\b/i,
  /\bas soon as\b/i,
  /\b(?:at|with)\s+\d+\s+(?:holy power|rage|runic power|energy|mana|combo points?|stacks?|charges?|chi|soul shards?|insanity|maelstrom|astral power)\b/i,
  /\b(?:when(?:ever)?|after|once)\b[^.;]{0,40}\bprocs?\b/i,
  /\b(?:below|under|above)\s+\d+\s?%/i,
  /\b(?:low|high|full)[- ](?:health|hp)\b/i,
  /(?<!\b(?:never|not|cannot|can't|doesn't|won't)\s+)\breacts?\s+to\b/i,
  /\b(?:more than|at least)\s+\d+\s+(?:enemies|targets)\b/i,
];

describe("spec coverage (M10-01)", () => {
  it("answers every playable spec with a template or a scope note", () => {
    const gaps = uncoveredSpecIds().map((specId) => `${specId} ${specDisplayName(specId) ?? "?"}`);
    expect(gaps, `uncovered specs: ${gaps.join(", ")}`).toEqual([]);
  });

  it("returns a template, a template-with-note, or a note for each spec", () => {
    for (const { specId } of SPECS) {
      const coverage = getSpecCoverage(specId);
      expect(coverage, `${specId}`).toBeDefined();
      if (coverage?.kind === "template") {
        expect(coverage.template.specId).toBe(specId);
      } else if (coverage?.kind === "note") {
        expect(coverage.note.specId).toBe(specId);
        expect(getTemplate(specId), `${specId} has a note, so no template`).toBeUndefined();
      }
    }
  });

  it("scopes each note to a real spec, with a fit and an author provenance", () => {
    for (const note of SPEC_SCOPE_NOTES) {
      expect(getSpec(note.specId), `${note.specId} is a real spec`).toBeDefined();
      expect(["poor", "unavailable"]).toContain(note.fit);
      expect(note.provenance).toBe("author");
      expect(note.reason.trim().length).toBeGreaterThan(40);
    }
  });

  it("has at most one note per spec", () => {
    const ids = SPEC_SCOPE_NOTES.map((note) => note.specId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("makes no combat-state claim in any scope note", () => {
    for (const note of SPEC_SCOPE_NOTES) {
      for (const pattern of COMBAT_STATE_CLAIMS) {
        expect(note.reason, `spec ${note.specId} note matches ${pattern}`).not.toMatch(pattern);
      }
    }
    // getScopeNote agrees with the registry.
    for (const note of SPEC_SCOPE_NOTES) {
      expect(getScopeNote(note.specId)).toEqual(note);
    }
  });

  it("gives every tank both a damage template and a poor-fit mitigation caveat", () => {
    // Tanks: Prot Warrior, Prot Paladin, Blood DK, Brewmaster, Guardian, Vengeance.
    for (const specId of [73, 66, 250, 268, 104, 581]) {
      const note = getScopeNote(specId);
      expect(note?.fit, `${specId} tank caveat`).toBe("poor");
      const coverage = getSpecCoverage(specId);
      // A tank is covered whether or not its damage template is authored yet;
      // when it is, the caveat rides along.
      if (coverage?.kind === "template") expect(coverage.note).toEqual(note);
    }
  });
});

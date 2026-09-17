/**
 * Structural benchmark (M3-06): compare each real corpus sequence to the
 * wizard's output for the same spec, and check the honesty of what the
 * benchmark says. STRUCTURAL ONLY — no DPS, throughput or in-combat claim.
 * The comparison exists to drive template/AI improvements (see
 * `corpus/BENCHMARK.md`), not to rank rotations.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { type Sequence } from "@gse/core";
import { CURRENT_GAME_VERSION, createSpellResolver } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import { generateBundle, type GenerationHabits, getTemplate } from "../src/index";
import {
  type BenchmarkDelta,
  compareToWizard,
  type CorpusManifest,
  luaSequenceToModel,
  parseSequencesManifest,
  sequenceMetrics,
} from "../src/corpus/index";

const CORPUS_DIR = join(import.meta.dirname, "..", "corpus");
const manifest: CorpusManifest = JSON.parse(
  readFileSync(join(CORPUS_DIR, "provenance.json"), "utf8"),
) as CorpusManifest;
const resolver = createSpellResolver(CURRENT_GAME_VERSION);
const HABITS: GenerationHabits = { cooldowns: true, aoe: true, pet: true, autoTarget: false };

function corpusSequence(file: string): Sequence {
  const parsed = parseSequencesManifest(readFileSync(join(CORPUS_DIR, file), "utf8"));
  const [first] = parsed;
  if (first === undefined) throw new Error(`no sequence parsed from ${file}`);
  return luaSequenceToModel(first.name, first.table).sequence;
}

function wizardSequence(specId: number): Sequence {
  const template = getTemplate(specId);
  if (template === undefined) throw new Error(`no template for ${specId}`);
  const bundle = generateBundle({ template, level: 90, habits: HABITS, resolver });
  if (bundle === null) throw new Error(`no bundle for ${specId}`);
  return bundle.sequence;
}

/** A phrase that would (falsely) imply the rotation reacts to combat state. */
const COMBAT_STATE_CLAIM =
  /\b(react|reacts|reacting|adapt|adapts|adapting|respond|responds)\b[^.]*\b(buff|debuff|cooldown|resource|health|proc|enemy|target count|combat state)\b/i;

describe("M3-06 structural benchmark", () => {
  it("577 Havoc: the corpus macro overruns the 255-step limit; the wizard is gated well under it", () => {
    const corpus = sequenceMetrics(corpusSequence("demonhunter-havoc-577.lua"));
    const wizard = sequenceMetrics(wizardSequence(577));
    expect(corpus.overStepLimit).toBe(true);
    expect(corpus.maxStepCount).toBeGreaterThan(255);
    expect(wizard.overStepLimit).toBe(false);

    const delta = compareToWizard(corpus, wizard);
    expect(delta.stepCount.corpus).toBeGreaterThan(delta.stepCount.wizard);
    expect(delta.corpusOnly.some((s) => s.includes("255 compiled-step limit"))).toBe(true);
  });

  it("267 Destruction: the corpus embeds combat-state Lua that no priority line consumes; the wizard emits none", () => {
    const corpus = sequenceMetrics(corpusSequence("warlock-destruction-267.lua"));
    const wizard = sequenceMetrics(wizardSequence(267));
    expect(
      corpus.combatStateLua.runLines + corpus.combatStateLua.auraOrResourceProbes,
    ).toBeGreaterThan(0);
    expect(wizard.combatStateLua.runLines + wizard.combatStateLua.auraOrResourceProbes).toBe(0);

    const delta = compareToWizard(corpus, wizard);
    expect(delta.corpusOnly.some((s) => s.includes("combat-state Lua"))).toBe(true);
    // The finding is framed honestly: it says GSE compiles out of combat, never
    // that the macro reacts to it.
    const luaFinding = delta.corpusOnly.find((s) => s.includes("combat-state Lua")) ?? "";
    expect(luaFinding).toMatch(/no priority line consumes|out of combat/);
  });

  it("both templated specs: the corpus casts by spell name; the wizard uses structured spell ids", () => {
    for (const specId of [267, 577]) {
      const corpus = sequenceMetrics(
        corpusSequence(
          `${specId === 577 ? "demonhunter-havoc-577" : "warlock-destruction-267"}.lua`,
        ),
      );
      const wizard = sequenceMetrics(wizardSequence(specId));
      expect(corpus.spellRefs.nameInCastText).toBeGreaterThan(0);
      expect(corpus.spellRefs.structuredIdBlocks).toBe(0);
      expect(wizard.spellRefs.structuredIdBlocks).toBeGreaterThan(0);
      expect(wizard.spellRefs.nameInCastText).toBe(0);
    }
  });

  it("no corpus entry uses [talent:x/y] (removed in patch 10.0)", () => {
    for (const row of manifest.entries) {
      const m = sequenceMetrics(corpusSequence(row.file));
      expect(m.conditionals.talent).toBe(0);
    }
  });

  it("every benchmark finding is structural and never claims combat-state reactivity", () => {
    const deltas: BenchmarkDelta[] = [];
    for (const specId of [267, 577]) {
      const file = specId === 577 ? "demonhunter-havoc-577.lua" : "warlock-destruction-267.lua";
      deltas.push(
        compareToWizard(
          sequenceMetrics(corpusSequence(file)),
          sequenceMetrics(wizardSequence(specId)),
        ),
      );
    }
    const findings = deltas.flatMap((d) => [...d.corpusOnly, ...d.wizardOnly]);
    expect(findings.length).toBeGreaterThan(0);
    for (const finding of findings) {
      expect(finding, `finding must not imply reactivity: ${finding}`).not.toMatch(
        COMBAT_STATE_CLAIM,
      );
    }
  });

  it("BENCHMARK.md records at least three improvements, each linked to a ticket or plan section", () => {
    const doc = readFileSync(join(CORPUS_DIR, "BENCHMARK.md"), "utf8");
    const improvements = doc.match(/^###\s+Improvement\s+\d+/gm) ?? [];
    expect(improvements.length).toBeGreaterThanOrEqual(3);
    // Each improvement block cites a ticket (M#-##) or a plan/rule reference.
    const blocks = doc.split(/^###\s+Improvement\s+\d+/gm).slice(1);
    for (const block of blocks) {
      expect(block).toMatch(
        /M\d-\d\d|IMPLEMENTATION_PLAN|MACRO_CONVENTIONS|rules\/wizard|E_STEPS_255/,
      );
    }
    // The doc states its honesty posture up front: structural only, never a
    // claim that any macro reacts to combat state. (A prose denial like that
    // is exactly what the machine-generated-findings guard cannot be asked to
    // tell apart from an affirmation, so it is checked by presence here.)
    const flat = doc.replace(/\s+/g, " ");
    expect(flat).toMatch(/GSE cannot read combat state/);
    expect(flat).toMatch(/never asserts that any macro[^.]*reacts to combat state/i);
  });
});

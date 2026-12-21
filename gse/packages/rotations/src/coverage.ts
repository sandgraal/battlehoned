/**
 * Spec coverage: every playable spec (`@gse/wow-data` `SPECS`) is answered by
 * either a rotation template or an honest scope note.
 *
 * A one-button GSE sequence is an order compiled out of combat, not a decision
 * made in it (AGENTS.md, "GSE cannot read combat state"). For a damage
 * specialization that order is most of the rotation, so the spec gets a
 * template. For a healer it is not: the job is choosing who to heal and how
 * much, moment to moment, which a fixed sequence cannot do — so the spec gets
 * a `fit: "poor"` note instead of a rotation we could not honestly drive. A
 * tank has a real damage priority (its template) but also active mitigation
 * and threat the player must time, so it carries both a template and a
 * `fit: "poor"` caveat. A spec with no sourced priority yet (a brand-new spec
 * with no SimulationCraft action list) carries `fit: "unavailable"`.
 *
 * These notes are surfaced in the wizard's spec picker. They make no
 * combat-state claim; `tests/coverage.test.ts` scans them for the phrasings
 * `docs/PRODUCT.md` and AGENTS.md forbid, and asserts every spec is covered.
 */
import { getSpec, SPECS } from "@gse/wow-data";

import { type Provenance } from "./schema";
import { getTemplate } from "./templates-registry";
import type { RotationTemplate } from "./schema";

/** How well a one-button rotation fits a spec that carries a scope note. */
export type SpecFit = "poor" | "unavailable";

/** An honest in-UI note about how a one-button rotation fits a spec. */
export interface SpecScopeNote {
  specId: number;
  fit: SpecFit;
  /** Player-facing prose. No combat-state claim; describes what a sequence cannot decide. */
  reason: string;
  provenance: Provenance;
  /** Optional `path@sha` cross-reference. */
  source?: string;
}

const HEALER_REASON =
  "A one-button sequence is a poor fit for healing. A healer decides who to heal and how much, and a GSE sequence cannot read who is hurt, who is targeted, or the raid frames — it presses a fixed order, so it cannot make those calls. You can still level or solo this spec with its damage spells, but the healing rotation that defines it is not something a sequence can drive. This is the honest limit, not an oversight; a damage template may be added later for questing and levelling.";

const TANK_REASON =
  "This template is the spec's damage priority, for levelling, questing and solo play. A one-button sequence cannot time active mitigation, hold threat on the right target, or fire a defensive at the right moment, because GSE reads none of that out of combat — those stay your decisions. Keep the mitigation and taunt buttons on your bars; the sequence handles the damage rotation only.";

const NO_APL_REASON =
  "No template yet. Our drafts take their order from a published SimulationCraft action list, and the SimulationCraft midnight branch ships none for this spec at this game data build, so there is no sourced priority to reduce. This is a data gap, not a judgement that the spec is a poor fit; a template will be drafted on a patch day once an action list exists.";

const NO_PRESSABLE_ROWS_REASON =
  "No template yet. The spec's core damage buttons do not resolve to pressable spell rows in this game data build — they sit on passive or overridden talent entries the extractor cannot map to a cast — so a draft cannot name them by id without guessing. This is a data gap, not a judgement that the spec is a poor fit; a template will be drafted on a patch day once the ids resolve.";

const NO_LEARN_LEVEL_REASON =
  "No template yet. None of this spec's damage spells carry a learn level in this game data build — Evoker begins at a high level and its kit is granted, not learned rank by rank — so no rotation line meets the levelling floor a shipped template must have. This is a data gap, not a judgement that the spec is a poor fit; a template will be drafted on a patch day once learn levels resolve.";

const NEW_SPEC_REASON =
  "No template yet. This is a brand-new specialization whose kit and SimulationCraft action list are still in flux before it goes live, so any draft we shipped now would be guesswork we could not stand behind. This is a timing gap, not a judgement that the spec is a poor fit; a template will be drafted on a patch day once the spec settles.";

/** Every spec whose answer is a scope note (with or without a template). */
export const SPEC_SCOPE_NOTES: readonly SpecScopeNote[] = [
  // Healers: note only. A sequence cannot choose heal targets.
  { specId: 65, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Holy Paladin
  { specId: 256, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Discipline Priest
  { specId: 257, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Holy Priest
  { specId: 264, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Restoration Shaman
  { specId: 270, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Mistweaver Monk
  { specId: 105, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Restoration Druid
  { specId: 1468, fit: "poor", reason: HEALER_REASON, provenance: "author" }, // Preservation Evoker
  // Tanks: a damage template plus a mitigation caveat.
  { specId: 73, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Protection Warrior
  { specId: 66, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Protection Paladin
  { specId: 250, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Blood Death Knight
  { specId: 268, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Brewmaster Monk
  { specId: 104, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Guardian Druid
  { specId: 581, fit: "poor", reason: TANK_REASON, provenance: "author" }, // Vengeance Demon Hunter
  // No SimulationCraft action list in the midnight branch at this build.
  { specId: 263, fit: "unavailable", reason: NO_APL_REASON, provenance: "author" }, // Enhancement Shaman
  { specId: 1473, fit: "unavailable", reason: NO_APL_REASON, provenance: "author" }, // Augmentation Evoker
  // Core buttons resolve to passive/overridden rows in this build's data.
  { specId: 266, fit: "unavailable", reason: NO_PRESSABLE_ROWS_REASON, provenance: "author" }, // Demonology Warlock
  // No damage spell carries a learn level in this build, so the floor cannot be met.
  { specId: 1467, fit: "unavailable", reason: NO_LEARN_LEVEL_REASON, provenance: "author" }, // Devastation Evoker
  // Brand-new specialization, kit and APL still in flux before launch.
  { specId: 1480, fit: "unavailable", reason: NEW_SPEC_REASON, provenance: "author" }, // Devourer Demon Hunter
];

const NOTE_BY_SPEC = new Map(SPEC_SCOPE_NOTES.map((note) => [note.specId, note]));

/** The scope note for a spec, or `undefined` when it has none. */
export function getScopeNote(specId: number): SpecScopeNote | undefined {
  return NOTE_BY_SPEC.get(specId);
}

/**
 * How a spec is answered: a template (optionally with a scope-note caveat, as
 * on tanks), or a scope note alone (healers, or a spec with no sourced
 * priority yet).
 */
export type SpecCoverage =
  | { kind: "template"; template: RotationTemplate; note?: SpecScopeNote }
  | { kind: "note"; note: SpecScopeNote };

/** The coverage for a spec, or `undefined` when the spec is unknown or uncovered. */
export function getSpecCoverage(specId: number): SpecCoverage | undefined {
  if (getSpec(specId) === undefined) return undefined;
  const template = getTemplate(specId);
  const note = getScopeNote(specId);
  if (template !== undefined) return { kind: "template", template, note };
  if (note !== undefined) return { kind: "note", note };
  return undefined;
}

/** Playable specs with neither a template nor a scope note — the coverage gap. */
export function uncoveredSpecIds(): number[] {
  return SPECS.map((spec) => spec.specId)
    .filter((specId) => getSpecCoverage(specId) === undefined)
    .sort((a, b) => a - b);
}

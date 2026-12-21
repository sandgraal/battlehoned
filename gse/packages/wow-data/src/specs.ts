/**
 * Class and specialization identity.
 *
 * This table is **hand-maintained** and mirrors GSE's `SpecIDClassList`
 * (`GSE/API/Statics.lua:95-150`), transcribed in `docs/GSE_FORMAT.md` §5.
 * A change here cites the GSE commit that caused it.
 *
 * It matters because `MetaData.SpecID` decides which node of the in-game tree
 * a sequence is filed under. A wrong class bucket does not lose the sequence
 * (`GSE.FindSequence` falls back current class → class 0 → all) but it does
 * put it where the player will not look.
 *
 * Names and icons for *spells* never come from constants — they come from
 * `data/<game_version>/` at a named game version. This file is identity only.
 */

/** `MetaData.SpecID = 0` — the sequence applies to every class. */
export const SPEC_ID_GLOBAL = 0;

export interface WowClass {
  /** GSE class id, 1–13. */
  classId: number;
  name: string;
  /** Lowercase, hyphenated: the token used for tokens, files and URLs. */
  slug: string;
}

export interface WowSpec {
  /** Blizzard specialization id, as stored in `MetaData.SpecID`. */
  specId: number;
  /** GSE class id, 1–13. */
  classId: number;
  /** The specialization's own name, e.g. "Retribution". */
  name: string;
}

/** Class ids 1–13. `docs/GSE_FORMAT.md` §5. */
export const CLASSES: readonly WowClass[] = [
  { classId: 1, name: "Warrior", slug: "warrior" },
  { classId: 2, name: "Paladin", slug: "paladin" },
  { classId: 3, name: "Hunter", slug: "hunter" },
  { classId: 4, name: "Rogue", slug: "rogue" },
  { classId: 5, name: "Priest", slug: "priest" },
  { classId: 6, name: "Death Knight", slug: "death-knight" },
  { classId: 7, name: "Shaman", slug: "shaman" },
  { classId: 8, name: "Mage", slug: "mage" },
  { classId: 9, name: "Warlock", slug: "warlock" },
  { classId: 10, name: "Monk", slug: "monk" },
  { classId: 11, name: "Druid", slug: "druid" },
  { classId: 12, name: "Demon Hunter", slug: "demon-hunter" },
  { classId: 13, name: "Evoker", slug: "evoker" },
] as const;

/**
 * The 40 specs GSE knows about, grouped by class in class-id order.
 * Mirrors `GSE.SpecIDClassList`.
 */
export const SPECS: readonly WowSpec[] = [
  // 1 Warrior
  { specId: 71, classId: 1, name: "Arms" },
  { specId: 72, classId: 1, name: "Fury" },
  { specId: 73, classId: 1, name: "Protection" },
  // 2 Paladin
  { specId: 65, classId: 2, name: "Holy" },
  { specId: 66, classId: 2, name: "Protection" },
  { specId: 70, classId: 2, name: "Retribution" },
  // 3 Hunter
  { specId: 253, classId: 3, name: "Beast Mastery" },
  { specId: 254, classId: 3, name: "Marksmanship" },
  { specId: 255, classId: 3, name: "Survival" },
  // 4 Rogue
  { specId: 259, classId: 4, name: "Assassination" },
  { specId: 260, classId: 4, name: "Outlaw" },
  { specId: 261, classId: 4, name: "Subtlety" },
  // 5 Priest
  { specId: 256, classId: 5, name: "Discipline" },
  { specId: 257, classId: 5, name: "Holy" },
  { specId: 258, classId: 5, name: "Shadow" },
  // 6 Death Knight
  { specId: 250, classId: 6, name: "Blood" },
  { specId: 251, classId: 6, name: "Frost" },
  { specId: 252, classId: 6, name: "Unholy" },
  // 7 Shaman
  { specId: 262, classId: 7, name: "Elemental" },
  { specId: 263, classId: 7, name: "Enhancement" },
  { specId: 264, classId: 7, name: "Restoration" },
  // 8 Mage
  { specId: 62, classId: 8, name: "Arcane" },
  { specId: 63, classId: 8, name: "Fire" },
  { specId: 64, classId: 8, name: "Frost" },
  // 9 Warlock
  { specId: 265, classId: 9, name: "Affliction" },
  { specId: 266, classId: 9, name: "Demonology" },
  { specId: 267, classId: 9, name: "Destruction" },
  // 10 Monk
  { specId: 268, classId: 10, name: "Brewmaster" },
  { specId: 269, classId: 10, name: "Windwalker" },
  { specId: 270, classId: 10, name: "Mistweaver" },
  // 11 Druid
  { specId: 102, classId: 11, name: "Balance" },
  { specId: 103, classId: 11, name: "Feral" },
  { specId: 104, classId: 11, name: "Guardian" },
  { specId: 105, classId: 11, name: "Restoration" },
  // 12 Demon Hunter
  { specId: 577, classId: 12, name: "Havoc" },
  { specId: 581, classId: 12, name: "Vengeance" },
  { specId: 1480, classId: 12, name: "Devourer" },
  // 13 Evoker
  { specId: 1467, classId: 13, name: "Devastation" },
  { specId: 1468, classId: 13, name: "Preservation" },
  { specId: 1473, classId: 13, name: "Augmentation" },
] as const;

const CLASS_BY_ID = new Map(CLASSES.map((entry) => [entry.classId, entry]));
const SPEC_BY_ID = new Map(SPECS.map((entry) => [entry.specId, entry]));

/** The spec → class map, exactly as GSE stores it. */
export const SPEC_ID_CLASS_LIST: Readonly<Record<number, number>> = Object.freeze(
  Object.fromEntries(SPECS.map((entry) => [entry.specId, entry.classId])),
);

export function getClass(classId: number): WowClass | undefined {
  return CLASS_BY_ID.get(classId);
}

export function getSpec(specId: number): WowSpec | undefined {
  return SPEC_BY_ID.get(specId);
}

export function specsForClass(classId: number): WowSpec[] {
  return SPECS.filter((entry) => entry.classId === classId);
}

/** `70` → `"Retribution Paladin"`. The label a player recognises. */
export function specDisplayName(specId: number): string | undefined {
  const spec = SPEC_BY_ID.get(specId);
  if (!spec) return undefined;
  const wowClass = CLASS_BY_ID.get(spec.classId);
  return wowClass ? `${spec.name} ${wowClass.name}` : spec.name;
}

/**
 * What `MetaData.SpecID` means: a spec, a whole class, or every class.
 * `SpecID` may legitimately hold a class id (see `docs/GLOSSARY.md`).
 */
export type SpecIdKind = "global" | "class" | "spec" | "unknown";

export function classifySpecId(specId: number): SpecIdKind {
  if (specId === SPEC_ID_GLOBAL) return "global";
  if (CLASS_BY_ID.has(specId)) return "class";
  if (SPEC_BY_ID.has(specId)) return "spec";
  return "unknown";
}

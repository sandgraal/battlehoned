/**
 * `MetaData.SpecID` identity check — `docs/GSE_FORMAT.md` §5,
 * `docs/MACRO_CONVENTIONS.md` §4 rule `E_SPECID_INVALID`.
 *
 * A valid `SpecID` is `0` (Global), a class id `1`–`13`, or one of the 40 spec
 * ids in `GSE.SpecIDClassList` (`Statics.lua:95-150`).
 *
 * The schema never rejects a `SpecID`: `decode()` must not refuse a string the
 * game produced with a spec id added in a later patch. The validator reports
 * this finding instead (decided 2026-09-13, M1-01T).
 */

/** `MetaData.SpecID = 0` — the sequence applies to every class. */
export const SPEC_ID_GLOBAL = 0;

/** GSE class ids: 1 Warrior … 13 Evoker (`docs/GSE_FORMAT.md` §5). */
export const CLASS_IDS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

/**
 * Spec id → class id, transcribed by hand from `GSE.SpecIDClassList`
 * (`Statics.lua:95-150`, mirrored in `docs/GSE_FORMAT.md` §5). `@gse/wow-data`
 * carries the same table with names; this package stays free of that
 * dependency, so the identity check has its own copy. A change here cites the
 * GSE commit that caused it.
 */
export const SPEC_CLASS_MAP: ReadonlyMap<number, number> = new Map<number, number>([
  // Mage
  [62, 8],
  [63, 8],
  [64, 8],
  // Paladin
  [65, 2],
  [66, 2],
  [70, 2],
  // Warrior
  [71, 1],
  [72, 1],
  [73, 1],
  // Druid
  [102, 11],
  [103, 11],
  [104, 11],
  [105, 11],
  // Death Knight
  [250, 6],
  [251, 6],
  [252, 6],
  // Hunter
  [253, 3],
  [254, 3],
  [255, 3],
  // Priest
  [256, 5],
  [257, 5],
  [258, 5],
  // Rogue
  [259, 4],
  [260, 4],
  [261, 4],
  // Shaman
  [262, 7],
  [263, 7],
  [264, 7],
  // Warlock
  [265, 9],
  [266, 9],
  [267, 9],
  // Monk
  [268, 10],
  [269, 10],
  [270, 10],
  // Demon Hunter
  [577, 12],
  [581, 12],
  [1480, 12],
  // Evoker
  [1467, 13],
  [1468, 13],
  [1473, 13],
]);

/** The 40 known spec ids, ascending. */
export const SPEC_IDS: readonly number[] = [...SPEC_CLASS_MAP.keys()].sort((a, b) => a - b);

/** `true` for 0, a class id 1–13, or a known spec id. Anything else — including a numeric string, `null` or an absent value — is invalid. */
export function isValidSpecId(value: unknown): value is number {
  if (typeof value !== "number" || !Number.isInteger(value)) return false;
  return value === SPEC_ID_GLOBAL || (value >= 1 && value <= 13) || SPEC_CLASS_MAP.has(value);
}

/** The finding raised for a `SpecID` that is not 0, a class id, or a known spec id. */
export interface SpecIdFinding {
  ruleId: "E_SPECID_INVALID";
  severity: "error";
  /** Names the offending value. */
  message: string;
}

function describeSpecId(value: unknown): string {
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

/** `null` when `specId` is valid; an `E_SPECID_INVALID` finding otherwise. */
export function checkSpecId(specId: unknown): SpecIdFinding | null {
  if (isValidSpecId(specId)) return null;
  return {
    ruleId: "E_SPECID_INVALID",
    severity: "error",
    message: `MetaData.SpecID ${describeSpecId(specId)} is not 0 (Global), a class id 1–13, or a known spec id (docs/GSE_FORMAT.md §5)`,
  };
}

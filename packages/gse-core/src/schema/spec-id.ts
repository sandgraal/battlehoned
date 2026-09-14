import { NotImplementedError } from "../errors";

/**
 * `MetaData.SpecID` identity check — `docs/GSE_FORMAT.md` §5,
 * `docs/MACRO_CONVENTIONS.md` §4 rule `E_SPECID_INVALID`.
 *
 * A valid `SpecID` is `0` (Global), a class id `1`–`13`, or one of the 40 spec
 * ids in `GSE.SpecIDClassList` (`Statics.lua:95-150`).
 *
 * Seam stubbed by M1-01T; implemented by M1-01.
 */

/** The finding raised for a `SpecID` that is not 0, a class id, or a known spec id. */
export interface SpecIdFinding {
  ruleId: "E_SPECID_INVALID";
  severity: "error";
  /** Names the offending value. */
  message: string;
}

/**
 * `null` when `specId` is valid; an `E_SPECID_INVALID` finding otherwise.
 *
 * @throws NotImplementedError until M1-01.
 */
export function checkSpecId(_specId: unknown): SpecIdFinding | null {
  throw new NotImplementedError("M1-01", "checkSpecId()");
}

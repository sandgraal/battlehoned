/**
 * Static option lists for the modal wizard's inputs (M4-01). Class and spec
 * identity comes from `@gse/wow-data` (`SPECS`, never a string constant); which
 * specs have an authored template comes from `@gse/rotations`
 * (`coveredSpecIds`). The lists carry every class and spec so a player can pick
 * an uncovered spec and see the honest "no template yet" path.
 */
import { coveredSpecIds, LEVEL_CAP } from "@gse/rotations";
import {
  CLASSES,
  CURRENT_GAME_VERSION,
  getSpec,
  specsForClass,
  type WowClass,
  type WowSpec,
} from "@gse/wow-data";

export { CLASSES };
export type { WowClass, WowSpec };

/** The specs a template exists for today (Retribution 70, Fury 72, Fire 63). */
export const COVERED_SPEC_IDS: ReadonlySet<number> = new Set(coveredSpecIds());

/** Whether a spec has an authored template — decides the covered badge in the picker. */
export function hasTemplate(specId: number): boolean {
  return COVERED_SPEC_IDS.has(specId);
}

/**
 * The spec names a template exists for, ascending by spec id — the honest,
 * non-drifting source for the "we ship templates for …" copy, so the prose can
 * never claim coverage that no longer matches `@gse/rotations`.
 */
export function coveredSpecNames(): string[] {
  return coveredSpecIds().map((id) => getSpec(id)?.name ?? `spec ${id}`);
}

/** The specs of a class, in the table's order. */
export function specsOf(classId: number): WowSpec[] {
  return specsForClass(classId);
}

/** The lowest character level the picker offers. */
export const MIN_LEVEL = 1;

/** The highest character level the current game data knows about. */
export const MAX_LEVEL: number = LEVEL_CAP[CURRENT_GAME_VERSION] ?? 90;

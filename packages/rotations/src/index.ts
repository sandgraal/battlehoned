/**
 * `@gse/rotations` — per-spec rotation templates.
 *
 * A template is data, not code: an ordered priority of spell ids for one spec
 * with provenance on every line. The AIO wizard (M4) filters it by the
 * player's level against `@gse/wow-data` unlock levels and compiles the result
 * through `@gse/core`.
 *
 * Templates are hand-authored for Retribution, Fury and Fire (M3-03), drafted
 * from SimulationCraft APLs and marked `verify` for the rest (M3-04).
 */
import retribution70 from "../templates/70.json" with { type: "json" };

import { parseTemplate, type RotationTemplate } from "./schema";

export * from "./schema";

const RAW_TEMPLATES: readonly unknown[] = [retribution70];

/** Every template that ships, parsed and validated at module load. */
export const TEMPLATES: readonly RotationTemplate[] = RAW_TEMPLATES.map(parseTemplate);

const BY_SPEC_ID = new Map(TEMPLATES.map((template) => [template.specId, template]));

/** The template for a spec, or `undefined` when no one has authored one yet. */
export function getTemplate(specId: number): RotationTemplate | undefined {
  return BY_SPEC_ID.get(specId);
}

/** The spec ids a template exists for, ascending. */
export function coveredSpecIds(): number[] {
  return [...BY_SPEC_ID.keys()].sort((a, b) => a - b);
}

/**
 * `@gse/rotations` — per-spec rotation templates.
 *
 * A template is data, not code: an ordered priority of spell ids for one spec
 * with provenance on every line and an unlock per line. The AIO wizard (M4)
 * filters it by the player's level against `@gse/wow-data` and compiles the
 * result through `@gse/core`.
 *
 * Templates are hand-authored for Fire (63), Retribution (70) and Fury (72)
 * (M3-03), drafted from SimulationCraft APLs and marked `verify` for the rest
 * (M3-04).
 */
import fire63 from "../templates/63.json" with { type: "json" };
import retribution70 from "../templates/70.json" with { type: "json" };
import fury72 from "../templates/72.json" with { type: "json" };

import { parseTemplate, type RotationTemplate } from "./schema";

export * from "./generate";
export * from "./macro";
export * from "./schema";
export * from "./spell-data";

const RAW_TEMPLATES: readonly unknown[] = [fire63, retribution70, fury72];

/** Every template that ships, parsed with `ShippableTemplateSchema` at module load. */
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

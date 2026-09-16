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
import frostMage64 from "../templates/64.json" with { type: "json" };
import arcane62 from "../templates/62.json" with { type: "json" };
import fire63 from "../templates/63.json" with { type: "json" };
import retribution70 from "../templates/70.json" with { type: "json" };
import arms71 from "../templates/71.json" with { type: "json" };
import fury72 from "../templates/72.json" with { type: "json" };
import frostDk251 from "../templates/251.json" with { type: "json" };
import unholyDk252 from "../templates/252.json" with { type: "json" };
import assassination259 from "../templates/259.json" with { type: "json" };
import outlaw260 from "../templates/260.json" with { type: "json" };
import elemental262 from "../templates/262.json" with { type: "json" };
import destruction267 from "../templates/267.json" with { type: "json" };
import havoc577 from "../templates/577.json" with { type: "json" };

import { parseTemplate, type RotationTemplate } from "./schema";

export * from "./generate";
export * from "./macro";
export * from "./schema";
export * from "./spell-data";
export * from "./timeline";

const RAW_TEMPLATES: readonly unknown[] = [
  arcane62,
  fire63,
  frostMage64,
  retribution70,
  arms71,
  fury72,
  frostDk251,
  unholyDk252,
  assassination259,
  outlaw260,
  elemental262,
  destruction267,
  havoc577,
];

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

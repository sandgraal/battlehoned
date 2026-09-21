/**
 * The template registry: every `templates/<specId>.json` parsed with
 * `ShippableTemplateSchema` at module load, and looked up by spec id.
 *
 * Hand-authored for Fire (63), Retribution (70) and Fury (72) (M3-03); drafted
 * from SimulationCraft APLs for the rest (M3-04, then M10-01, which adds the
 * remaining damage and tank specs). `coverage.ts` answers a spec with no
 * template here by an honest scope note.
 */
import arcane62 from "../templates/62.json" with { type: "json" };
import fire63 from "../templates/63.json" with { type: "json" };
import frostMage64 from "../templates/64.json" with { type: "json" };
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
import beastMastery253 from "../templates/253.json" with { type: "json" };
import marksmanship254 from "../templates/254.json" with { type: "json" };
import survival255 from "../templates/255.json" with { type: "json" };
import shadow258 from "../templates/258.json" with { type: "json" };
import subtlety261 from "../templates/261.json" with { type: "json" };
import affliction265 from "../templates/265.json" with { type: "json" };
import windwalker269 from "../templates/269.json" with { type: "json" };
import balance102 from "../templates/102.json" with { type: "json" };
import feral103 from "../templates/103.json" with { type: "json" };
import protPaladin66 from "../templates/66.json" with { type: "json" };
import protWarrior73 from "../templates/73.json" with { type: "json" };
import blood250 from "../templates/250.json" with { type: "json" };
import brewmaster268 from "../templates/268.json" with { type: "json" };
import guardian104 from "../templates/104.json" with { type: "json" };
import vengeance581 from "../templates/581.json" with { type: "json" };

import { parseTemplate, type RotationTemplate } from "./schema";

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
  beastMastery253,
  marksmanship254,
  survival255,
  shadow258,
  subtlety261,
  affliction265,
  windwalker269,
  balance102,
  feral103,
  protPaladin66,
  protWarrior73,
  blood250,
  brewmaster268,
  guardian104,
  vengeance581,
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

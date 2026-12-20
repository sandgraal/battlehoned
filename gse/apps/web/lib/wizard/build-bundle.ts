/**
 * The modal wizard's headless step (M4-01): a form's inputs become one of three
 * honest outcomes — a validated bundle, "no template yet", or "below the
 * template's floor". The deterministic generator itself is M4-02
 * (`@gse/rotations` `generateBundle`); this module only maps the form to it and
 * classifies what comes back so the modal never renders a broken or empty macro
 * (ticket M4-01, "Handle specs without a template gracefully").
 *
 * GSE cannot read combat state — buffs, cooldowns, resources, health or enemy
 * count. Every habit here is a plain compile-time switch, never a fact the
 * sequence reads in the fight.
 */
import type { SpellResolver } from "@gse/core";
import {
  type Bundle,
  type GenerationHabits,
  generateBundle,
  getTemplate,
  MIN_TEMPLATE_LEVEL,
} from "@gse/rotations";
import { createSpellResolver } from "@gse/wow-data";

import { resolverWithLoadout } from "./character-loadout";

/** The play habits the modal collects, mapped one-to-one onto `GenerationHabits`. */
export type WizardHabits = GenerationHabits;

/**
 * Everything the modal collects. Only inputs the M4-02 generator actually reads
 * live here — no settable-but-inert field. Content type comes back with the
 * ticket that consumes it (the AI refine step), not as dead form state now.
 */
export interface WizardInputs {
  specId: number;
  level: number;
  habits: WizardHabits;
  /**
   * The imported character's active talent-loadout spell ids (M7-04), if any.
   * They widen the resolver's known-spell set so the bundle's validation
   * context reflects *this* character's talents, not just the spec baseline.
   * CONVENIENCE ONLY (ADR-0007): names still resolve from `@gse/wow-data`.
   * Absent or `[]` → the spec-baseline path, unchanged.
   */
  talentSpellIds?: readonly number[];
}

/**
 * The classified outcome of a wizard run.
 * - `ready`: a validated bundle to preview and save.
 * - `no-template`: no one has authored a template for this spec yet (only
 *   Retribution 70, Fury 72 and Fire 63 ship until M3-04).
 * - `below-floor`: the character is below the template's `minTemplateLevel`, an
 *   Initial spec that would press nothing — no bundle.
 */
export type WizardOutcome =
  | { status: "ready"; bundle: Bundle; gameVersion: string }
  | { status: "no-template"; specId: number }
  | { status: "below-floor"; specId: number; floor: number; level: number };

/** Test seam: build a resolver for a game version. Defaults to `@gse/wow-data`. */
export type ResolverFactory = (gameVersion: string) => SpellResolver;

/**
 * Map the form to `generateBundle`, classifying the honest no-bundle paths
 * before and after the call. Pure: no DOM, no network, no clock — the same
 * inputs give the same outcome.
 */
export function buildWizardBundle(
  inputs: WizardInputs,
  makeResolver: ResolverFactory = createSpellResolver,
): WizardOutcome {
  const template = getTemplate(inputs.specId);
  if (!template) {
    return { status: "no-template", specId: inputs.specId };
  }

  // `getTemplate` returns shippable templates, which always carry a floor at
  // runtime; the schema still types `minTemplateLevel` as optional, so the
  // fallback keeps this total without an unreachable branch.
  const floor = template.minTemplateLevel ?? MIN_TEMPLATE_LEVEL;
  if (inputs.level < floor) {
    return { status: "below-floor", specId: inputs.specId, floor, level: inputs.level };
  }

  // The character's talent loadout (M7-04) widens the known-spell set the
  // validator sees, so the bundle's context reflects this character. With no
  // loadout this is the base resolver unchanged (the spec-baseline path).
  const resolver = resolverWithLoadout(makeResolver(template.gameVersion), inputs.talentSpellIds);
  const bundle = generateBundle({
    template,
    level: inputs.level,
    habits: inputs.habits,
    resolver,
  });
  // `generateBundle` returns null only below the floor, which we handled above;
  // treat a null defensively as the same honest no-bundle path.
  if (bundle === null) {
    return { status: "below-floor", specId: inputs.specId, floor, level: inputs.level };
  }

  return { status: "ready", bundle, gameVersion: template.gameVersion };
}

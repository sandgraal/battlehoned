/**
 * The wizard's level-timeline data (M4-05): the `@gse/rotations` unlock timeline
 * for a spec, joined to spell names from `@gse/wow-data` at the template's game
 * version. The modal's level slider renders it live so a player scrubbing a
 * level sees which abilities are in the rotation now and which are dormant until
 * later — the "grows with you, provably" principle (`docs/PRODUCT.md` §5).
 *
 * Pure: no DOM, no network, no clock. Names come only from the versioned game
 * data, never a string constant and never Blizzard; the unlock levels come only
 * from the template's per-line `unlock`. GSE cannot read combat state, so a
 * dormant line is a `/cast <id>` the secure button skips until the spell is
 * learned, not a spell held back and reacted with.
 */
import { getTemplate, levelTimeline, MIN_TEMPLATE_LEVEL, type UnlockEntry } from "@gse/rotations";
import { createSpellResolver } from "@gse/wow-data";

/** One timeline entry with its display name resolved. */
export interface TimelineRow extends UnlockEntry {
  /** The spell's display name at the template's game version, or the bare id. */
  name: string;
}

/**
 * The timeline for a spec:
 * - `none`: no one has authored a template for this spec yet (the modal's
 *   no-template path carries the copy on generate).
 * - `ok`: the resolved rows, the template's floor and the game version the
 *   names and levels are for.
 */
export type WizardTimeline =
  | { status: "none"; specId: number }
  | { status: "ok"; specId: number; gameVersion: string; floor: number; rows: TimelineRow[] };

/** Build the level timeline for a spec. Defaults the resolver to `@gse/wow-data`. */
export function wizardTimeline(specId: number): WizardTimeline {
  const template = getTemplate(specId);
  if (!template) return { status: "none", specId };

  const resolver = createSpellResolver(template.gameVersion);
  const rows: TimelineRow[] = levelTimeline(template).map((entry) => ({
    ...entry,
    name: resolver.nameOf(entry.spellId) ?? String(entry.spellId),
  }));

  return {
    status: "ok",
    specId,
    gameVersion: template.gameVersion,
    floor: template.minTemplateLevel ?? MIN_TEMPLATE_LEVEL,
    rows,
  };
}

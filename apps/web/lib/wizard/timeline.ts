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
  /**
   * True when the imported character's active talent loadout includes this
   * spell id (M7-04) — the row reflects *this* character, not just the spec
   * baseline. `undefined` when no character was imported (the spec-baseline
   * view). Only meaningful for talent rows; a level line is gated by level, not
   * by a talent choice.
   */
  taken?: boolean;
}

/** Options for {@link wizardTimeline}. */
export interface WizardTimelineOptions {
  /**
   * The imported character's active talent-loadout spell ids (M7-04). When
   * present, talent rows are marked taken / not taken so the level slider
   * reflects this character. CONVENIENCE ONLY (ADR-0007) — a set of ids, never
   * combat state.
   */
  characterTalents?: ReadonlySet<number>;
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
export function wizardTimeline(
  specId: number,
  options: WizardTimelineOptions = {},
): WizardTimeline {
  const template = getTemplate(specId);
  if (!template) return { status: "none", specId };

  const { characterTalents } = options;
  const resolver = createSpellResolver(template.gameVersion);
  const rows: TimelineRow[] = levelTimeline(template).map((entry) => ({
    ...entry,
    name: resolver.nameOf(entry.spellId) ?? String(entry.spellId),
    // Mark talent rows against the imported loadout; a level line is never
    // "taken" by talent, so leave it undefined.
    ...(entry.talent && characterTalents !== undefined
      ? { taken: characterTalents.has(entry.spellId) }
      : {}),
  }));

  return {
    status: "ok",
    specId,
    gameVersion: template.gameVersion,
    floor: template.minTemplateLevel ?? MIN_TEMPLATE_LEVEL,
    rows,
  };
}

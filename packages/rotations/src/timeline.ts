/**
 * The "grows with you" level timeline (M4-05): the distinct spells a template's
 * level-filtered groups introduce, each once, with the level (or talent gate) it
 * wakes up at. The wizard's level slider renders this so a player can scrub a
 * level and see which abilities are in the rotation now and which are dormant
 * until later — the "grows with you, provably" principle (`docs/PRODUCT.md` §5).
 *
 * This is deliberately habit-independent and level-independent: the slider is
 * about level, so every candidate line the level filter could keep is listed,
 * and the UI decides active vs dormant per the chosen slider value. The unlock
 * facts come only from the template's per-line `unlock` (authored against
 * `@gse/wow-data` DB2 evidence, ADR-0007); nothing here reaches for Blizzard.
 *
 * GSE cannot read combat state, so a "dormant" line is not a spell the sequence
 * holds back and reacts with — it is a `/cast <id>` the secure button silently
 * skips until the character has learned the spell (the levelling contract,
 * AGENTS.md). The label says "unlocks at level N", never anything about the
 * fight.
 */
import type { RotationTemplate, Unlock } from "./schema";

/** One spell on the level timeline. `unlockLevel` is null exactly when `talent` is true. */
export interface UnlockEntry {
  spellId: number;
  /** The DB2 learn level, or null for a talent/granted line. */
  unlockLevel: number | null;
  /** True when the line unlocks by talent (or grant), not by level. */
  talent: boolean;
  /** True when the talent node is granted to the spec (shown, but never level-gated). */
  granted: boolean;
}

/** The template groups the generator filters by level — the timeline draws from exactly these. */
const LEVEL_FILTERED = ["priority", "aoe", "cooldowns", "stub"] as const;

function entryFor(spellId: number, unlock: Unlock | undefined): UnlockEntry {
  if (unlock?.kind === "level") {
    return { spellId, unlockLevel: unlock.level, talent: false, granted: false };
  }
  return {
    spellId,
    unlockLevel: null,
    talent: true,
    granted: unlock?.kind === "talent" && unlock.granted === true,
  };
}

/**
 * Merge two entries for the same spell id (it can appear in several groups):
 * a level unlock beats a talent gate, and the lower level wins. A grant on
 * either side is kept.
 */
function merge(a: UnlockEntry, b: UnlockEntry): UnlockEntry {
  if (!a.talent && !b.talent) {
    return (a.unlockLevel ?? Infinity) <= (b.unlockLevel ?? Infinity) ? a : b;
  }
  if (a.talent !== b.talent) {
    return a.talent ? b : a; // the level entry wins
  }
  return { ...a, granted: a.granted || b.granted };
}

/**
 * Level entries first, ascending by unlock level then spell id; talent entries
 * after, by spell id. A stable order so the slider's list never reshuffles.
 */
function compare(a: UnlockEntry, b: UnlockEntry): number {
  if (a.talent !== b.talent) return a.talent ? 1 : -1;
  if (!a.talent && !b.talent) {
    return (a.unlockLevel ?? 0) - (b.unlockLevel ?? 0) || a.spellId - b.spellId;
  }
  return a.spellId - b.spellId;
}

/**
 * The template's unlock timeline: each spell that a level-filtered group would
 * keep, once, with the level or talent gate it wakes up at. Sorted for a stable
 * slider list (level unlocks ascending, then talent-gated spells).
 */
export function levelTimeline(template: RotationTemplate): UnlockEntry[] {
  const byId = new Map<number, UnlockEntry>();
  for (const group of LEVEL_FILTERED) {
    const lines: readonly { spellId: number; unlock?: Unlock | undefined }[] = template[group];
    for (const line of lines) {
      const entry = entryFor(line.spellId, line.unlock);
      const existing = byId.get(line.spellId);
      byId.set(line.spellId, existing === undefined ? entry : merge(existing, entry));
    }
  }
  return [...byId.values()].sort(compare);
}

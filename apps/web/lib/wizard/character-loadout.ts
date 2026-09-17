/**
 * Derive this character's known-spell set from the imported talent loadout
 * (M7-04).
 *
 * The Blizzard character-import step (M7-02/M7-04) pre-fills the wizard with the
 * character's active talent-loadout spell ids. Those ids are a CONVENIENCE
 * (ADR-0007) — never a game-data source — so the derivation lives here, in the
 * app layer, not in `@gse/wow-data` (which stays pure DB2-derived game data).
 *
 * The wizard resolves spell *names* from `@gse/wow-data` at the template's game
 * version; a talent id that version has no name for falls back to the bare id
 * (the M4-05 talent-name gap — we never invent a name). This module only widens
 * the *known-spell set*: `knownAt(spec, level)` (the spec-baseline union) plus
 * the loadout's talent ids, so the generated sequence's validation context and
 * the level-slider timeline reflect which `/cast` lines are in range for this
 * character.
 *
 * GSE cannot read combat state. Marking a talent known changes only which lines
 * are in range for this character — never anything the sequence reacts to
 * mid-fight.
 */
import type { SpellResolver } from "@gse/core";

/**
 * Wrap a resolver so `knownAt` additionally reports the loadout's talent spell
 * ids as known, leaving `nameOf` / `idOf` / `iconOf` untouched (names still
 * come from the wrapped game-data resolver). Returns the resolver unchanged when
 * there are no talent ids, so the spec-baseline path is exactly as before.
 */
export function resolverWithLoadout(
  resolver: SpellResolver,
  talentSpellIds: readonly number[] = [],
): SpellResolver {
  if (talentSpellIds.length === 0) return resolver;
  const extra = new Set(talentSpellIds);
  return {
    ...resolver,
    knownAt(specId: number, level: number): ReadonlySet<number> {
      const union = new Set(resolver.knownAt(specId, level));
      for (const id of extra) union.add(id);
      return union;
    },
  };
}

/** The set of talent spell ids the character has taken, for timeline "you have this" marks. */
export function loadoutTalentSet(talentSpellIds: readonly number[] = []): ReadonlySet<number> {
  return new Set(talentSpellIds);
}

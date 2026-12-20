/**
 * `translate/` — id ↔ name ↔ icon at a game version (M1-07,
 * `docs/IMPLEMENTATION_PLAN.md` §"translate/"). The wizard and the encoder
 * store spell *ids* in emitted lines (names break across locales and talent
 * renames, ADR-0012); this interface is how they turn a name into an id, an
 * id into a name for display, and an id into an icon fileID.
 *
 * `@gse/wow-data` implements this over versioned game data from M1 onward; the
 * in-memory implementation below is for tests and for the M1-07 graders.
 *
 * SEAM (M1-07): the shape of {@link SpellResolver}, {@link SpellRecord} and
 * {@link createInMemorySpellResolver} was fixed by the M1-07 test-writer so
 * the graders can import them. The implementer fills the bodies; if the shape
 * needs to change to match `@gse/wow-data`, that is a review conversation, not
 * a silent edit to the graders.
 */

/** A spell's identity at one game version. */
export interface SpellResolver {
  /** Display name for a spell id, or `undefined` if the resolver does not know it. */
  nameOf(id: number): string | undefined;
  /** Spell id for a display name, or `undefined` if the resolver does not know it. */
  idOf(name: string): number | undefined;
  /** Icon fileID for a spell id (as `Macro.icon` carries, e.g. `134400`), or `undefined`. */
  iconOf(id: number): number | undefined;
  /**
   * The spell ids a character of `specId` (a spec id, a class id `1`–`13`, or
   * `0` for Global) has learned by `level`. The levelling strategy leans on
   * this: a `/cast` of an unlearned spell is skipped, so the wizard must know
   * what is castable at a level (AGENTS.md, "degrade gracefully while
   * levelling").
   */
  knownAt(specId: number, level: number): ReadonlySet<number>;
}

/** One spell for {@link createInMemorySpellResolver}. */
export interface SpellRecord {
  id: number;
  name: string;
  /** Icon fileID. */
  icon: number;
  /**
   * The level at which each spec (or class id, or `0` for Global) learns this
   * spell. A spec absent from the map never learns it. Omitted → learned by
   * nobody through {@link SpellResolver.knownAt}.
   */
  learnedAt?: Readonly<Record<number, number>>;
}

/**
 * An in-memory {@link SpellResolver} over a fixed spell table, for tests.
 *
 * Lookups miss (return `undefined`) rather than throw or guess: the resolver
 * only ever reports what the table holds. `knownAt(specId, level)` returns the
 * set of spell ids that `specId` has learned by `level` — a spell is in the
 * set when its `learnedAt` records that spec at a level at or below `level`; a
 * spec absent from a spell's `learnedAt` never learns it.
 */
export function createInMemorySpellResolver(spells: readonly SpellRecord[]): SpellResolver {
  const byId = new Map<number, SpellRecord>();
  const idByName = new Map<string, number>();
  for (const spell of spells) {
    byId.set(spell.id, spell);
    idByName.set(spell.name, spell.id);
  }

  return {
    nameOf: (id) => byId.get(id)?.name,
    idOf: (name) => idByName.get(name),
    iconOf: (id) => byId.get(id)?.icon,
    knownAt(specId, level) {
      const known = new Set<number>();
      for (const spell of spells) {
        const learnLevel = spell.learnedAt?.[specId];
        if (learnLevel !== undefined && learnLevel <= level) known.add(spell.id);
      }
      return known;
    },
  };
}

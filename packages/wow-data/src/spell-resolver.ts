/**
 * `SpellResolver` over versioned game data (M3-02).
 *
 * Implements the `@gse/core` `translate/` seam (`SpellResolver`, M1-07) against
 * the generated data under `data/<game_version>/`. Names, icons and unlock
 * levels are read from a named `game_version`, never from a constant and never
 * hand-edited: a revision built three patches ago resolves against the data
 * directory it was built on, and a new patch is a new directory, never an
 * overwrite (AGENTS.md, "game data is versioned, never overwritten").
 *
 * The resolver stores and returns spell *ids*; a caller turns an id into a name
 * only for display (ADR-0012, "no spell names where an id exists"). Lookups
 * miss (return `undefined` / an empty set) rather than throw or guess — the
 * resolver only ever reports what the version's data holds.
 *
 * Data shapes mirror the committed JSON (see `tests/data.test.ts`):
 *   spells.json        `{ "<id>": { name } }`
 *   spell-levels.json  `{ "<id>": { level: number | null, classId? , specId? } }`
 *   icons.json         `{ "<id>": { iconFileId } }`
 *   specs.json         `{ "<specId>": { classId, name, role } }`
 */
import type { SpellResolver } from "@gse/core";

import iconsJson_12_1_0 from "../data/12.1.0/icons.json";
import spellLevelsJson_12_1_0 from "../data/12.1.0/spell-levels.json";
import spellsJson_12_1_0 from "../data/12.1.0/spells.json";
import specsJson_12_1_0 from "../data/12.1.0/specs.json";

import { CURRENT_GAME_VERSION } from "./index";

interface SpellNameRow {
  name: string;
}

/**
 * How a spell is learned. Exactly one of `classId` / `specId` is set: a
 * class-baseline spell (every spec of the class learns it) carries `classId`, a
 * spec-only spell carries `specId`. `level` is the character level it is
 * learned at, or `null` when the DB2 data fixes no level (talent- or
 * passive-gated — see `docs/DATA_SOURCES.md` "ambiguities").
 */
interface SpellLevelRow {
  level: number | null;
  classId?: number;
  specId?: number;
}

interface IconRow {
  iconFileId: number;
}

interface SpecRow {
  classId: number;
  name: string;
  role: string;
}

interface GameData {
  spells: Record<string, SpellNameRow>;
  spellLevels: Record<string, SpellLevelRow>;
  icons: Record<string, IconRow>;
  specs: Record<string, SpecRow>;
}

/**
 * Every `game_version` this build ships data for. A new patch is added here as
 * a new entry alongside its `data/<version>/` directory; an old entry is never
 * removed, so a revision built on it still resolves.
 */
const DATA_BY_VERSION: Readonly<Record<string, GameData>> = {
  "12.1.0": {
    spells: spellsJson_12_1_0 as Record<string, SpellNameRow>,
    spellLevels: spellLevelsJson_12_1_0 as Record<string, SpellLevelRow>,
    icons: iconsJson_12_1_0 as Record<string, IconRow>,
    specs: specsJson_12_1_0 as Record<string, SpecRow>,
  },
};

/** The game versions {@link createSpellResolver} can build a resolver for. */
export const AVAILABLE_GAME_VERSIONS: readonly string[] = Object.freeze(
  Object.keys(DATA_BY_VERSION).sort(),
);

const RESOLVER_CACHE = new Map<string, SpellResolver>();

/**
 * Build a {@link SpellResolver} over the data committed for `gameVersion`
 * (default: {@link CURRENT_GAME_VERSION}). Resolvers are memoised per version.
 *
 * Throws if no data directory exists for `gameVersion`: the resolver reports
 * what a version holds, and a version we never generated holds nothing to
 * report. Callers that resolve a revision's stored `game_version` should pass
 * it through {@link hasGameVersion} first.
 */
export function createSpellResolver(gameVersion: string = CURRENT_GAME_VERSION): SpellResolver {
  const cached = RESOLVER_CACHE.get(gameVersion);
  if (cached) return cached;

  const data = DATA_BY_VERSION[gameVersion];
  if (!data) {
    throw new Error(
      `no game data for version ${JSON.stringify(gameVersion)}; ` +
        `available: ${AVAILABLE_GAME_VERSIONS.join(", ")}`,
    );
  }

  const resolver = buildResolver(data);
  RESOLVER_CACHE.set(gameVersion, resolver);
  return resolver;
}

/** Whether {@link createSpellResolver} has data for `gameVersion`. */
export function hasGameVersion(gameVersion: string): boolean {
  return gameVersion in DATA_BY_VERSION;
}

/**
 * One spell the data lists for a spec: its id, its name at the version, and
 * the character level it is learned at — or `null` when the DB2 data fixes no
 * learn level (talent- or passive-gated; `docs/DATA_SOURCES.md` "ambiguities").
 */
export interface SpecSpell {
  readonly spellId: number;
  readonly name: string;
  readonly level: number | null;
}

/**
 * Every spell the version's data lists for a spec — the class-baseline rows of
 * its class plus its own spec rows, the same union `knownAt` draws from — with
 * the learn level where the data fixes one. Ordered by learn level (unfixed
 * last), then id. A class id or Global gives the class-baseline rows only;
 * an unknown spec id gives an empty list.
 *
 * This is the id universe a model-drafted template (M5-05) may draw on: an id
 * not in it is not confirmed by the game data at this version and is refused,
 * whatever the model remembers about it. Talent-tree spells the derivation
 * does not carry (most rotational talents at 12.x) are therefore absent, by
 * design — the data holds no evidence for them.
 */
export function spellsForSpec(
  specId: number,
  gameVersion: string = CURRENT_GAME_VERSION,
): readonly SpecSpell[] {
  const data = DATA_BY_VERSION[gameVersion];
  if (!data) {
    throw new Error(
      `no game data for version ${JSON.stringify(gameVersion)}; ` +
        `available: ${AVAILABLE_GAME_VERSIONS.join(", ")}`,
    );
  }
  const specRow = data.specs[String(specId)];
  const classIdOfSpec = specRow?.classId;
  const rows: SpecSpell[] = [];
  for (const [idStr, row] of Object.entries(data.spellLevels)) {
    const matches = specRow
      ? row.specId === specId || row.classId === classIdOfSpec
      : row.classId === specId;
    if (!matches) continue;
    const name = data.spells[idStr]?.name;
    if (name === undefined) continue;
    rows.push({ spellId: Number(idStr), name, level: row.level });
  }
  return rows.sort(
    (a, b) =>
      (a.level ?? Number.POSITIVE_INFINITY) - (b.level ?? Number.POSITIVE_INFINITY) ||
      a.spellId - b.spellId,
  );
}

/** A spell the version's data names: its id and its display name at that version. */
export interface NamedSpell {
  readonly spellId: number;
  readonly name: string;
}

/**
 * Every spell id the version's data names, as `{ spellId, name }`, sorted by
 * name then id. This is the id universe a name search draws on (M9-01): the
 * search shows names, but a caller stores the *id* it maps to (ADR-0012, "no
 * spell names where an id exists"). Names can collide across ranks, so a name
 * may appear on more than one id here — each id is listed once. It reports only
 * what the version's data holds; a version it never generated throws, like
 * {@link createSpellResolver}.
 */
export function allSpells(gameVersion: string = CURRENT_GAME_VERSION): readonly NamedSpell[] {
  const data = DATA_BY_VERSION[gameVersion];
  if (!data) {
    throw new Error(
      `no game data for version ${JSON.stringify(gameVersion)}; ` +
        `available: ${AVAILABLE_GAME_VERSIONS.join(", ")}`,
    );
  }
  return Object.entries(data.spells)
    .map(([idStr, row]) => ({ spellId: Number(idStr), name: row.name }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.spellId - b.spellId);
}

function buildResolver(data: GameData): SpellResolver {
  const { spells, spellLevels, icons, specs } = data;

  // name → id, built once. If two ids ever share a name (rank supersession, see
  // the derivation's DUPLICATE-NAME flag) the last wins; callers that need an
  // exact spell use its id, which never collides.
  const idByName = new Map<string, number>();
  for (const [idStr, row] of Object.entries(spells)) {
    idByName.set(row.name, Number(idStr));
  }

  return {
    nameOf(id: number): string | undefined {
      return spells[String(id)]?.name;
    },

    idOf(name: string): number | undefined {
      return idByName.get(name);
    },

    iconOf(id: number): number | undefined {
      return icons[String(id)]?.iconFileId;
    },

    knownAt(specId: number, level: number): ReadonlySet<number> {
      const known = new Set<number>();

      // What the queried id means decides which rows count:
      //  - a spec id: the character is that spec, so it knows its class's
      //    baseline spells (classId row) plus its own spec spells (specId row);
      //  - a class id (1–13) or Global (0): only the guaranteed class-baseline
      //    spells — no spec is chosen, so spec-only spells are not guaranteed.
      // A spell with a null learn level has no fixed unlock point, so it is
      // never reported as learned by a given level (honest under the levelling
      // contract: the wizard leans on /cast of an unlearned spell being
      // skipped, so a false "known" is worse than an omission).
      const specRow = specs[String(specId)];
      const classIdOfSpec = specRow?.classId;

      for (const [idStr, row] of Object.entries(spellLevels)) {
        if (row.level === null || row.level > level) continue;
        const matches = specRow
          ? row.specId === specId || row.classId === classIdOfSpec
          : row.classId === specId;
        if (matches) known.add(Number(idStr));
      }
      return known;
    },
  };
}

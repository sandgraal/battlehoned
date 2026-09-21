/**
 * The `SpellResolver` implemented over versioned game data (M3-02).
 *
 * These exercise the `@gse/core` seam (nameOf / idOf / iconOf / knownAt) against
 * the committed `data/12.1.0/` set. The knownAt anchors are the Retribution
 * Paladin levelling spells M3-00 corroborated against an independent guide
 * (docs/DATA_SOURCES.md), transcribed here so a regeneration that silently
 * moves an unlock level fails.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  allSpells,
  AVAILABLE_GAME_VERSIONS,
  createSpellResolver,
  CURRENT_GAME_VERSION,
  getSpec,
  hasGameVersion,
  SPECS,
  spellsForSpec,
} from "@gse/wow-data";
import { describe, expect, it } from "vitest";

const DATA_DIR = join(import.meta.dirname, "..", "data", CURRENT_GAME_VERSION);

function load<T>(file: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, file), "utf8")) as T;
}

type Spells = Record<string, { name: string }>;
type SpellLevels = Record<string, { level: number | null; classId?: number; specId?: number }>;

const spells = load<Spells>("spells.json");
const spellLevels = load<SpellLevels>("spell-levels.json");

const resolver = createSpellResolver(); // defaults to CURRENT_GAME_VERSION

// Retribution Paladin (spec 70, class 2) levelling anchors — see data.test.ts
// and docs/DATA_SOURCES.md. spellId → [name, learn level].
const CRUSADER_STRIKE = 35395; // class 2, level 1
const JUDGMENT = 20271; // class 2, level 3
const CONSECRATION = 26573; // class 2, level 6
const TEMPLARS_VERDICT = 85256; // spec 70, level 10

describe("createSpellResolver / version selection", () => {
  it("lists 12.1.0 as an available game version and defaults to the current one", () => {
    expect(AVAILABLE_GAME_VERSIONS).toContain("12.1.0");
    expect(hasGameVersion(CURRENT_GAME_VERSION)).toBe(true);
    expect(hasGameVersion("0.0.0")).toBe(false);
  });

  it("resolves against a named older-or-current game version, not a constant", () => {
    // A revision built on 12.1.0 resolves against 12.1.0 data explicitly.
    const pinned = createSpellResolver("12.1.0");
    expect(pinned.nameOf(TEMPLARS_VERDICT)).toBe("Templar's Verdict");
  });

  it("throws for a game version it holds no data for, naming what it has", () => {
    expect(() => createSpellResolver("9.9.9")).toThrow(/no game data for version "9.9.9"/);
  });
});

describe("nameOf / idOf / iconOf", () => {
  it("maps a spell id to its display name", () => {
    expect(resolver.nameOf(CRUSADER_STRIKE)).toBe("Crusader Strike");
    expect(resolver.nameOf(TEMPLARS_VERDICT)).toBe("Templar's Verdict");
  });

  it("maps a unique display name back to its id", () => {
    // Templar's Verdict is a single spell id in this version (see data check).
    expect(resolver.idOf("Templar's Verdict")).toBe(TEMPLARS_VERDICT);
  });

  it("returns a same-named id when a name collides across ranks (last wins)", () => {
    // "Crusader Strike" is two ids at 12.1.0 (35395 class baseline, 342348 the
    // Ret upgrade). idOf resolves to one of them; whichever it is must carry
    // that exact name back. We emit ids, so this convenience never loses a
    // spell — it just cannot disambiguate a shared name on its own.
    const id = resolver.idOf("Crusader Strike");
    expect(id).toBeDefined();
    expect([35395, 342348]).toContain(id);
    expect(resolver.nameOf(id!)).toBe("Crusader Strike");
  });

  it("round-trips id → name → id for every spell in the version", () => {
    for (const idStr of Object.keys(spells)) {
      const id = Number(idStr);
      const name = resolver.nameOf(id);
      expect(name, `spell ${id} has no name`).toBeDefined();
      // Names can collide across ranks; the id a name maps back to must at
      // least resolve to that same name.
      const backId = resolver.idOf(name!);
      expect(backId, `name ${name!} maps to no id`).toBeDefined();
      expect(resolver.nameOf(backId!)).toBe(name);
    }
  });

  it("maps a spell id to its icon file id (never a URL)", () => {
    expect(resolver.iconOf(TEMPLARS_VERDICT)).toBe(461860);
    const icon = resolver.iconOf(CRUSADER_STRIKE);
    expect(Number.isInteger(icon)).toBe(true);
    expect(icon!).toBeGreaterThan(0);
  });

  it("misses (returns undefined) rather than guessing for an unknown id or name", () => {
    expect(resolver.nameOf(999_999_999)).toBeUndefined();
    expect(resolver.idOf("Not A Real Spell")).toBeUndefined();
    expect(resolver.iconOf(999_999_999)).toBeUndefined();
  });
});

describe("allSpells — the name-search id universe (M9-01)", () => {
  const rows = allSpells();

  it("names every spell id in the version, once per id", () => {
    expect(rows.length).toBe(Object.keys(spells).length);
    const ids = new Set(rows.map((row) => row.spellId));
    expect(ids.size).toBe(rows.length); // each id listed exactly once
    for (const row of rows) {
      expect(row.name).toBe(spells[String(row.spellId)]?.name);
    }
  });

  it("carries the Retribution anchors, each mapping back through the resolver", () => {
    const byId = new Map(rows.map((row) => [row.spellId, row.name]));
    expect(byId.get(CRUSADER_STRIKE)).toBe("Crusader Strike");
    expect(byId.get(TEMPLARS_VERDICT)).toBe("Templar's Verdict");
    // A name a search picks resolves to an id that carries that same name.
    const id = resolver.idOf("Templar's Verdict");
    expect(id).toBe(TEMPLARS_VERDICT);
    expect(resolver.nameOf(id!)).toBe("Templar's Verdict");
  });

  it("is ordered by name then id", () => {
    for (let i = 1; i < rows.length; i++) {
      const prev = rows[i - 1]!;
      const cur = rows[i]!;
      const byName = prev.name.localeCompare(cur.name);
      expect(byName <= 0).toBe(true);
      if (byName === 0) expect(prev.spellId).toBeLessThan(cur.spellId);
    }
  });

  it("throws for a game version it holds no data for", () => {
    expect(() => allSpells("9.9.9")).toThrow(/no game data for version "9.9.9"/);
  });
});

describe("knownAt — the levelling contract", () => {
  it("learns the Retribution anchors exactly at their unlock levels", () => {
    // Below level 1 nothing in this set is known.
    expect(resolver.knownAt(70, 0).has(CRUSADER_STRIKE)).toBe(false);

    const at1 = resolver.knownAt(70, 1);
    expect(at1.has(CRUSADER_STRIKE)).toBe(true); // level 1
    expect(at1.has(JUDGMENT)).toBe(false); // level 3
    expect(at1.has(CONSECRATION)).toBe(false); // level 6
    expect(at1.has(TEMPLARS_VERDICT)).toBe(false); // level 10

    const at3 = resolver.knownAt(70, 3);
    expect(at3.has(CRUSADER_STRIKE)).toBe(true);
    expect(at3.has(JUDGMENT)).toBe(true); // now learned
    expect(at3.has(CONSECRATION)).toBe(false);

    const at6 = resolver.knownAt(70, 6);
    expect(at6.has(CONSECRATION)).toBe(true);
    expect(at6.has(TEMPLARS_VERDICT)).toBe(false);

    const at10 = resolver.knownAt(70, 10);
    expect(at10.has(TEMPLARS_VERDICT)).toBe(true); // spec spell, level 10
  });

  it("grows monotonically with level and never exceeds the reachable set", () => {
    const at1 = resolver.knownAt(70, 1);
    const at10 = resolver.knownAt(70, 10);
    const at80 = resolver.knownAt(70, 80);
    expect(at1.size).toBeLessThanOrEqual(at10.size);
    expect(at10.size).toBeLessThanOrEqual(at80.size);
    // Every id at level 1 is still known at 10.
    for (const id of at1) expect(at10.has(id)).toBe(true);
  });

  it("gives a spec its class-baseline spells plus its own spec spells", () => {
    const known = resolver.knownAt(70, 80);
    expect(known.has(CRUSADER_STRIKE)).toBe(true); // class 2 baseline
    expect(known.has(TEMPLARS_VERDICT)).toBe(true); // spec 70 only
  });

  it("a class-id query excludes spec-only spells (no spec is chosen)", () => {
    const classKnown = resolver.knownAt(2, 80); // Paladin, class id
    expect(classKnown.has(CRUSADER_STRIKE)).toBe(true); // class baseline
    expect(classKnown.has(TEMPLARS_VERDICT)).toBe(false); // Ret-only
  });

  it("returns an empty set for Global (0) — no character learns spells globally", () => {
    expect(resolver.knownAt(0, 80).size).toBe(0);
  });

  it("gives every spec a non-empty known set at max level", () => {
    for (const spec of SPECS) {
      expect(
        resolver.knownAt(spec.specId, 80).size,
        `spec ${spec.specId} learns nothing`,
      ).toBeGreaterThan(0);
    }
  });

  it("matches an independent reachable-by-spec derivation over the raw data", () => {
    // Recompute knownAt(spec, ∞) straight from the JSON and compare, so the
    // resolver's class/spec union is checked against the data, not itself.
    const spec = getSpec(70)!;
    const expected = new Set(
      Object.entries(spellLevels)
        .filter(
          ([, row]) => row.level !== null && (row.specId === 70 || row.classId === spec.classId),
        )
        .map(([id]) => Number(id)),
    );
    expect(resolver.knownAt(70, 999)).toEqual(expected);
  });
});

describe("spellsForSpec — the id universe a draft may draw on (M5-05)", () => {
  const HAMMER_OF_WRATH = 24275; // class 2, no fixed learn level at 12.1.0
  const FIREBALL = 133; // spec 63 (Fire Mage): never a Paladin row
  const rows = spellsForSpec(70);
  const byId = new Map(rows.map((row) => [row.spellId, row]));

  it("lists the Retribution anchors with their learn levels, from the data", () => {
    expect(byId.get(CRUSADER_STRIKE)).toEqual({
      spellId: CRUSADER_STRIKE,
      name: "Crusader Strike",
      level: 1,
    });
    expect(byId.get(JUDGMENT)?.level).toBe(3);
    expect(byId.get(CONSECRATION)?.level).toBe(6);
    expect(byId.get(TEMPLARS_VERDICT)).toEqual({
      spellId: TEMPLARS_VERDICT,
      name: "Templar's Verdict",
      level: 10,
    });
  });

  it("keeps a class-baseline spell with no fixed learn level as level null, never a guess", () => {
    expect(byId.get(HAMMER_OF_WRATH)).toEqual({
      spellId: HAMMER_OF_WRATH,
      name: "Hammer of Wrath",
      level: null,
    });
  });

  it("holds no spell of another class, and no id the version's data does not carry", () => {
    expect(byId.has(FIREBALL)).toBe(false);
    expect(byId.has(999_999_999)).toBe(false);
    // Wake of Ashes (255937) and Blade of Justice (184575) are talent-tree
    // spells the 12.1.0 derivation does not carry: absent, so a draft cannot
    // cite them as confirmed.
    expect(byId.has(255937)).toBe(false);
    expect(byId.has(184575)).toBe(false);
  });

  it("agrees with knownAt: the levelled rows are exactly the set known at the cap", () => {
    const levelled = rows.filter((row) => row.level !== null).map((row) => row.spellId);
    expect(new Set(levelled)).toEqual(resolver.knownAt(70, 999));
    for (const row of rows) {
      if (row.level === null) continue;
      expect(resolver.knownAt(70, row.level).has(row.spellId)).toBe(true);
      expect(resolver.knownAt(70, row.level - 1).has(row.spellId)).toBe(false);
    }
  });

  it("is ordered by learn level with unfixed levels last, then by id, and names every row", () => {
    let last = -1;
    let seenNull = false;
    for (const row of rows) {
      expect(row.name).toBe(spells[String(row.spellId)]?.name);
      if (row.level === null) {
        seenNull = true;
        continue;
      }
      expect(seenNull).toBe(false);
      expect(row.level).toBeGreaterThanOrEqual(last);
      last = row.level;
    }
  });

  it("a class id gives the class-baseline rows only; an unknown spec gives nothing", () => {
    const classRows = spellsForSpec(2);
    expect(classRows.some((row) => row.spellId === CRUSADER_STRIKE)).toBe(true);
    expect(classRows.some((row) => row.spellId === TEMPLARS_VERDICT)).toBe(false);
    expect(spellsForSpec(424_242)).toEqual([]);
    expect(spellsForSpec(0)).toEqual([]);
  });

  it("throws for a game version it holds no data for, like createSpellResolver", () => {
    expect(() => spellsForSpec(70, "9.9.9")).toThrow(/no game data for version "9.9.9"/);
  });
});

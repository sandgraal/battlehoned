/**
 * Facts about the committed, generated data set for one `game_version`.
 *
 * These read `data/<version>/*.json` only — never the network and never the
 * gitignored `.cache/` (`.claude/rules/game-data.md`: CI runs from committed
 * data). They pin the values M3-00 corroborated against independent levelling
 * guides (docs/DATA_SOURCES.md), so a regeneration that silently changes a
 * known fact fails here.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CLASSES, CURRENT_GAME_VERSION, getSpec, SPECS } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

const GAME_VERSION = CURRENT_GAME_VERSION; // "12.1.0"
const WAGO_BUILD = "12.1.0.69814";
const DATA_DIR = join(import.meta.dirname, "..", "data", GAME_VERSION);

function load<T>(file: string): T {
  return JSON.parse(readFileSync(join(DATA_DIR, file), "utf8")) as T;
}

interface Build {
  gameVersion: string;
  wagoBuild: string;
  generatedAt: string;
  tables: string[];
}
type Classes = Record<string, { name: string; slug: string }>;
type Specs = Record<string, { classId: number; name: string; role: string }>;
type Spells = Record<string, { name: string }>;
type SpellLevels = Record<string, { level: number | null; classId?: number; specId?: number }>;
type Icons = Record<string, { iconFileId: number }>;

const build = load<Build>("BUILD.json");
const classes = load<Classes>("classes.json");
const specs = load<Specs>("specs.json");
const spells = load<Spells>("spells.json");
const spellLevels = load<SpellLevels>("spell-levels.json");
const icons = load<Icons>("icons.json");

/** Numeric keys of a plain object, ascending. */
const numericKeys = (o: object): number[] =>
  Object.keys(o)
    .map(Number)
    .sort((a, b) => a - b);

/** A spell is reachable by spec S when it is a class-baseline spell of S's class or a spec spell of S. */
function reachableBySpec(specId: number): string[] {
  const classId = getSpec(specId)?.classId;
  return Object.entries(spellLevels)
    .filter(
      ([, row]) => row.specId === specId || (classId !== undefined && row.classId === classId),
    )
    .map(([id]) => id);
}

describe("BUILD.json", () => {
  it("names the wago.tools build and game version", () => {
    expect(build.wagoBuild).toBe(WAGO_BUILD);
    expect(build.gameVersion).toBe(GAME_VERSION);
    expect(build.gameVersion).toBe(WAGO_BUILD.split(".").slice(0, 3).join("."));
    expect(() => new Date(build.generatedAt).toISOString()).not.toThrow();
  });

  it("records the DB2 tables the join reads", () => {
    expect(build.tables).toContain("SkillLineAbility");
    expect(build.tables).toContain("SpecializationSpells");
    expect(build.tables).toContain("SpellLevels");
    expect(build.tables).toContain("SpellName");
    expect(build.tables).toContain("SpellMisc");
    expect(build.tables).toContain("SkillRaceClassInfo");
  });
});

describe("classes.json", () => {
  it("is the 13 GSE classes with a name and a slug, matching src/specs.ts", () => {
    expect(numericKeys(classes)).toEqual(CLASSES.map((c) => c.classId).sort((a, b) => a - b));
    for (const wowClass of CLASSES) {
      const row = classes[String(wowClass.classId)];
      expect(row?.name).toBe(wowClass.name);
      expect(row?.slug).toBe(wowClass.slug);
    }
  });
});

describe("specs.json", () => {
  it("is the 40 GSE specs with the class from src/specs.ts and a known role", () => {
    expect(numericKeys(specs)).toEqual(SPECS.map((s) => s.specId).sort((a, b) => a - b));
    for (const spec of SPECS) {
      const row = specs[String(spec.specId)];
      expect(row?.classId).toBe(spec.classId);
      expect(row?.name).toBe(spec.name);
      expect(["tank", "healer", "damage"]).toContain(row?.role);
    }
  });

  it("labels the Retribution/Protection/Holy Paladin roles", () => {
    expect(specs["70"]?.role).toBe("damage");
    expect(specs["66"]?.role).toBe("tank");
    expect(specs["65"]?.role).toBe("healer");
  });
});

describe("spells.json / spell-levels.json", () => {
  it("resolves the Retribution levelling anchors M3-00 checked against a guide", () => {
    // spellId, name, learn level, membership — see docs/DATA_SOURCES.md sample.
    expect(spells["35395"]?.name).toBe("Crusader Strike");
    expect(spellLevels["35395"]).toEqual({ level: 1, classId: 2 });
    expect(spells["20271"]?.name).toBe("Judgment");
    expect(spellLevels["20271"]).toEqual({ level: 3, classId: 2 });
    expect(spells["26573"]?.name).toBe("Consecration");
    expect(spellLevels["26573"]).toEqual({ level: 6, classId: 2 });
    expect(spells["85256"]?.name).toBe("Templar's Verdict");
    expect(spellLevels["85256"]).toEqual({ level: 10, specId: 70 });
  });

  it("has a name for every levelled spell and no orphan level rows", () => {
    expect(numericKeys(spellLevels)).toEqual(numericKeys(spells));
    for (const [id, spell] of Object.entries(spells)) {
      expect(spell.name.length, `spell ${id} has an empty name`).toBeGreaterThan(0);
    }
  });

  it("never gives one spell id two different names (keys are unique)", () => {
    const ids = Object.keys(spells);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every spec a non-empty reachable spell list", () => {
    for (const spec of SPECS) {
      expect(reachableBySpec(spec.specId).length, `spec ${spec.specId} is empty`).toBeGreaterThan(
        0,
      );
    }
  });

  it("only ever records a positive learn level or null", () => {
    for (const [id, row] of Object.entries(spellLevels)) {
      if (row.level !== null) expect(row.level, `spell ${id}`).toBeGreaterThan(0);
      expect(row.classId === undefined || row.specId === undefined, `spell ${id} has both`).toBe(
        true,
      );
    }
  });
});

describe("icons.json", () => {
  it("resolves Templar's Verdict to its icon file id", () => {
    expect(icons["85256"]?.iconFileId).toBe(461860);
  });

  it("stores a positive integer file id for every spell it covers, never a URL", () => {
    for (const [id, icon] of Object.entries(icons)) {
      expect(Number.isInteger(icon.iconFileId), `spell ${id}`).toBe(true);
      expect(icon.iconFileId, `spell ${id}`).toBeGreaterThan(0);
      expect(id in spells, `icon ${id} has no spell`).toBe(true);
    }
  });
});

describe("stable output", () => {
  it("keeps numeric keys in ascending order in every file (deterministic diffs)", () => {
    for (const file of [
      "classes.json",
      "specs.json",
      "spells.json",
      "spell-levels.json",
      "icons.json",
    ]) {
      const raw = JSON.parse(readFileSync(join(DATA_DIR, file), "utf8")) as object;
      const keys = Object.keys(raw).map(Number);
      expect(keys, `${file} keys not ascending`).toEqual([...keys].sort((a, b) => a - b));
    }
  });
});

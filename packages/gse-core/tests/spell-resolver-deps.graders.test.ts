import { describe, expect, it } from "vitest";

import {
  contentHash,
  createInMemorySpellResolver,
  scanDependencies,
  type DependencyScan,
  type GseBlock,
  type Sequence,
  type SpellRecord,
  type Variable,
} from "../src/index";

/**
 * M1-07T — graders for `translate/SpellResolver`, `scanDependencies` and
 * `contentHash`. The implementer flips each `it.fails(` to `it(` as it lands.
 *
 * All three entry points throw `NotImplementedError("M1-07")` today, so every
 * grader here fails for that reason until it is filled in; `it.fails` reports
 * them as passing meanwhile and turns red the moment a body starts to satisfy
 * a grader before it is flipped.
 *
 * Nothing here is a wire-format claim, so nothing needs a fixture:
 * - the dependency-scanner patterns are the Lua patterns in
 *   `docs/GSE_FORMAT.md` §4.1 (`Utils.lua:982-1027`), transcribed by hand and
 *   exercised on text placed in the field the doc names for each pattern;
 * - `contentHash` is a hash of the *model's* canonical CBOR, an internal
 *   identity, so its stability is proven on models built here.
 * The one real fixture (`sequence_62_3307_12.1.0_synthetic.gse3`, edge cases
 * `variable-ref, dependencies`) needs `decode()` (M1-03), which is not on this
 * branch; re-validating the scanner against it once M1-03 lands is a
 * follow-up, noted in the M1-07T report.
 */

// --- helpers ---------------------------------------------------------------

/** A macro Action block carrying `text` as its macrotext. */
const macro = (text: string): GseBlock => ({ Type: "Action", type: "macro", macrotext: text });

/** An If block whose compile-time `Variable` expression is `expr`. */
const ifVar = (expr: string): GseBlock => ({ Type: "If", Variable: expr, 1: [] });

/** An Embed block naming `sequence`. */
const embed = (sequence: string): GseBlock => ({ Type: "Embed", Sequence: sequence });

/** A minimal Sequence whose default version's `Actions` are `blocks`. */
const sequenceOf = (blocks: GseBlock[]): Sequence => ({
  MetaData: { Name: "Grader" },
  Versions: { "1": { Actions: blocks, Label: "Default" } },
});

/** A minimal Variable whose `funct` body is `body`. */
const variableOf = (body: string): Variable => ({
  objectType: "VARIABLE",
  name: "GraderVar",
  funct: body,
});

const emptyBuckets: DependencyScan = { Variables: [], Sequences: [], Macros: [] };

const ALL_BUCKETS: (keyof DependencyScan)[] = ["Variables", "Sequences", "Macros"];

/** The buckets a single-pattern scan must leave empty. */
const others = (bucket: keyof DependencyScan): (keyof DependencyScan)[] =>
  ALL_BUCKETS.filter((b) => b !== bucket);

// --- scanDependencies: the three §4.1 patterns + Embed ---------------------

describe("scanDependencies — the three GSE patterns and Embed (docs/GSE_FORMAT.md §4.1)", () => {
  const cases: {
    label: string;
    input: GseBlock[];
    bucket: keyof DependencyScan;
    name: string;
  }[] = [
    // Pattern 1: GSE%.V%[["'](.-)["']%] — bracket access, double and single quote.
    {
      label: 'pattern 1 GSE.V["…"]',
      input: [macro('=GSE.V["AlphaVar"]')],
      bucket: "Variables",
      name: "AlphaVar",
    },
    {
      label: "pattern 1 GSE.V['…']",
      input: [macro("=GSE.V['BetaVar']")],
      bucket: "Variables",
      name: "BetaVar",
    },
    // Pattern 2: GSE%.V%.([%w_]+)%s*%( — dot call, tolerating whitespace before "(".
    {
      label: "pattern 2 GSE.V.Name()",
      input: [ifVar("=GSE.V.GammaVar()")],
      bucket: "Variables",
      name: "GammaVar",
    },
    {
      label: "pattern 2 GSE.V.Name ()",
      input: [macro("=GSE.V.DeltaVar ()")],
      bucket: "Variables",
      name: "DeltaVar",
    },
    {
      label: "pattern 2 underscore name",
      input: [macro("=GSE.V.epsilon_var()")],
      bucket: "Variables",
      name: "epsilon_var",
    },
    // Pattern 3: GetMacro%a*%s*%(%s*["']([^"']+)["'] — GetMacro-family with a quoted name.
    {
      label: 'pattern 3 GetMacro("…")',
      input: [macro('/run GetMacro("ZetaMacro")')],
      bucket: "Macros",
      name: "ZetaMacro",
    },
    {
      label: 'pattern 3 GetMacroIndex("…")',
      input: [macro('/run GetMacroIndex("EtaMacro")')],
      bucket: "Macros",
      name: "EtaMacro",
    },
    {
      label: "pattern 3 GetMacroInfo('…')",
      input: [macro("/run GetMacroInfo('ThetaMacro')")],
      bucket: "Macros",
      name: "ThetaMacro",
    },
    // Embed: registers Dependencies.Sequences.
    {
      label: "Embed block",
      input: [embed("IotaSequence")],
      bucket: "Sequences",
      name: "IotaSequence",
    },
  ];

  it.each(cases)("$label routes only to $bucket (M1-07)", ({ input, bucket, name }) => {
    const scan = scanDependencies(input);
    expect(scan[bucket]).toContain(name);
    for (const other of others(bucket)) {
      expect(scan[other]).toEqual([]);
    }
  });

  const negatives: { label: string; input: GseBlock[] }[] = [
    { label: "plain /cast id — no reference", input: [macro("/cast 34026")] },
    { label: "GSE.V bracket without quotes", input: [macro("=GSE.V[myindex]")] },
    { label: "wrong prefix GSE.Variables.Foo()", input: [macro("=GSE.Variables.Foo()")] },
    { label: "GetSpellInfo, not GetMacro", input: [macro('/run GetSpellInfo("Fireball")')] },
  ];

  it.each(negatives)("$label matches no pattern (M1-07)", ({ input }) => {
    expect(scanDependencies(input)).toEqual(emptyBuckets);
  });

  it("an empty Actions array yields all-empty buckets (M1-07)", () => {
    expect(scanDependencies([])).toEqual(emptyBuckets);
  });

  it("each bucket is sorted and deduplicated (M1-07)", () => {
    const scan = scanDependencies([
      macro("=GSE.V.Zeta()"),
      macro("=GSE.V.Alpha()"),
      macro("=GSE.V.Zeta()"),
      macro('=GSE.V["Mu"]'),
    ]);
    expect(scan.Variables).toEqual(["Alpha", "Mu", "Zeta"]);
  });

  it("all three buckets fill from one Actions array (M1-07)", () => {
    const scan = scanDependencies([
      macro('=GSE.V["NuVar"]'),
      macro('/run GetMacroIndex("XiMacro")'),
      embed("OmicronSequence"),
    ]);
    expect(scan.Variables).toEqual(["NuVar"]);
    expect(scan.Macros).toEqual(["XiMacro"]);
    expect(scan.Sequences).toEqual(["OmicronSequence"]);
  });

  it("scans a whole Sequence model, not only a block array (M1-07)", () => {
    const scan = scanDependencies(sequenceOf([macro('=GSE.V["RhoVar"]'), embed("SigmaSequence")]));
    expect(scan.Variables).toContain("RhoVar");
    expect(scan.Sequences).toContain("SigmaSequence");
  });

  it("scans a Variable's funct for variable references (M1-07)", () => {
    const scan = scanDependencies(variableOf('function()\n  return GSE.V["TauVar"]()\nend'));
    expect(scan.Variables).toContain("TauVar");
  });
});

// --- contentHash: stable across key order ----------------------------------

describe("contentHash — sha256 of canonical CBOR, stable across key order (M1-07)", () => {
  it("returns a 64-char lowercase hex sha256 digest (M1-07)", () => {
    expect(contentHash(sequenceOf([macro("/cast 133")]))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("MetaData key insertion order does not change the hash (M1-07)", () => {
    const a: Sequence = {
      MetaData: { Name: "Same", Author: "Me@Realm", SpecID: 62 },
      Versions: { "1": { Actions: [macro("/cast 133")], Label: "Default" } },
    };
    const b: Sequence = {
      MetaData: { SpecID: 62, Author: "Me@Realm", Name: "Same" },
      Versions: { "1": { Actions: [macro("/cast 133")], Label: "Default" } },
    };
    expect(contentHash(a)).toBe(contentHash(b));
  });

  it("nested Version key insertion order does not change the hash (M1-07)", () => {
    const a: Sequence = {
      MetaData: { Name: "Same" },
      Versions: {
        "1": { Actions: [macro("/cast 133")], Label: "Default", StepFunction: "Priority" },
      },
    };
    const b: Sequence = {
      MetaData: { Name: "Same" },
      Versions: {
        "1": { StepFunction: "Priority", Label: "Default", Actions: [macro("/cast 133")] },
      },
    };
    expect(contentHash(a)).toBe(contentHash(b));
  });

  it("integer Versions key insertion order does not change the hash (M1-07)", () => {
    const a: Sequence = {
      MetaData: { Name: "Same" },
      Versions: {
        "1": { Label: "one" },
        "3": { Label: "three" },
        "10": { Label: "ten" },
      },
    };
    const b: Sequence = {
      MetaData: { Name: "Same" },
      Versions: {
        "10": { Label: "ten" },
        "3": { Label: "three" },
        "1": { Label: "one" },
      },
    };
    expect(contentHash(a)).toBe(contentHash(b));
  });

  it("a changed body changes the hash — positive control (M1-07)", () => {
    const base = sequenceOf([macro("/cast 133")]);
    const changed = sequenceOf([macro("/cast 116")]);
    expect(contentHash(changed)).not.toBe(contentHash(base));
  });

  it("a changed MetaData value changes the hash — positive control (M1-07)", () => {
    const base: Sequence = { MetaData: { Name: "A", SpecID: 62 }, Versions: { "1": {} } };
    const changed: Sequence = { MetaData: { Name: "A", SpecID: 63 }, Versions: { "1": {} } };
    expect(contentHash(changed)).not.toBe(contentHash(base));
  });
});

// --- SpellResolver contract against the in-memory implementation -----------

describe("SpellResolver — id ↔ name ↔ icon and knownAt (M1-07)", () => {
  // Realistic Mage spells (spec ids 62 Arcane, 63 Fire, 64 Frost — §5).
  const SPELLS: SpellRecord[] = [
    { id: 133, name: "Fireball", icon: 135812, learnedAt: { 63: 1, 62: 3 } },
    { id: 116, name: "Frostbolt", icon: 135846, learnedAt: { 64: 1 } },
    { id: 30451, name: "Arcane Blast", icon: 135735, learnedAt: { 62: 10 } },
  ];

  /** Membership without committing to Set vs array as the knownAt container. */
  const has = (known: Iterable<number>, id: number): boolean => [...known].includes(id);

  it.each(SPELLS)("resolves id/name/icon for $name (M1-07)", (spell) => {
    const r = createInMemorySpellResolver(SPELLS);
    expect(r.nameOf(spell.id)).toBe(spell.name);
    expect(r.idOf(spell.name)).toBe(spell.id);
    expect(r.iconOf(spell.id)).toBe(spell.icon);
  });

  it("nameOf/idOf are inverse for a known spell (M1-07)", () => {
    const r = createInMemorySpellResolver(SPELLS);
    expect(r.idOf(r.nameOf(133) as string)).toBe(133);
    expect(r.nameOf(r.idOf("Frostbolt") as number)).toBe("Frostbolt");
  });

  it("unknown lookups return undefined, never a throw or a guess (M1-07)", () => {
    const r = createInMemorySpellResolver(SPELLS);
    expect(r.nameOf(999999)).toBeUndefined();
    expect(r.idOf("Not A Spell")).toBeUndefined();
    expect(r.iconOf(999999)).toBeUndefined();
  });

  it("knownAt includes a spell only at or above its learn level (M1-07)", () => {
    const r = createInMemorySpellResolver(SPELLS);
    // Fireball is learned by Arcane (62) at level 3.
    expect(has(r.knownAt(62, 3), 133)).toBe(true);
    expect(has(r.knownAt(62, 2), 133)).toBe(false);
    // Arcane Blast (62) at 10; not yet at 9.
    expect(has(r.knownAt(62, 10), 30451)).toBe(true);
    expect(has(r.knownAt(62, 9), 30451)).toBe(false);
  });

  it("knownAt is scoped to the spec — Frost does not know Fireball (M1-07)", () => {
    const r = createInMemorySpellResolver(SPELLS);
    // Fireball has no entry for Frost (64), so it is never known there.
    expect(has(r.knownAt(64, 60), 133)).toBe(false);
    // Frostbolt is learned by Frost (64) at level 1.
    expect(has(r.knownAt(64, 1), 116)).toBe(true);
  });
});

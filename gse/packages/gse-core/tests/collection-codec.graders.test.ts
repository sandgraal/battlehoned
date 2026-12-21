import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  buildCollection,
  decode,
  encode,
  ProtectedContentError,
  validate,
  type Collection,
  type Macro,
  type Sequence,
  type Variable,
} from "../src/index";
import {
  asMap,
  cborOfExport,
  type CborNode,
  keyText,
  mapGet,
  mapGetInteger,
  writeCbor,
} from "./helpers/cbor-walk";
import {
  cborOf,
  exampleSequence,
  exampleTable,
  exampleTree,
  EXAMPLE_FILE,
  exportOfCbor,
  FIXTURE_DIR,
  type FixtureRow,
  integerKeysOf,
  RawCbor,
  readFixture,
  readFixtureIndex,
  thrown,
} from "./helpers/gse3-inputs";

/**
 * Graders for the Collection codec and `scripts/inspect.ts` — ticket M1-08.
 * The implementer flips each `it.fails(` to `it(`; `it(` tests labelled
 * "control" pass today and pin what M1-03 already does.
 *
 * Expectations come from `docs/GSE_FORMAT.md` §3 and §1.3, cited to
 * `GSE_GUI/Export.lua:456-520, 555-580` (what the export window assembles) and
 * `GSE_Utils/Utils.lua:490-521, 1084-1114` (what the import does with a
 * payload) at commit `81c48f17`, never from an implementation.
 *
 * Evidence: the corpus has no collection fixture (M0-04 gap, reported). Every
 * collection input here is **synthetic, hand-built**: the §1.4 fixture's table
 * (itself synthetic) wrapped in a `{type="COLLECTION", payload}` envelope with
 * the reference CBOR writer, or a model assembled from that table. None proves
 * a wire-format claim on its own; the index-driven round-trip grader below
 * picks up real captures the moment they are indexed.
 *
 * Byte-level claims are read with Node zlib/Base64 and the reference reader in
 * `tests/helpers/cbor-walk.ts`, not with the codec under test.
 */

const INDEX = readFixtureIndex();
const PACKAGE_DIR = join(dirname(fileURLToPath(import.meta.url)), "..");
/** `wow_version` of the only fixture; the validator needs a game version. */
const GAME_VERSION = "12.1.0";

/** Synthetic: `!GSE3!` + Base64 + Node raw DEFLATE of the reference writer's CBOR for `value`. */
const exportOf = (value: unknown): string => exportOfCbor(writeCbor(cborOf(value)));
/** Synthetic: a `{type="COLLECTION", payload=…}` envelope (§1.3, §3). */
const collectionExport = (payload: unknown): string => exportOf({ type: "COLLECTION", payload });

/** The fixture's sequence table as a CBOR node (integer keys intact), optionally without `MetaData.Name` or `MetaData`. */
function fixtureTableNode(strip: "nothing" | "MetaData.Name" | "MetaData" = "nothing"): CborNode {
  const table = exampleTable(exampleTree());
  const entries = asMap(table, "sequence table");
  if (strip === "MetaData") {
    return { major: 5, entries: entries.filter(([k]) => keyText(k) !== "MetaData") };
  }
  if (strip === "MetaData.Name") {
    const meta = mapGet(table, "MetaData");
    const kept = asMap(meta, "MetaData").filter(([k]) => keyText(k) !== "Name");
    return {
      major: 5,
      entries: entries.map(([k, v]): [CborNode, CborNode] =>
        keyText(k) === "MetaData" ? [k, { major: 5, entries: kept }] : [k, v],
      ),
    };
  }
  return table;
}

const payloadOf = (encoded: string): CborNode => mapGet(cborOfExport(encoded), "payload");
const memberOf = (encoded: string, group: string, name: string): CborNode =>
  mapGet(mapGet(payloadOf(encoded), group), name, `payload.${group}.${name}`);

const variable = (funct: string, extra: Partial<Variable> = {}): Variable => ({
  funct,
  comments: "",
  Author: "Fixture@Realm",
  ...extra,
});
const macro = (text: string, extra: Partial<Macro> = {}): Macro => ({
  text,
  icon: 134400,
  ...extra,
});

/** A fresh fixture sequence whose only variable reference is the If block's `=GSE.V["Burst"]()`. */
const fixtureSequence = (): Sequence => exampleSequence();

const collection = (payload: Record<string, unknown>): Collection =>
  payload as unknown as Collection;

/**
 * Fields the encoder owns on export (ADR-0004, §3): outside round-trip
 * equality. Everything else must survive untouched.
 */
function withoutExportManaged(value: unknown): unknown {
  const copy = structuredClone(value);
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    if (node && typeof node === "object") {
      const record = node as Record<string, unknown>;
      const meta = record["MetaData"];
      if (meta && typeof meta === "object") {
        for (const key of ["Checksum", "Dependencies", "GSEVersion"]) {
          delete (meta as Record<string, unknown>)[key];
        }
      }
      if (typeof record["funct"] === "string") delete record["Dependencies"];
      Object.values(record).forEach(visit);
    }
  };
  visit(copy);
  return copy;
}

// ---------------------------------------------------------------------------

describe("collection codec — every indexed collection fixture round-trips", () => {
  const rows = INDEX.filter((row) => row.kind === "collection");

  if (rows.length === 0) {
    // The acceptance criterion is "collection fixture round-trips". Until
    // M0-04 lands a real capture there is nothing to grade it against; this
    // placeholder keeps the gap visible instead of silently vacuous.
    it.fails("the corpus holds at least one collection fixture — M0-04 gap (M1-08)", () => {
      expect(rows.length, "fixtures/README.md indexes no kind=collection row").toBeGreaterThan(0);
    });
  }

  if (rows.length > 0) {
    it.each(rows)(
      "$file ($consent) decodes, re-encodes with §3 shapes and decodes to structural equality (M1-08)",
      (row: FixtureRow) => {
        const first = decode(readFixture(row.file));
        expect(first.kind).toBe("collection");

        const reencoded = encode("collection", first.value);
        expect(reencoded.startsWith("!GSE3!+")).toBe(false);
        const payload = payloadOf(reencoded);
        expect(mapGet(payload, "ElementCount").major).toBe(0);
        for (const group of ["Sequences", "Variables", "Macros"]) {
          const members = asMap(payload, group).find(([k]) => keyText(k) === group)?.[1];
          if (members === undefined) continue;
          for (const [name, member] of asMap(members, group)) {
            expect(member.major, `${group}.${keyText(name)} is a raw table`).toBe(5);
            if (group === "Sequences") {
              const versions = mapGet(member, "Versions", `${group}.${keyText(name)}`);
              integerKeysOf(versions, `${group}.${keyText(name)}.Versions`);
              for (const [, version] of asMap(versions, "Versions")) {
                expect(mapGet(version, "Actions").major).toBe(4);
              }
            }
          }
        }

        const second = decode(reencoded);
        expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
        expect(decode(encode("collection", second.value))).toEqual(second);
      },
    );
  }

  it("control: a synthetic one-sequence collection round-trips through decode → encode → decode (M1-03)", () => {
    // Synthetic, hand-built: the fixture table under payload.Sequences.DemoArcane.
    const input = collectionExport({
      Sequences: { DemoArcane: new RawCbor(fixtureTableNode()) },
      ElementCount: 1,
    });
    const first = decode(input);
    expect(first.kind).toBe("collection");
    const second = decode(encode("collection", first.value));
    expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
  });
});

describe("collection codec — ElementCount is the member count (Export.lua:456-580)", () => {
  // GSE's export window starts at 0 and adds one per ticked sequence, macro or
  // variable (and per auto-included variable). Our encoder owns the field the
  // way it owns GSEVersion: emitted as an unsigned integer equal to the number
  // of members across the three groups, whatever the model carried.
  it.each<[string, number, () => Collection]>([
    [
      "one sequence and no ElementCount",
      1,
      () => collection({ Sequences: { A: fixtureSequence() } }),
    ],
    [
      "two sequences, a variable and a macro with a stale ElementCount of 99",
      4,
      () =>
        collection({
          Sequences: { A: fixtureSequence(), B: fixtureSequence() },
          Variables: { V: variable("function() return true end") },
          Macros: { M: macro("/cast 133") },
          ElementCount: 99,
        }),
    ],
    [
      "one variable with a stale ElementCount of 0",
      1,
      () => collection({ Variables: { V: variable("function() return 1 end") }, ElementCount: 0 }),
    ],
  ])("encodes %s with ElementCount %i on the wire as CBOR major 0 (M1-08)", (_label, n, build) => {
    const encoded = encode("collection", build());
    expect(mapGet(payloadOf(encoded), "ElementCount")).toEqual({ major: 0, value: n });
    expect((decode(encoded).value as Collection).ElementCount).toBe(n);
  });

  it("control: decode keeps the ElementCount the wire carried, even when it does not match (M1-03)", () => {
    // Synthetic, hand-built. GSE's import never reads ElementCount
    // (Utils.lua:490-521), so decode is lossless about it.
    const input = collectionExport({
      Sequences: { DemoArcane: new RawCbor(fixtureTableNode()) },
      ElementCount: 7,
    });
    expect((decode(input).value as Collection).ElementCount).toBe(7);
  });
});

describe("collection codec — member names come from the key (§3)", () => {
  // Export.lua:468 `decoded.name = key` (variables), :577-579
  // `objectType = "MACRO"; name = key` (macros): the key wins over whatever the
  // stored object carried. A sequence member is the stored table, whose
  // MetaData.Name is the key; when a model lacks it, the key fills it.
  it("encode stamps name = key on Variable members, replacing a stale name (M1-08)", () => {
    const encoded = encode(
      "collection",
      collection({
        Variables: {
          Alpha: variable("function() return true end", { name: "Stale" }),
          Beta: variable("function() return false end"),
        },
      }),
    );
    expect(keyText(mapGet(memberOf(encoded, "Variables", "Alpha"), "name"))).toBe("Alpha");
    expect(keyText(mapGet(memberOf(encoded, "Variables", "Beta"), "name"))).toBe("Beta");
    const decoded = decode(encoded).value as Collection;
    expect(decoded.Variables?.["Alpha"]?.name).toBe("Alpha");
    expect(decoded.Variables?.["Beta"]?.name).toBe("Beta");
  });

  it("encode stamps objectType = MACRO and name = key on Macro members (M1-08)", () => {
    const encoded = encode(
      "collection",
      collection({
        Macros: {
          Burst: macro("/cast 133", { name: "Stale", category: "p" }),
          Opener: macro("/cast 116"),
        },
      }),
    );
    for (const name of ["Burst", "Opener"]) {
      const member = memberOf(encoded, "Macros", name);
      expect(keyText(mapGet(member, "name", name))).toBe(name);
      expect(keyText(mapGet(member, "objectType", name))).toBe("MACRO");
    }
    // Positive control: what the model carried beside the stamped fields survives.
    expect(keyText(mapGet(memberOf(encoded, "Macros", "Burst"), "category"))).toBe("p");
    const decoded = decode(encoded).value as Collection;
    expect(decoded.Macros?.["Burst"]).toMatchObject({ name: "Burst", objectType: "MACRO" });
  });

  it("encode fills a missing MetaData.Name from the key on Sequence members (M1-08)", () => {
    const unnamed = fixtureSequence();
    delete unnamed.MetaData.Name;
    const encoded = encode(
      "collection",
      collection({ Sequences: { Filled: unnamed, DemoArcane: fixtureSequence() } }),
    );
    expect(
      keyText(mapGet(mapGet(memberOf(encoded, "Sequences", "Filled"), "MetaData"), "Name")),
    ).toBe("Filled");
    // Positive control: a present name equal to its key is untouched.
    expect(
      keyText(mapGet(mapGet(memberOf(encoded, "Sequences", "DemoArcane"), "MetaData"), "Name")),
    ).toBe("DemoArcane");
    const decoded = decode(encoded).value as Collection;
    expect(decoded.Sequences?.["Filled"]?.MetaData.Name).toBe("Filled");
  });

  // Utils.lua:497-521: on import the key becomes `name` / `MetaData.Name`
  // only when the member does not already carry one.
  it.each<[string, string, () => unknown, (member: unknown) => string | undefined]>([
    [
      "Sequences",
      "a table whose MetaData has no Name",
      () => new RawCbor(fixtureTableNode("MetaData.Name")),
      (member) => (member as Sequence).MetaData.Name,
    ],
    [
      "Sequences",
      "a table with no MetaData at all",
      () => new RawCbor(fixtureTableNode("MetaData")),
      (member) => (member as Sequence).MetaData.Name,
    ],
    [
      "Variables",
      "a variable table with no name",
      () => ({ funct: "function() return true end", comments: "" }),
      (member) => (member as Variable).name,
    ],
    [
      "Macros",
      "a macro table with no name",
      () => ({ text: "/cast 133", icon: 134400 }),
      (member) => (member as Macro).name,
    ],
  ])(
    "decode names a %s member from its key when it carries %s (M1-08)",
    (group, _label, build, nameOf) => {
      // Synthetic, hand-built: {type="COLLECTION", payload={[group]={Keyed=member}, ElementCount=1}}.
      const decoded = decode(collectionExport({ [group]: { Keyed: build() }, ElementCount: 1 }));
      expect(decoded.kind).toBe("collection");
      const members = (decoded.value as Record<string, Record<string, unknown>>)[group];
      expect(nameOf(members?.["Keyed"])).toBe("Keyed");
    },
  );

  it("control: decode keeps a member's own name when it has one (M1-03)", () => {
    // Synthetic, hand-built. `if not v.name then v.name = name end`.
    const decoded = decode(
      collectionExport({
        Variables: { Keyed: { funct: "function() return true end", name: "Kept" } },
        Macros: { Keyed: { text: "/cast 133", name: "Kept" } },
        Sequences: { DemoArcane: new RawCbor(fixtureTableNode()) },
        ElementCount: 3,
      }),
    );
    const value = decoded.value as Collection;
    expect(value.Variables?.["Keyed"]?.name).toBe("Kept");
    expect(value.Macros?.["Keyed"]?.name).toBe("Kept");
    expect(value.Sequences?.["DemoArcane"]?.MetaData.Name).toBe("DemoArcane");
  });
});

describe("collection codec — buildCollection auto-includes transitive variables (Export.lua:471-520)", () => {
  // The fixture's If block reads `=GSE.V["Burst"]()`. A store with a chain
  // Burst → Inner → Deep and an unrelated Unused: GSE.GetTransitiveVariableDeps
  // walks the chain and adds every variable that exists, once.
  const store: Record<string, Variable> = {
    Burst: variable("function()\n  return GSE.V.Inner()\nend"),
    Inner: variable('function()\n  return GSE.V["Deep"]()\nend'),
    Deep: variable("function() return true end"),
    Unused: variable("function() return false end"),
  };
  const resolveVariable = (name: string): Variable | undefined => store[name];

  it("includes the dependency chain of a selected sequence, reports it, and counts it (M1-08)", () => {
    const built = buildCollection(
      { Sequences: { DemoArcane: fixtureSequence() } },
      { resolveVariable },
    );
    expect(Object.keys(built.collection.Variables ?? {}).sort()).toEqual([
      "Burst",
      "Deep",
      "Inner",
    ]);
    expect(built.collection.Variables?.["Deep"]?.funct).toBe(store["Deep"]?.funct);
    expect(Object.keys(built.collection.Sequences ?? {})).toEqual(["DemoArcane"]);
    expect(built.collection.Macros ?? {}).toEqual({});
    expect(built.included).toEqual(["Burst", "Deep", "Inner"]);
    expect(built.missing).toEqual([]);
    expect(built.collection.ElementCount).toBe(4);
  });

  it("terminates on a dependency cycle and includes each variable once (M1-08)", () => {
    const cyclic: Record<string, Variable> = {
      Burst: variable("function() return GSE.V.Loop() end"),
      Loop: variable("function() return GSE.V.Burst() end"),
    };
    const built = buildCollection(
      { Sequences: { DemoArcane: fixtureSequence() } },
      { resolveVariable: (name) => cyclic[name] },
    );
    expect(Object.keys(built.collection.Variables ?? {}).sort()).toEqual(["Burst", "Loop"]);
    expect(built.included).toEqual(["Burst", "Loop"]);
    expect(built.collection.ElementCount).toBe(3);
  });

  it("reports a variable that cannot be resolved as missing without failing the export (M1-08)", () => {
    // GSE prints "depends on variable(s) that do not exist" and exports anyway.
    const built = buildCollection(
      { Sequences: { DemoArcane: fixtureSequence() } },
      { resolveVariable: () => undefined },
    );
    expect(built.missing).toEqual(["Burst"]);
    expect(built.included).toEqual([]);
    expect(built.collection.Variables ?? {}).not.toHaveProperty("Burst");
    expect(built.collection.ElementCount).toBe(1);
  });

  it("does not add or count a dependency the player already selected (M1-08)", () => {
    // `if not exportTable["Variables"][vname]` — a ticked variable is not re-added.
    const built = buildCollection(
      {
        Sequences: { DemoArcane: fixtureSequence() },
        Variables: { Burst: variable("function() return true end", { comments: "mine" }) },
      },
      { resolveVariable },
    );
    expect(built.collection.Variables?.["Burst"]?.comments).toBe("mine");
    expect(built.included).toEqual([]);
    expect(built.collection.ElementCount).toBe(2);
  });

  it("does not auto-include an embedded sequence — GSE only hints at it (M1-08)", () => {
    const embedding = fixtureSequence();
    embedding.Versions["1"]!.Actions = [{ Type: "Embed", Sequence: "Other" }];
    const built = buildCollection({ Sequences: { Outer: embedding } }, { resolveVariable });
    expect(Object.keys(built.collection.Sequences ?? {})).toEqual(["Outer"]);
    expect(built.collection.ElementCount).toBe(1);
    expect(built.missing).toEqual([]);
  });

  it("the built collection encodes, decodes with every member, and passes the validator (M1-08)", () => {
    const built = buildCollection(
      { Sequences: { DemoArcane: fixtureSequence() } },
      { resolveVariable },
    );
    const encoded = encode("collection", built.collection);
    expect(encoded.startsWith("!GSE3!")).toBe(true);
    expect(mapGet(payloadOf(encoded), "ElementCount")).toEqual({ major: 0, value: 4 });
    for (const name of ["Burst", "Inner", "Deep"]) {
      const member = memberOf(encoded, "Variables", name);
      expect(member.major, `Variables.${name} is a raw table`).toBe(5);
      expect(keyText(mapGet(member, "funct", name))).toBe(store[name]?.funct);
    }
    const versions = mapGet(memberOf(encoded, "Sequences", "DemoArcane"), "Versions");
    expect(integerKeysOf(versions, "Sequences.DemoArcane.Versions")).toEqual([1]);
    expect(mapGet(mapGetInteger(versions, 1, "Versions"), "Actions").major).toBe(4);

    const decoded = decode(encoded);
    expect(decoded.kind).toBe("collection");
    const value = decoded.value as Collection;
    expect(Object.keys(value.Variables ?? {}).sort()).toEqual(["Burst", "Deep", "Inner"]);
    expect(value.Sequences?.["DemoArcane"]?.MetaData.Name).toBe("DemoArcane");
    const report = validate(value, { gameVersion: GAME_VERSION, source: "editor" });
    expect(report.errors).toEqual([]);
  });
});

describe("collection codec — buildCollection refuses protected members", () => {
  // Export.lua ships a protected variable as its `!GSE3!+` string; we never
  // carry one (AGENTS.md "Do not emit !GSE3!+", .claude/rules/fixtures.md).
  it.each<[string, () => void]>([
    [
      "a resolved dependency marked noExport",
      () =>
        buildCollection(
          { Sequences: { DemoArcane: fixtureSequence() } },
          {
            resolveVariable: (name) =>
              name === "Burst"
                ? variable("function() return true end", { noExport: true })
                : undefined,
          },
        ),
    ],
    [
      "a selected variable marked noExport",
      () =>
        buildCollection({
          Variables: { Sealed: variable("function() return true end", { noExport: true }) },
        }),
    ],
    [
      "a selected sequence marked MetaData.noExport",
      () => {
        const sealed = fixtureSequence();
        sealed.MetaData.noExport = true;
        buildCollection({ Sequences: { Sealed: sealed } });
      },
    ],
    [
      "a selected macro marked noExport",
      () => buildCollection({ Macros: { Sealed: macro("/cast 133", { noExport: true }) } }),
    ],
    [
      "a !GSE3!+ string where a member table should be",
      () =>
        buildCollection({
          // Hand-built member string, not a real envelope (§1.5).
          Variables: { Sealed: "!GSE3!+AAAAAAAAAAAAAAAA" as unknown as Variable },
        }),
    ],
  ])("throws ProtectedContentError for %s (M1-08)", (_label, call) => {
    expect(thrown(call)).toBeInstanceOf(ProtectedContentError);
  });
});

describe("scripts/inspect.ts — the summary /fixture reads (M1-08)", () => {
  // Acceptance: `pnpm --filter gse-core exec tsx scripts/inspect.ts <fixture>`
  // prints the summary. Run from the package directory (the Makefile's
  // `test-core` filters on the package name `@gse/core`; see the M1-08 report).
  // Output format graded: one `key: value` line per item, keys `kind`,
  // `gse_version`, `spec`, `block_types`, `step_functions`; list values are
  // comma-separated, order-insensitive here.
  const inspect = (file: string) =>
    spawnSync("pnpm", ["exec", "tsx", "scripts/inspect.ts", file], {
      cwd: PACKAGE_DIR,
      encoding: "utf8",
      timeout: 60_000,
    });
  const line = (stdout: string, key: string): string[] => {
    const match = new RegExp(`^${key}:(.*)$`, "m").exec(stdout);
    expect(match, `no "${key}:" line in:\n${stdout}`).not.toBeNull();
    return (match?.[1] ?? "")
      .split(/[,\s]+/)
      .map((item) => item.trim())
      .filter((item) => item !== "");
  };
  const scratch = (name: string, text: string): string => {
    const file = join(mkdtempSync(join(tmpdir(), "gse-inspect-")), name);
    writeFileSync(file, text);
    return file;
  };

  // Expected values read off the fixture with the reference CBOR reader
  // (tests/helpers/cbor-walk.ts), not the codec: MetaData.GSEVersion 3307,
  // SpecID 62; blocks Action, Pause, Loop (StepFunction "Priority"), If.
  it("prints kind, GSE version, spec, block types and step functions for the §1.4 fixture (M1-08)", () => {
    const result = inspect(join(FIXTURE_DIR, EXAMPLE_FILE));
    expect(result.status, result.stderr).toBe(0);
    expect(line(result.stdout, "kind")).toEqual(["sequence"]);
    expect(line(result.stdout, "gse_version")).toEqual(["3307"]);
    expect(line(result.stdout, "spec")).toEqual(["62"]);
    expect(line(result.stdout, "block_types").sort()).toEqual(["Action", "If", "Loop", "Pause"]);
    expect(line(result.stdout, "step_functions")).toContain("Priority");
  }, 90_000);

  it("summarises a collection across its members (M1-08)", () => {
    // Synthetic, hand-built: the fixture table as the one member.
    const file = scratch(
      "collection_62_3307_12.1.0_synthetic.gse3",
      collectionExport({
        Sequences: { DemoArcane: new RawCbor(fixtureTableNode()) },
        ElementCount: 1,
      }),
    );
    const result = inspect(file);
    expect(result.status, result.stderr).toBe(0);
    expect(line(result.stdout, "kind")).toEqual(["collection"]);
    expect(line(result.stdout, "block_types").sort()).toEqual(["Action", "If", "Loop", "Pause"]);
    expect(line(result.stdout, "step_functions")).toContain("Priority");
  }, 90_000);

  it("refuses a !GSE3!+ file with a non-zero exit naming protected content (M1-08)", () => {
    // Hand-built, not a real envelope (§1.5); /fixture must refuse it.
    const result = inspect(scratch("sealed.gse3", "!GSE3!+AAAAAAAAAAAAAAAA"));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/protected/i);
  }, 90_000);

  it("refuses an unknown prefix with a non-zero exit naming the prefix (M1-08)", () => {
    const body = readFixture(EXAMPLE_FILE).slice("!GSE3!".length);
    const result = inspect(scratch("unknown.gse3", `!GSE9!${body}`));
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("!GSE9!");
  }, 90_000);
});

import { describe, expect, it } from "vitest";

import { decode, encode, MetaDataSchema, type Sequence } from "../src/index";
import {
  type CborNode,
  cborOfExport,
  cborString,
  gse3StringOf,
  keyText,
  mapEntries,
  mapGet,
  setMapValue,
  writeCbor,
} from "./helpers/cbor-walk";
import {
  cborOf,
  exampleSequence,
  exampleTable,
  exampleTree,
  type FixtureRow,
  integerKeysOf,
  readFixture,
  readFixtureIndex,
  sequenceTableOf,
} from "./helpers/gse3-inputs";

/**
 * Graders for `MetaData.Talents` as a table — ticket M1-11, flipped by the
 * implementer (`it.fails(` → `it(`, `it.fails.each(` → `it.each(`). Tests
 * labelled "control" pass today and pin what must not regress.
 *
 * Why this ticket exists (a stop-and-ask, 2026-09-16): the repository owner
 * exported a plain `!GSE3!` sequence from a live GSE 3.x client
 * (`MetaData.GSEVersion` 3329, `TOC` 120100). At the byte level it is 795
 * bytes of CBOR behind raw DEFLATE and decodes with the reference reader; the
 * package refused it with `MalformedExportError: MetaData.Talents: Invalid
 * input`. Read with the reference reader, `MetaData.Talents` is a CBOR
 * **empty array** (major 4, zero items): the serialisation of an empty Lua
 * table `{}`. `docs/GSE_FORMAT.md` §2.1 types `Talents` as "string/table";
 * the schema's union (string | string-keyed record) refuses every array.
 * With `Talents` alone patched to a string, the rest of that capture decodes
 * with zero findings, so this is the only field it reveals as too narrow.
 *
 * Why there is no fixture: the same capture carries `MetaData.noExport =
 * true`, a gse.tools `PlatformID` / `DLStamp`, and a third-party author.
 * Under `.claude/rules/fixtures.md` and `docs/GSE_FORMAT.md` §7 that is
 * protected content — never added to the corpus, never re-exported (the
 * encoder throws `ProtectedContentError` on it, §9). Every input here is
 * therefore **synthetic, hand-built**: the §1.4 fixture's CBOR (itself
 * synthetic, and carrying no `Talents` key of its own) with a `Talents` entry
 * of the observed node shape appended by the reference writer. None proves a
 * wire-format claim on its own (`.claude/rules/gse-core.md`); the index-driven
 * grader at the end picks up a non-protected real capture the moment one is
 * indexed with the `talents-empty-table` edge case (M0-04 gap, reported).
 *
 * Reading applied, stated so the implementer can dispute it: `Talents` is not
 * one of the §8 integer-keyed positions (`Versions`, Loop and If children),
 * so a CBOR array there is *not* normalised to a record — it is preserved
 * verbatim as an array in the model and re-emitted as a CBOR array ("arrays
 * stay arrays", `codec/wire.ts`; unknown-field preservation, AGENTS.md).
 * Nothing here asserts a schema spelling; only the outcome.
 */

/** Byte-for-byte what the owner's GSE 3329 client wrote at `MetaData.Talents`. */
const EMPTY_LUA_TABLE: CborNode = { major: 4, items: [] };

/** `[label, wire node, the model value decode must preserve]`. */
type Row = [string, CborNode, unknown];

/** Table shapes the current schema refuses. */
const TABLE_ROWS: Row[] = [
  [
    "an empty CBOR array (major 4, no items) — an empty Lua table as the owner's GSE 3329 client wrote it on 2026-09-16",
    EMPTY_LUA_TABLE,
    [],
  ],
  // §8 (decided 2026-09-13): the client serialises a gapless integer-keyed
  // table as a CBOR array; §2.1 types Talents as string/table.
  ["a one-item CBOR array of a byte string (§8 gapless table)", cborOf(["1112111"]), ["1112111"]],
  [
    "a two-item CBOR array of byte strings (§8 gapless table)",
    cborOf(["1112111", "2221111"]),
    ["1112111", "2221111"],
  ],
];

/** Shapes the schema already accepts; they must keep working after the fix. */
const CONTROL_ROWS: Row[] = [
  ["a byte string (the legacy free-text value)", cborString("1112111"), "1112111"],
  ["a string-keyed CBOR map", cborOf({ "62": "1112111" }), { "62": "1112111" }],
  ["an empty CBOR map (major 5, no entries)", cborOf({}), {}],
];

/**
 * Synthetic, hand-built: the §1.4 fixture's CBOR with `MetaData.Talents` set
 * to `talents` and each `extraMeta` entry appended, re-serialised by the
 * reference writer and raw-deflated by Node.
 */
function exportWithTalents(talents: CborNode, extraMeta: Record<string, CborNode> = {}): string {
  const tree = exampleTree();
  const meta = mapGet(exampleTable(tree), "MetaData");
  setMapValue(meta, "Talents", talents);
  for (const [key, value] of Object.entries(extraMeta)) setMapValue(meta, key, value);
  return gse3StringOf(writeCbor(tree));
}

/** The error `call` throws, or `undefined` when it returns — for messages that name the refusal. */
function refusal(call: () => unknown): unknown {
  try {
    call();
    return undefined;
  } catch (error) {
    return error;
  }
}

/** ADR-0004: the encoder owns `Checksum`, `Dependencies` and `GSEVersion`; they sit outside equality. */
function withoutExportManaged(sequence: Sequence): unknown {
  const copy = structuredClone(sequence) as Sequence & { MetaData: Record<string, unknown> };
  for (const key of ["Checksum", "Dependencies", "GSEVersion"]) delete copy.MetaData[key];
  return copy;
}

function talentsOf(encoded: string): unknown {
  const decoded = decode(encoded);
  expect(decoded.kind).toBe("sequence");
  return (decoded.value as Sequence).MetaData.Talents;
}

// Harness integrity: the §1.4 fixture must carry no Talents of its own, or the
// appended entry would not be the one under test.
if ([...mapEntries(exampleTree())].some(({ path }) => path === "$[1].MetaData.Talents")) {
  throw new Error(
    "the §1.4 fixture now carries MetaData.Talents; exportWithTalents must replace it",
  );
}

describe("MetaData.Talents — a table, as a real GSE 3.3.x client writes it", () => {
  it("control: the builder's Talents entry is the one decode() sees (M1-11)", () => {
    const encoded = exportWithTalents(cborString("probe"));
    expect(keyText(mapGet(mapGet(sequenceTableOf(encoded), "MetaData"), "Talents"))).toBe("probe");
    expect(talentsOf(encoded)).toBe("probe");
  });

  it.each(CONTROL_ROWS)(
    "control: decode() accepts MetaData.Talents given as %s and preserves it (M1-11)",
    (_label, node, expected) => {
      expect(talentsOf(exportWithTalents(node))).toEqual(expected);
    },
  );

  it.each(TABLE_ROWS)(
    "decode() accepts MetaData.Talents given as %s with no MalformedExportError and preserves it verbatim (M1-11)",
    (label, node, expected) => {
      const encoded = exportWithTalents(node);
      const error = refusal(() => decode(encoded));
      expect(error, `decode() refused Talents given as ${label}: ${String(error)}`).toBeUndefined();
      expect(talentsOf(encoded)).toEqual(expected);
    },
  );

  it.each(TABLE_ROWS)(
    "MetaDataSchema accepts Talents given as %s — encode() re-validates every model with it (M1-11)",
    (_label, _node, expected) => {
      const result = MetaDataSchema.safeParse({ Talents: expected });
      expect(result.success, result.success ? "" : result.error.message).toBe(true);
    },
  );
});

describe("MetaData.Talents — lossless round trip of the observed shape", () => {
  it("decode → encode → decode keeps an empty-table Talents at its true CBOR type, integer keys intact, unmodelled keys beside it (M1-11)", () => {
    // The owner's capture also carried unmodelled MetaData keys next to the
    // empty table. Placeholder values: the real ones are gse.tools identifiers.
    const encoded = exportWithTalents(EMPTY_LUA_TABLE, {
      HelpURL: cborString("https://example.invalid/sequences/0"),
      DLStamp: cborString("placeholder"),
    });

    const first = decode(encoded);
    expect(first.kind).toBe("sequence");
    const model = first.value as Sequence;
    expect(model.MetaData.Talents).toEqual([]);
    expect(Array.isArray(model.MetaData.Talents)).toBe(true);

    const reencoded = encode("sequence", model);
    expect(reencoded.startsWith("!GSE3!")).toBe(true);
    expect(reencoded.startsWith("!GSE3!+")).toBe(false);

    // On the wire, read with the reference reader, not the codec.
    const table = sequenceTableOf(reencoded);
    const meta = mapGet(table, "MetaData");
    expect(mapGet(meta, "Talents")).toEqual(EMPTY_LUA_TABLE);
    expect(keyText(mapGet(meta, "HelpURL"))).toBe("https://example.invalid/sequences/0");
    expect(keyText(mapGet(meta, "DLStamp"))).toBe("placeholder");
    expect(integerKeysOf(mapGet(table, "Versions"), "Versions")).toEqual([1]);
    for (const { key, value, path } of mapEntries(cborOfExport(reencoded))) {
      const name = keyText(key);
      if (name === "Actions") expect(value.major, path).toBe(4);
      expect(name, path).not.toBe("Checksum");
    }

    const second = decode(reencoded);
    expect(second.kind).toBe("sequence");
    expect(withoutExportManaged(second.value as Sequence)).toEqual(withoutExportManaged(model));
    expect((second.value as Sequence).MetaData.Talents).toEqual([]);
    // A fixed point after one export: nothing drifts on a second pass.
    expect(decode(encode(second.kind, second.value))).toEqual(second);
  });

  it("encode() emits a model whose MetaData.Talents is [] as an empty CBOR array — the editor path, no decode involved (M1-11)", () => {
    const sequence = exampleSequence();
    (sequence.MetaData as Record<string, unknown>)["Talents"] = [];

    const error = refusal(() => encode("sequence", sequence));
    expect(error, `encode() refused Talents = []: ${String(error)}`).toBeUndefined();
    const encoded = encode("sequence", sequence);
    expect(mapGet(mapGet(sequenceTableOf(encoded), "MetaData"), "Talents")).toEqual(
      EMPTY_LUA_TABLE,
    );
    expect(talentsOf(encoded)).toEqual([]);
  });
});

describe("MetaData.Talents — every indexed real capture with an empty-table Talents round-trips", () => {
  const rows = readFixtureIndex().filter(
    (row) =>
      row.kind === "sequence" &&
      row.consent !== "synthetic" &&
      row.edge_cases.split(",").some((edge) => edge.trim() === "talents-empty-table"),
  );

  if (rows.length === 0) {
    // The only real capture showing this shape is protected content
    // (MetaData.noExport = true) and cannot enter the corpus. Until M0-04
    // lands a non-protected one, this placeholder keeps the gap visible.
    it.fails(
      "the corpus holds a non-protected real capture indexed talents-empty-table — M0-04 gap (M1-11)",
      () => {
        expect(rows.length, "fixtures/README.md indexes no such row").toBeGreaterThan(0);
      },
    );
  }

  if (rows.length > 0) {
    it.each(rows)(
      "$file ($consent) decodes with Talents = [] and re-emits it as an empty CBOR array (M1-11)",
      (row: FixtureRow) => {
        const encoded = readFixture(row.file);
        expect(mapGet(mapGet(sequenceTableOf(encoded), "MetaData"), "Talents")).toEqual(
          EMPTY_LUA_TABLE,
        );
        const first = decode(encoded);
        expect((first.value as Sequence).MetaData.Talents).toEqual([]);
        const reencoded = encode("sequence", first.value);
        expect(mapGet(mapGet(sequenceTableOf(reencoded), "MetaData"), "Talents")).toEqual(
          EMPTY_LUA_TABLE,
        );
        expect(withoutExportManaged(decode(reencoded).value as Sequence)).toEqual(
          withoutExportManaged(first.value as Sequence),
        );
      },
    );
  }
});

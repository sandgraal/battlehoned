import { constants, deflateRawSync, deflateSync, gzipSync, inflateRawSync } from "node:zlib";

import { afterEach, describe, expect, it } from "vitest";

import {
  decode,
  encode,
  MalformedExportError,
  ProtectedContentError,
  SizeLimitError,
  type Collection,
  type DecodedGseObject,
  type GseBlock,
  type GseObject,
  type GseObjectKind,
  type Sequence,
} from "../src/index";
import {
  asArray,
  asMap,
  type CborNode,
  cborOfExport,
  cborString,
  gse3StringOf,
  keyText,
  mapEntries,
  mapGet,
  mapGetInteger,
  setMapValue,
  walkCbor,
  writeCbor,
} from "./helpers/cbor-walk";
import {
  cborOf,
  example,
  exampleBody,
  exampleCbor,
  exampleCborWithHelp,
  exampleCompressed,
  exampleSequence,
  exampleTable,
  exampleTree,
  exportOfBytes,
  exportOfCbor,
  helpLengthForCborBytes,
  isLegacyRoute,
  isTypedCodecError,
  MAX_ENCODED_CHARS,
  MAX_INFLATED_BYTES,
  MiB,
  pseudoRandomBase64,
  RawCbor,
  thrown,
} from "./helpers/gse3-inputs";

/**
 * Graders for the `!GSE3!` decode and encode rules decided 2026-09-13 from the
 * M1-02T and M1-03T security and code reviews: `docs/GSE_FORMAT.md` §9
 * "Decode rules", ADR-0011 (as amended) and `docs/MACRO_CONVENTIONS.md`
 * (`W_PROTO_KEY_DROPPED`, `E_RESERVED_NAME`). Ticket M1-03T, flipped by M1-03.
 * Group tags (H1…H6, M1…M5, Low) are the security review's finding ids.
 *
 * Every input here is synthetic: built from the §1.4 fixture (itself
 * synthetic) with Node zlib/Base64 and the reference CBOR writer, or typed in
 * by hand, and each says how next to it. None is a capture; none proves a
 * wire-format claim on its own.
 */

/** Hand-built: the protected prefix and 16 Base64 zeros. Not a real envelope. */
const SEALED = "!GSE3!+AAAAAAAAAAAAAAAA";

/** Synthetic: `!GSE3!` + Base64 + Node raw DEFLATE of the reference writer's CBOR for `value`. */
const exportOf = (value: unknown): string => exportOfCbor(writeCbor(cborOf(value)));

/** Synthetic: a `{type="COLLECTION", payload=…}` envelope (§1.3, §3). */
const collectionExport = (payload: unknown): string => exportOf({ type: "COLLECTION", payload });

function blockIndexOfType(actions: CborNode[], type: string): number {
  const index = actions.findIndex(
    (block) =>
      block.major === 5 &&
      keyText(block.entries.find(([k]) => keyText(k) === "Type")?.[1]) === type,
  );
  if (index < 0) throw new Error(`the fixture has no ${type} block`);
  return index;
}

function expectInflatedLimit(error: unknown): void {
  expect(error).not.toBeInstanceOf(MalformedExportError);
  expect(error).toBeInstanceOf(SizeLimitError);
  expect((error as SizeLimitError).limit).toBe("inflated");
  expect((error as SizeLimitError).max).toBe(MAX_INFLATED_BYTES);
}

describe("decode rules — the inflated cap is enforced while inflating (H1)", () => {
  /** Synthetic: 5 MiB of "a" (0x61) deflated by Node at level 9, about 5 KB. */
  const aBomb = (): Buffer => deflateRawSync(Buffer.alloc(5 * MiB, 0x61), { level: 9 });

  /**
   * Synthetic: `chunks` × 16 MiB of zeros as ONE raw DEFLATE stream. Level-9
   * blocks ending in a full flush (which resets the window, so every chunk
   * compresses identically) are spliced before one final block. Equivalent to
   * `deflateRawSync(Buffer.alloc(chunks × 16 MiB), {level: 9})` without
   * allocating it in the test process.
   */
  function zeroBomb(chunks: number): Buffer {
    const zeros = Buffer.alloc(16 * MiB);
    const flushed = deflateRawSync(zeros, { level: 9, finishFlush: constants.Z_FULL_FLUSH });
    const final = deflateRawSync(zeros, { level: 9 });
    return Buffer.concat([...Array.from({ length: chunks - 1 }, () => flushed), final]);
  }

  it.fails(
    "a 5 MiB stream truncated by 2 bytes throws SizeLimitError(inflated), not MalformedExportError (M1-03)",
    () => {
      const full = aBomb();
      const truncated = full.subarray(0, full.length - 2);
      // Node self-checks: whole, it is malformed; streamed, more than 4 MiB
      // comes out before the truncation is reached. Only a cap enforced while
      // inflating reports the limit first.
      expect(() => inflateRawSync(truncated)).toThrow();
      expect(
        inflateRawSync(truncated, { finishFlush: constants.Z_SYNC_FLUSH }).length,
      ).toBeGreaterThan(MAX_INFLATED_BYTES);
      expectInflatedLimit(thrown(() => decode(exportOfBytes(truncated))));
    },
  );

  it.fails(
    "a 768 MiB zero bomb under the input cap throws SizeLimitError(inflated) with arrayBuffers growth under 32 MiB (M1-03)",
    () => {
      expect(inflateRawSync(zeroBomb(2)).length).toBe(32 * MiB); // the splice is one valid stream
      const bomb = exportOfBytes(zeroBomb(48));
      expect(bomb.length).toBeLessThan(MAX_ENCODED_CHARS);

      const before = process.memoryUsage().arrayBuffers;
      const error = thrown(() => decode(bomb));
      const growth = process.memoryUsage().arrayBuffers - before;
      expectInflatedLimit(error);
      expect(growth).toBeLessThan(32 * MiB);
    },
    60_000,
  );

  it.fails(
    "an empty stored block (f8 00 00 ff ff) ahead of the Huffman bomb still throws SizeLimitError(inflated) (M1-03)",
    () => {
      // Synthetic: a non-final empty stored block whose header byte has
      // non-zero padding bits, then the complete 5 MiB "a" stream.
      const mixed = Buffer.concat([Buffer.from([0xf8, 0x00, 0x00, 0xff, 0xff]), aBomb()]);
      expect(inflateRawSync(mixed).length).toBe(5 * MiB);
      expectInflatedLimit(thrown(() => decode(exportOfBytes(mixed))));
    },
  );
});

describe("decode rules — exactly one raw DEFLATE stream and one CBOR item (H2, H3)", () => {
  it.fails.each<[string, () => Buffer]>([
    ["the ASCII bytes HIDDEN-PAYLOAD!!", () => Buffer.from("HIDDEN-PAYLOAD!!", "ascii")],
    ["a single 00 byte", () => Buffer.from([0x00])],
    ["a second complete raw DEFLATE stream", () => deflateRawSync(exampleCbor())],
  ])(
    "the fixture's DEFLATE stream followed by %s throws MalformedExportError (M1-03)",
    (_label, trailing) => {
      // Synthetic: the fixture's own compressed bytes with extra bytes appended.
      const bytes = Buffer.concat([exampleCompressed(), trailing()]);
      expect(thrown(() => decode(exportOfBytes(bytes)))).toBeInstanceOf(MalformedExportError);
    },
  );

  it.fails.each<[string, number[]]>([
    ["46 48 49 44 44 45 4e", [0x46, 0x48, 0x49, 0x44, 0x44, 0x45, 0x4e]],
    ["a0", [0xa0]],
  ])(
    "the fixture's CBOR followed by %s, re-deflated, throws MalformedExportError (M1-03)",
    (_label, trailing) => {
      // Synthetic: the fixture's CBOR bytes plus trailing bytes, raw-deflated by Node.
      const cbor = Buffer.concat([exampleCbor(), Buffer.from(trailing)]);
      expect(() => walkCbor(cbor)).toThrow(); // the reference reader sees trailing bytes too
      expect(thrown(() => decode(exportOfCbor(cbor)))).toBeInstanceOf(MalformedExportError);
    },
  );
});

describe("decode rules — strict Base64 (H4)", () => {
  // Insert-not-replace of -, _, *, U+00A0, form feed and vertical tab lives in
  // codec-gse3.test.ts ("rejects %s inserted at body character 20").
  it.fails.each<[string, () => string]>([
    ["every + swapped for -", () => `!GSE3!${exampleBody().replaceAll("+", "-")}`],
    ["every / swapped for _", () => `!GSE3!${exampleBody().replaceAll("/", "_")}`],
    ["data after the padding (SElEREVO)", () => `${example()}SElEREVO`],
    ["an extra = after the padding", () => `${example()}=`],
    [
      "==== in the middle of the body",
      () => `!GSE3!${exampleBody().replace(/^(.{20})/, "$1====")}`,
    ],
  ])("%s throws MalformedExportError (M1-03)", (_label, build) => {
    // Synthetic: the fixture string altered as the label says.
    const input = build();
    expect(input).not.toBe(example());
    expect(thrown(() => decode(input))).toBeInstanceOf(MalformedExportError);
  });

  it.fails(
    "non-zero padding bits in the last quantum throw MalformedExportError (RFC 4648 §3.5) (M1-03)",
    () => {
      // Synthetic: the fixture body with the character before its padding
      // changed so the unused low bits are set; same length, same bytes to a
      // lenient decoder.
      const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
      const body = exampleBody();
      const pads = body.length - body.replace(/=+$/, "").length;
      expect([1, 2]).toContain(pads);
      const last = body.length - pads - 1;
      const sextet = alphabet.indexOf(body.charAt(last));
      expect(sextet & (pads === 1 ? 0b11 : 0b1111)).toBe(0); // the fixture itself is canonical
      const altered = `${body.slice(0, last)}${alphabet.charAt(sextet | 1)}${body.slice(last + 1)}`;
      expect(altered).toHaveLength(body.length);
      expect(Buffer.from(altered, "base64").equals(Buffer.from(body, "base64"))).toBe(true);
      expect(thrown(() => decode(`!GSE3!${altered}`))).toBeInstanceOf(MalformedExportError);
    },
  );
});

describe("decode rules — protected content inside a collection (H5)", () => {
  // `MetaData.noExport` on decode is an owner decision, pending: not graded.
  it.fails.each<[string, string, string]>([
    ["Sequences", "Sequences", SEALED],
    ["Variables", "Variables", SEALED],
    ["Macros", "Macros", SEALED],
    ["Sequences, led by whitespace", "Sequences", ` \r\n\t${SEALED}`],
  ])("a !GSE3!+ member under %s throws ProtectedContentError (M1-03)", (_label, group, member) => {
    // Synthetic: {type="COLLECTION", payload={[group]={Sealed=member}, ElementCount=1}}.
    const input = collectionExport({ [group]: { Sealed: member }, ElementCount: 1 });
    expect(thrown(() => decode(input))).toBeInstanceOf(ProtectedContentError);
  });
});

describe("decode rules — __proto__ is dropped visibly or rejected (H6, ADR-0011)", () => {
  afterEach(() => {
    delete (Object.prototype as unknown as Record<string, unknown>)["polluted"];
  });

  interface ProtoCase {
    input: string;
    level: (value: GseObject) => unknown;
    path: string;
  }
  type SequenceLevel =
    | "the sequence table"
    | "MetaData"
    | "Versions[1]"
    | "an Action block"
    | "a Loop child"
    | "an If child"
    | "MetaData.TOC (a z.unknown field)"
    | "Versions[1].KeyPress (a z.unknown field)"
    | "WeakAuras (a z.unknown field)"
    | "MetaData.Talents (as a record key)"
    | "a nested unknown top-level field"
    | "an array inside an unknown field";

  const protoEntry = (): [CborNode, CborNode] => [
    cborString("__proto__"),
    cborOf({ polluted: true }),
  ];

  /**
   * The finding path for a "__proto__" key dropped from the object at property
   * path `container` (docs/GSE_FORMAT.md §9 "Finding paths", decided
   * 2026-09-14): a JSON property path into the decoded value, object keys
   * verbatim, array indices 0-based, dot-separated, root "", ending in the
   * dropped key itself (e.g. `Versions.1.KeyPress.0.__proto__`).
   */
  const protoPath = (container: string): string =>
    container === "" ? "__proto__" : `${container}.__proto__`;

  /**
   * Synthetic: the §1.4 fixture's CBOR with a byte-string key "__proto__" →
   * {polluted=true} appended to the object at one property path.
   */
  function sequenceCase(where: SequenceLevel): ProtoCase {
    const tree = exampleTree();
    const table = exampleTable(tree);
    const version = mapGetInteger(mapGet(table, "Versions"), 1, "Versions");
    const actions = asArray(mapGet(version, "Actions"), "Versions[1].Actions");
    const actionAt = (value: GseObject, i: number): Record<string, unknown> =>
      ((value as Sequence).Versions["1"]?.Actions?.[i] ?? {}) as Record<string, unknown>;
    const withProto = (
      target: CborNode,
      level: ProtoCase["level"],
      container: string,
    ): ProtoCase => {
      asMap(target, container || "sequence table").push(protoEntry());
      return { input: exportOfCbor(writeCbor(tree)), level, path: protoPath(container) };
    };
    switch (where) {
      case "the sequence table":
        return withProto(table, (value) => value, "");
      case "MetaData":
        return withProto(
          mapGet(table, "MetaData"),
          (value) => (value as Sequence).MetaData,
          "MetaData",
        );
      case "Versions[1]":
        return withProto(version, (value) => (value as Sequence).Versions["1"], "Versions.1");
      case "an Action block": {
        const i = blockIndexOfType(actions, "Action");
        return withProto(
          actions[i] as CborNode,
          (value) => actionAt(value, i),
          `Versions.1.Actions.${i}`,
        );
      }
      case "a Loop child": {
        const i = blockIndexOfType(actions, "Loop");
        return withProto(
          mapGetInteger(actions[i], 1, "Loop[1]"),
          (value) => actionAt(value, i)["1"],
          `Versions.1.Actions.${i}.1`,
        );
      }
      case "an If child": {
        const i = blockIndexOfType(actions, "If");
        const branch = asArray(mapGetInteger(actions[i], 1, "If[1]"), "If[1]");
        return withProto(
          branch[0] as CborNode,
          (value) => (actionAt(value, i)["1"] as unknown[] | undefined)?.[0],
          `Versions.1.Actions.${i}.1.0`,
        );
      }
      // ADR-0011 second amendment: every depth, including unmodelled subtrees.
      case "MetaData.TOC (a z.unknown field)": {
        const meta = mapGet(table, "MetaData");
        setMapValue(meta, "TOC", cborOf({ Interface: 120100 }));
        return withProto(
          mapGet(meta, "TOC"),
          (value) => field((value as Sequence).MetaData, "TOC"),
          "MetaData.TOC",
        );
      }
      case "Versions[1].KeyPress (a z.unknown field)": {
        setMapValue(version, "KeyPress", cborOf({ note: "inert GSE2 carry-over" }));
        return withProto(
          mapGet(version, "KeyPress"),
          (value) => field((value as Sequence).Versions["1"], "KeyPress"),
          "Versions.1.KeyPress",
        );
      }
      case "WeakAuras (a z.unknown field)": {
        const weakAuras = cborOf({});
        setMapValue(table, "WeakAuras", weakAuras);
        return withProto(weakAuras, (value) => field(value, "WeakAuras"), "WeakAuras");
      }
      case "MetaData.Talents (as a record key)": {
        const talents = cborOf({ "62": "legacy talent string" });
        setMapValue(mapGet(table, "MetaData"), "Talents", talents);
        return withProto(
          talents,
          (value) => field((value as Sequence).MetaData, "Talents"),
          "MetaData.Talents",
        );
      }
      case "a nested unknown top-level field": {
        const unknown = cborOf({ nested: { depth: 2 } });
        setMapValue(table, "ArchitectFuture", unknown);
        return withProto(
          mapGet(unknown, "nested"),
          (value) => field(field(value, "ArchitectFuture"), "nested"),
          "ArchitectFuture.nested",
        );
      }
      case "an array inside an unknown field": {
        const unknown = cborOf({ items: [{ first: 1 }, { second: 2 }] });
        setMapValue(table, "ArchitectList", unknown);
        return withProto(
          asArray(mapGet(unknown, "items"), "ArchitectList.items")[1] as CborNode,
          (value) => (field(field(value, "ArchitectList"), "items") as unknown[] | undefined)?.[1],
          "ArchitectList.items.1",
        );
      }
    }
  }

  /** Property read through unknown intermediate values, for level getters. */
  function field(object: unknown, key: string): unknown {
    return (object as Record<string, unknown> | undefined)?.[key];
  }

  /** Synthetic: a collection holding the fixture table, with "__proto__" appended to its payload. */
  function collectionPayloadCase(): ProtoCase {
    const payload = cborOf({
      Sequences: { DemoArcane: new RawCbor(exampleTable(exampleTree())) },
      ElementCount: 1,
    });
    asMap(payload, "payload").push(protoEntry());
    return {
      input: collectionExport(new RawCbor(payload)),
      level: (value) => value,
      path: protoPath(""),
    };
  }

  const levels: SequenceLevel[] = [
    "the sequence table",
    "MetaData",
    "Versions[1]",
    "an Action block",
    "a Loop child",
    "an If child",
    "MetaData.TOC (a z.unknown field)",
    "Versions[1].KeyPress (a z.unknown field)",
    "WeakAuras (a z.unknown field)",
    "MetaData.Talents (as a record key)",
    "a nested unknown top-level field",
    "an array inside an unknown field",
  ];
  const cases: [string, () => ProtoCase][] = [
    ...levels.map((where): [string, () => ProtoCase] => [where, () => sequenceCase(where)]),
    ["a Collection payload", collectionPayloadCase],
  ];

  it.fails.each(cases)(
    "a __proto__ key in %s is dropped with W_PROTO_KEY_DROPPED and pollutes nothing (M1-03)",
    (_label, build) => {
      const { input, level, path } = build();
      const decoded = decode(input);
      const target = level(decoded.value);

      expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
      expect(target).toBeTypeOf("object");
      expect(Object.getPrototypeOf(target)).toBe(Object.prototype);
      expect(Object.hasOwn(target as object, "__proto__")).toBe(false);
      expect((target as Record<string, unknown>)["polluted"]).toBeUndefined();
      // Model findings carry `path`; `blockPath` is reserved for GSE block paths (§9).
      const dropped = decoded.findings.filter(
        (finding) => finding.ruleId === "W_PROTO_KEY_DROPPED",
      );
      expect(dropped).toContainEqual(expect.objectContaining({ severity: "warning", path }));
      for (const finding of dropped) expect(finding).not.toHaveProperty("blockPath");
    },
  );

  it.fails.each<[string, () => CborNode]>([
    ["Sequences", () => exampleTable(exampleTree())],
    [
      "Variables",
      () => cborOf({ funct: "function()\n    return true\nend", objectType: "VARIABLE" }),
    ],
    ["Macros", () => cborOf({ text: "/cast 133", objectType: "MACRO" })],
  ])(
    "a collection member named __proto__ under %s is refused with ruleId E_RESERVED_NAME (M1-03)",
    (group, member) => {
      // Synthetic: {type="COLLECTION", payload={[group]={["__proto__"]=member}, ElementCount=1}}.
      const input = collectionExport({
        [group]: new Map([["__proto__", new RawCbor(member())]]),
        ElementCount: 1,
      });
      const error = thrown(() => decode(input));
      expect(error).toBeInstanceOf(Error);
      expect((error as { ruleId?: unknown }).ruleId).toBe("E_RESERVED_NAME");
    },
  );

  it.fails(
    "collection members named constructor and prototype decode and are kept as own data (M1-03)",
    () => {
      // Synthetic: two Sequences members holding the fixture table (ADR-0011 amendment).
      const table = new RawCbor(exampleTable(exampleTree()));
      const input = collectionExport({
        Sequences: new Map([
          ["constructor", table],
          ["prototype", table],
        ]),
        ElementCount: 2,
      });
      const decoded = decode(input);
      expect(decoded.kind).toBe("collection");
      const sequences = (decoded.value as Collection).Sequences as Record<string, Sequence>;
      expect(Object.getPrototypeOf(sequences)).toBe(Object.prototype);
      for (const name of ["constructor", "prototype"]) {
        expect(Object.hasOwn(sequences, name)).toBe(true);
        expect(sequences[name]?.Versions?.["1"]).toBeDefined();
      }
    },
  );

  it.fails('a Versions key "__proto__" is rejected with MalformedExportError (M1-03)', () => {
    // Synthetic: the fixture table's Versions map with a byte-string key "__proto__" beside [1].
    const tree = exampleTree();
    const versions = mapGet(exampleTable(tree), "Versions");
    asMap(versions, "Versions").push([
      cborString("__proto__"),
      mapGetInteger(versions, 1, "Versions"),
    ]);
    expect(thrown(() => decode(exportOfCbor(writeCbor(tree))))).toBeInstanceOf(
      MalformedExportError,
    );
  });
});

describe("decode rules — every malformed layer is MalformedExportError (M1)", () => {
  it.fails.each<[string, () => string]>([
    [
      "a zlib-wrapped stream (78 9c)",
      () => {
        const zlib = deflateSync(exampleCbor());
        expect([...zlib.subarray(0, 2)]).toEqual([0x78, 0x9c]);
        return exportOfBytes(zlib);
      },
    ],
    [
      "a gzip stream (1f 8b)",
      () => {
        const gzip = gzipSync(exampleCbor());
        expect([...gzip.subarray(0, 2)]).toEqual([0x1f, 0x8b]);
        return exportOfBytes(gzip);
      },
    ],
    [
      "a truncated raw stream",
      () => {
        const compressed = exampleCompressed();
        const truncated = compressed.subarray(0, compressed.length - 4);
        expect(() => inflateRawSync(truncated)).toThrow();
        return exportOfBytes(truncated);
      },
    ],
    ["an empty body", () => "!GSE3!"],
    ["a body of ====", () => "!GSE3!===="],
    ["CBOR 01 (an integer at the top)", () => exportOfCbor([0x01])],
    ["CBOR 41 61 (a byte string at the top)", () => exportOfCbor([0x41, 0x61])],
    [
      "CBOR 83 41 61 a0 a0 (a three-element array)",
      () => exportOfCbor([0x83, 0x41, 0x61, 0xa0, 0xa0]),
    ],
    [
      "CBOR 82 01 a0 (an envelope whose name is not a string)",
      () => exportOfCbor([0x82, 0x01, 0xa0]),
    ],
    ["a COLLECTION envelope without payload", () => exportOf({ type: "COLLECTION" })],
    ['an objectType of "FUTURE"', () => exportOf({ objectType: "FUTURE", name: "x" })],
  ])("%s throws MalformedExportError (M1-03)", (_label, build) => {
    // Synthetic or hand-built as the label says.
    expect(thrown(() => decode(build()))).toBeInstanceOf(MalformedExportError);
  });

  it.fails(
    "a pre-#1853 {Macros={}} record is refused with MalformedExportError naming the gse.tools upgrade path (M1-03)",
    () => {
      // Synthetic: a map with only Macros = {} (§1.3: Macros without Versions is refused).
      const error = thrown(() => decode(exportOf({ Macros: {} })));
      expect(error).toBeInstanceOf(MalformedExportError);
      expect((error as Error).message).toMatch(/gse\.tools/i);
    },
  );
});

describe("decode rules — prefix grammar and normalisation order (M2)", () => {
  it.fails.each<[string, string]>([
    ["a space between the prefix and +", "!GSE3! +AAA//9rckxcAAA="],
    ["CRLF between the prefix and +", "!GSE3!\r\n+AAA//9rckxcAAA="],
    ["a leading tab and spaces", `\t  ${SEALED}`],
  ])("whitespace goes before the + check: %s is ProtectedContentError (M1-03)", (_label, input) => {
    // Hand-built protected strings; none is a real envelope.
    expect(thrown(() => decode(input))).toBeInstanceOf(ProtectedContentError);
  });

  it.fails.each<[string, () => string]>([
    ["a leading U+FEFF byte-order mark before a protected string", () => `\ufeff${SEALED}`],
    ["a leading U+200B zero-width space before the fixture", () => `\u200b${example()}`],
    ["a leading U+00A0 no-break space before the fixture", () => `\u00a0${example()}`],
  ])("trim is ASCII-only: %s is MalformedExportError (M1-03)", (_label, input) => {
    expect(thrown(() => decode(input()))).toBeInstanceOf(MalformedExportError);
  });

  it.fails("!gse3! in lower case is MalformedExportError, not a candidate prefix (M1-03)", () => {
    // Hand-built. §9 "Prefix case" (decided 2026-09-14): only strings matching
    // ^!GSE[0-9A-Za-z]{1,3}! are candidate prefixes.
    expect(thrown(() => decode(`!gse3!${exampleBody()}`))).toBeInstanceOf(MalformedExportError);
  });

  it.fails.each<[string, () => string]>([
    ["!G SE3! (a space inside the prefix)", () => `!G SE3!${exampleBody()}`],
    ["!GSE3!!GSE3! (a doubled prefix)", () => `!GSE3!!GSE3!${exampleBody()}`],
    ["!WA:2! (another addon's prefix)", () => `!WA:2!${exampleBody()}`],
    ["! then 6-bit legacy-alphabet text", () => "!aBcDeFgHiJkLmNoP0123456789()"],
  ])(
    "%s is MalformedExportError and is never routed to the legacy decoder (M1-03)",
    (_label, input) => {
      // Hand-built as the label says.
      const error = thrown(() => decode(input()));
      expect(isLegacyRoute(error)).toBe(false);
      expect(error).toBeInstanceOf(MalformedExportError);
    },
  );

  it.fails.each<[string, () => string]>([
    ["1,048,576 exclamation marks", () => "!".repeat(MAX_ENCODED_CHARS)],
    ["!GSE and 1,048,572 nines", () => `!GSE${"9".repeat(MAX_ENCODED_CHARS - 4)}`],
  ])(
    "%s is MalformedExportError that never echoes the input at length (M1-03)",
    (_label, build) => {
      // Hand-built, exactly at the input cap; neither matches the §9 prefix grammar.
      const input = build();
      expect(input).toHaveLength(MAX_ENCODED_CHARS);
      const error = thrown(() => decode(input));
      expect(isLegacyRoute(error)).toBe(false);
      expect(error).toBeInstanceOf(MalformedExportError);
      expect((error as Error).message.length).toBeLessThan(200);
    },
  );
});

describe("encode rules — protected content anywhere is refused (M3)", () => {
  const collection = (payload: Record<string, unknown>): Collection =>
    payload as unknown as Collection;

  it.fails.each<[string, () => { kind: GseObjectKind; value: GseObject }]>([
    [
      "a !GSE3!+ collection member under Variables",
      () => ({
        kind: "collection",
        value: collection({ Variables: { Sealed: SEALED }, ElementCount: 1 }),
      }),
    ],
    [
      "a !GSE3!+ collection member under Macros",
      () => ({
        kind: "collection",
        value: collection({ Macros: { Sealed: SEALED }, ElementCount: 1 }),
      }),
    ],
    [
      "a !GSE3!+ string in MetaData.Help",
      () => {
        const sequence = exampleSequence();
        sequence.MetaData.Help = SEALED;
        return { kind: "sequence", value: sequence };
      },
    ],
    [
      "a !GSE3!+ string as an Action macro",
      () => {
        const sequence = exampleSequence();
        sequence.Versions["1"]!.Actions = [
          { Type: "Action", type: "macro", macro: SEALED },
        ] as unknown as GseBlock[];
        return { kind: "sequence", value: sequence };
      },
    ],
    [
      "a !GSE3!+ string in an unknown top-level field",
      () => {
        const sequence = exampleSequence() as Sequence & Record<string, unknown>;
        sequence["ArchitectFuture"] = SEALED;
        return { kind: "sequence", value: sequence };
      },
    ],
    [
      "a collection member whose MetaData.noExport is true",
      () => {
        const member = exampleSequence();
        member.MetaData.noExport = true;
        return {
          kind: "collection",
          value: collection({ Sequences: { Sealed: member }, ElementCount: 1 }),
        };
      },
    ],
    [
      "a collection member whose MetaData.noExport is 1",
      () => {
        const member = exampleSequence();
        (member.MetaData as Record<string, unknown>)["noExport"] = 1;
        return {
          kind: "collection",
          value: collection({ Sequences: { Sealed: member }, ElementCount: 1 }),
        };
      },
    ],
  ])("encode refuses %s with ProtectedContentError (M1-03)", (_label, build) => {
    const { kind, value } = build();
    expect(thrown(() => encode(kind, value))).toBeInstanceOf(ProtectedContentError);
  });

  it.fails("a collection member's MetaData.Checksum is absent on the wire (M1-03)", () => {
    const member = exampleSequence();
    member.MetaData.Checksum = "v1:0badf00d";
    const encoded = encode(
      "collection",
      collection({ Sequences: { DemoArcane: member }, ElementCount: 1 }),
    );
    const keys = [...mapEntries(cborOfExport(encoded))].map((entry) => keyText(entry.key));
    expect(keys).toContain("DemoArcane"); // the member itself is there
    expect(keys).not.toContain("Checksum");
  });
});

describe("decode rules — decoded item count is capped (M4)", () => {
  it.fails(
    "4 MiB of empty maps in one Actions array is a typed error with heap growth under 128 MiB (M1-03)",
    () => {
      // Synthetic, hand-built CBOR: ["x", {MetaData={Name="x"}, Versions={[1]={Actions={ {} × n }}}}]
      // with n chosen so the whole item is exactly 4,194,304 bytes: inside the
      // inflated cap, so the 262,144-item cap is what has to stop it.
      const shell = (actions: CborNode): Buffer =>
        Buffer.from(
          writeCbor(
            cborOf([
              "x",
              {
                MetaData: { Name: "x" },
                Versions: new Map([[1, { Actions: new RawCbor(actions) }]]),
              },
            ]),
          ),
        );
      expect(() => walkCbor(shell({ major: 4, items: [{ major: 5, entries: [] }] }))).not.toThrow();
      const empty = shell({ major: 4, items: [] });
      expect(empty[empty.length - 1]).toBe(0x80); // Actions is the last item written
      const prefix = empty.subarray(0, empty.length - 1);
      const count = MAX_INFLATED_BYTES - prefix.length - 5;
      const header = Buffer.from([0x9a, 0, 0, 0, 0]);
      header.writeUInt32BE(count, 1);
      const cbor = Buffer.concat([prefix, header, Buffer.alloc(count, 0xa0)]);
      expect(cbor.length).toBe(MAX_INFLATED_BYTES);
      expect(count).toBeGreaterThan(262_144);
      const input = exportOfBytes(deflateRawSync(cbor, { level: 9 }));
      expect(input.length).toBeLessThan(MAX_ENCODED_CHARS);

      const before = process.memoryUsage().heapUsed;
      const error = thrown(() => decode(input));
      const growth = process.memoryUsage().heapUsed - before;
      expect(isTypedCodecError(error), String(error)).toBe(true);
      expect(error).not.toBeInstanceOf(SizeLimitError);
      expect(growth).toBeLessThan(128 * MiB);
    },
    60_000,
  );
});

describe("decode rules — nested exports are never decoded recursively (M5)", () => {
  it.fails(
    "a collection of 16 !GSE3! member strings that each inflate to 4 MiB keeps them as strings or throws typed, within 32 MiB of arrayBuffers (M1-03)",
    () => {
      // Synthetic: each member is the fixture with MetaData.Help grown until its
      // CBOR is exactly 4,194,304 bytes, as a !GSE3! string of a few KB.
      const member = gse3StringOf(exampleCborWithHelp(helpLengthForCborBytes(MAX_INFLATED_BYTES)));
      const names = Array.from({ length: 16 }, (_, i) => `Bomb${String(i + 1).padStart(2, "0")}`);
      const input = collectionExport({
        Sequences: Object.fromEntries(names.map((name) => [name, member])),
        ElementCount: names.length,
      });
      expect(input.length).toBeLessThan(MAX_ENCODED_CHARS);

      const before = process.memoryUsage().arrayBuffers;
      let outcome: unknown;
      try {
        outcome = decode(input);
      } catch (error) {
        outcome = error;
      }
      const growth = process.memoryUsage().arrayBuffers - before;
      if (outcome instanceof Error) {
        expect(isTypedCodecError(outcome), String(outcome)).toBe(true);
      } else {
        const sequences = ((outcome as DecodedGseObject).value as Record<string, unknown>)[
          "Sequences"
        ] as Record<string, unknown>;
        for (const name of names) expect(sequences[name]).toBe(member);
      }
      expect(growth).toBeLessThan(32 * MiB);
    },
    60_000,
  );
});

describe("decode and encode rules — empty and oversized edges (Low)", () => {
  it.fails.each<[string, () => string]>([
    ["1,048,576 spaces", () => " ".repeat(MAX_ENCODED_CHARS)],
    ["the empty string", () => ""],
  ])("%s is a typed error and never SizeLimitError (M1-03)", (_label, build) => {
    // Hand-built, at or under the input cap.
    const error = thrown(() => decode(build()));
    expect(isTypedCodecError(error), String(error)).toBe(true);
    expect(error).not.toBeInstanceOf(SizeLimitError);
  });

  it.fails("!GSE3! followed by 1,048,570 spaces is MalformedExportError (M1-03)", () => {
    // Hand-built: a prefix and a whitespace-only body, exactly at the input cap.
    const input = `!GSE3!${" ".repeat(MAX_ENCODED_CHARS - 6)}`;
    expect(input).toHaveLength(MAX_ENCODED_CHARS);
    expect(thrown(() => decode(input))).toBeInstanceOf(MalformedExportError);
  });

  it.fails(
    "encode refuses an export longer than 1,048,576 characters with SizeLimitError(encoded) (M1-03)",
    () => {
      // Synthetic: 1,100,000 characters of deterministic pseudo-random Base64
      // text as MetaData.Help. A repeated "a" would deflate to about 1 KB and
      // never reach the cap, so the text has to be incompressible.
      const help = pseudoRandomBase64(1_100_000);
      expect(gse3StringOf(Buffer.from(help)).length).toBeGreaterThan(MAX_ENCODED_CHARS);
      const sequence = exampleSequence();
      sequence.MetaData.Help = help;
      const error = thrown(() => encode("sequence", sequence));
      expect(error).toBeInstanceOf(SizeLimitError);
      expect((error as SizeLimitError).limit).toBe("encoded");
    },
    60_000,
  );
});

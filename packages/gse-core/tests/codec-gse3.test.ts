import { readdirSync } from "node:fs";
import { deflateRawSync, inflateRawSync, inflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  decode,
  encode,
  MalformedExportError,
  NotImplementedError,
  ProtectedContentError,
  SequenceSchema,
  SizeLimitError,
  UnknownPrefixError,
  type Collection,
  type DecodedGseObject,
  type GseBlock,
  type Sequence,
} from "../src/index";
import { LegacyDecodeError } from "../src/codec/legacy/index";
import {
  asArray,
  asMap,
  type CborNode,
  cborOfExport,
  gse3StringOf,
  keyText,
  mapEntries,
  mapGet,
  mapGetInteger,
  setMapValue,
  writeCbor,
} from "./helpers/cbor-walk";
import {
  example,
  EXAMPLE_FILE,
  exampleBody,
  exampleCborWithHelp,
  exampleSequence,
  exampleTree,
  exportOfLength,
  FIXTURE_DIR,
  type FixtureRow,
  helpLengthForCborBytes,
  integerKeysOf,
  MAX_ENCODED_CHARS,
  MAX_INFLATED_BYTES,
  readFixture,
  readFixtureIndex,
  sequenceTableOf,
  thrown,
} from "./helpers/gse3-inputs";

/**
 * Graders for `codec/gse3.ts` — ticket M1-03T, flipped by M1-03.
 *
 * Every expectation comes from `docs/GSE_FORMAT.md` §1 and §3, ADR-0004 and
 * `.claude/rules/gse-core.md`, never from running an implementation.
 *
 * Evidence: the only fixture today is the §1.4 verified example, which is
 * **synthetic** (off-client Python pipeline). It is structure evidence, not
 * proof of in-game acceptance. The round-trip grader iterates the fixture
 * index in `fixtures/README.md`, so real captures (M0-04) join it without an
 * edit here.
 *
 * Byte-level claims are read with Node's zlib/Base64 and the reference reader
 * in `tests/helpers/cbor-walk.ts`, not with the codec under test.
 *
 * Inputs labelled "hand-built" are tiny strings typed into this file to
 * exercise a refusal path. Inputs labelled "synthetic, hand-built" are the
 * §1.4 fixture's CBOR read with the reference reader, altered as the comment
 * says, re-serialised with the reference writer and raw-deflated with Node.
 * Neither is a capture, and neither proves a wire-format claim on its own.
 */

const KINDS: readonly string[] = ["sequence", "collection", "variable", "macro"];
/** `docs/GSE_FORMAT.md` §2.3: six block `Type`s. */
const DOCUMENTED_BLOCK_TYPES = ["Action", "Repeat", "Pause", "Loop", "If", "Embed"];

const INDEX = readFixtureIndex();
// Collection-time integrity: an empty or drifting index would make the
// round-trip grader vacuous, so it is a suite error, not a skipped test.
if (INDEX.length === 0) throw new Error("fixture index is empty; the round-trip grader needs rows");
for (const file of readdirSync(FIXTURE_DIR).filter((f) => /\.(gse3|legacy)$/.test(f))) {
  if (!INDEX.some((row) => row.file === file)) {
    throw new Error(`fixture ${file} has no row in fixtures/README.md`);
  }
}
for (const row of INDEX) {
  if (!KINDS.includes(row.kind)) {
    throw new Error(`fixture ${row.file} has unknown kind ${JSON.stringify(row.kind)}`);
  }
}

if (!INDEX.some((row) => row.file === EXAMPLE_FILE && row.consent === "synthetic")) {
  throw new Error(`${EXAMPLE_FILE} must be indexed with consent: synthetic`);
}

/**
 * Fields the encoder owns on export (ADR-0004): `Checksum` is omitted,
 * `Dependencies` recomputed, `GSEVersion` set. They sit outside round-trip
 * equality; everything else must survive untouched.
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
      if (record["objectType"] === "VARIABLE") delete record["Dependencies"];
      Object.values(record).forEach(visit);
    }
  };
  visit(copy);
  return copy;
}

describe("!GSE3! codec — the §1.4 verified example (synthetic)", () => {
  it.fails("decodes to the documented sequence shape (M1-03)", () => {
    const decoded: DecodedGseObject = decode(example());
    expect(decoded.kind).toBe("sequence");
    const sequence = decoded.value as Sequence;

    // `["DemoArcane", {...}]`. An independent stdlib decode of this fixture
    // (base64 → raw inflate → CBOR walk, 2026-09-13) shows the table itself
    // carries MetaData.Name = "DemoArcane", matching the envelope element.
    expect(sequence.MetaData.Name).toBe("DemoArcane");

    // `Versions={[1]={...}}` — one version under integer key 1, modelled as
    // the canonical decimal record key "1" (src/schema/integer-keys.ts).
    expect(Object.keys(sequence.Versions)).toEqual(["1"]);
    const version = sequence.Versions["1"];
    expect(version?.Label).toBe("Default");
    expect(version?.InbuiltVariables).toEqual({ Combat: false });

    // `Actions={…}` — an array of blocks, each one of the six documented Types.
    expect(Array.isArray(version?.Actions)).toBe(true);
    expect(version?.Actions?.length).toBeGreaterThan(0);
    for (const block of version?.Actions ?? []) {
      expect(DOCUMENTED_BLOCK_TYPES).toContain(block.Type);
    }

    // `WeakAuras={}` — present and empty.
    expect(sequence.WeakAuras).toBeDefined();
    expect(Object.keys(sequence.WeakAuras as object)).toHaveLength(0);
  });
});

describe("!GSE3! codec — prefixes", () => {
  it.fails("strips exactly the six prefix characters and nothing more (M1-03)", () => {
    // Six stripped: the fixture decodes. Seven would eat a Base64 character.
    expect(decode(example()).kind).toBe("sequence");
    // Five stripped (GSE's own off-by-one, §1.2) plus a lenient Base64 would
    // swallow an extra "!". We strip six, and Base64 is strict (RFC 4648 §3.3).
    expect(thrown(() => decode(`!GSE3!!${exampleBody()}`))).toBeInstanceOf(MalformedExportError);
  });

  // Hand-built: the real §1.4 payload behind a prefix GSE does not produce.
  it.fails.each(["!GSE9!", "!GSE4!", "!GSE2!"])(
    "%s throws UnknownPrefixError naming the prefix (M1-03)",
    (prefix) => {
      const error = thrown(() => decode(`${prefix}${exampleBody()}`));
      expect(error).toBeInstanceOf(UnknownPrefixError);
      expect((error as UnknownPrefixError).prefix).toBe(prefix);
      expect((error as Error).message).toContain(prefix);
    },
  );

  // Hand-built, NOT real protected envelopes (§1.5): we never hold one.
  it.fails.each<[string, () => string]>([
    ["the bare prefix", () => "!GSE3!+"],
    ["a keyId byte and a zero nonce", () => "!GSE3!+AAAAAAAAAAAAAAAA"],
    ["a valid !GSE3! payload behind the +", () => `!GSE3!+${exampleBody()}`],
  ])("!GSE3!+ with %s throws ProtectedContentError (M1-03)", (_label, input) => {
    const error = thrown(() => decode(input()));
    expect(error).toBeInstanceOf(ProtectedContentError);
    expect(error).not.toBeInstanceOf(UnknownPrefixError);
  });

  // Stable across M1-04 (conductor ruling, 2026-09-13): decode() routes a
  // string with no prefix to codec/legacy/. Until M1-04 that route throws
  // NotImplementedError("M1-04"); afterwards a string the legacy pipeline
  // cannot decode throws LegacyDecodeError. None of these inputs is a legacy
  // export — M1-04T owns real ones — so both states are a throw.
  it.fails.each<[string, string]>([
    ["the §1.6 6-bit alphabet", "aBcDeFgHiJkLmNoP0123456789()"],
    ["a single alphabet character", "a"],
    ["legacy-alphabet prose", "notAnExportString"],
  ])(
    "a no-prefix string (%s, hand-built) routes to the legacy decoder (M1-03)",
    (_label, input) => {
      const error = thrown(() => decode(input));
      expect(error).not.toBeInstanceOf(UnknownPrefixError);
      expect(error).not.toBeInstanceOf(ProtectedContentError);
      const routedToLegacy =
        error instanceof LegacyDecodeError ||
        (error instanceof NotImplementedError && error.ticket === "M1-04");
      expect(
        routedToLegacy,
        `expected LegacyDecodeError or NotImplementedError("M1-04"), got ${String(error)}`,
      ).toBe(true);
    },
  );
});

describe("!GSE3! codec — Base64 and DEFLATE layers", () => {
  it.fails("emits standard, padded RFC 4648 Base64 after the prefix (M1-03)", () => {
    const encoded = encode("sequence", exampleSequence());
    expect(encoded.startsWith("!GSE3!")).toBe(true);
    expect(encoded.startsWith("!GSE3!+")).toBe(false);
    const body = encoded.slice(6);
    expect(body).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(body.length % 4).toBe(0);
    expect(Buffer.from(body, "base64").toString("base64")).toBe(body);
  });

  it.fails("emits raw DEFLATE (RFC 1951) with no zlib header (M1-03)", () => {
    const encoded = encode("sequence", exampleSequence());
    const compressed = Buffer.from(encoded.slice(6), "base64");
    expect(() => inflateRawSync(compressed)).not.toThrow();
    expect(() => inflateSync(compressed)).toThrow();
    // What inflates is exactly one well-formed CBOR item.
    expect(() => cborOfExport(encoded)).not.toThrow();
  });

  // The fixture's own CBOR, re-deflated by Node at other levels (0 = stored
  // blocks): the decoder must be a real raw inflater, not tied to one stream.
  it.fails.each([0, 1, 9])("accepts raw DEFLATE at compression level %i (M1-03)", (level) => {
    const cbor = inflateRawSync(Buffer.from(exampleBody(), "base64"));
    const recompressed = `!GSE3!${deflateRawSync(cbor, { level }).toString("base64")}`;
    expect(decode(recompressed)).toEqual(decode(example()));
  });

  // Conductor ruling, 2026-09-13: decode() trims the pasted string, then drops
  // ASCII whitespace (space, \t, \r, \n) inside the Base64 body — players paste
  // wrapped strings from Discord and forums. Anything else outside the
  // alphabet, and missing padding, is MalformedExportError.
  const wrapEvery = (text: string, width: number, newline: string): string =>
    (text.match(new RegExp(`.{1,${width}}`, "g")) ?? []).join(newline);

  it.fails.each<[string, () => string]>([
    ["a trailing newline", () => `${example()}\n`],
    ["a trailing CRLF", () => `${example()}\r\n`],
    ["leading spaces", () => `   ${example()}`],
    ["a leading tab and trailing spaces", () => `\t${example()}  `],
    ["a line break every 76 characters", () => `${wrapEvery(example(), 76, "\n")}\n`],
    ["a CRLF every 76 characters", () => wrapEvery(example(), 76, "\r\n")],
    [
      "spaces and a tab inside the body",
      () => `!GSE3!${exampleBody().replace(/^(.{40})/, "$1 \t ")}`,
    ],
  ])("decodes the §1.4 fixture pasted with %s to the same model (M1-03)", (_label, pasted) => {
    const input = pasted();
    expect(input).not.toBe(example());
    expect(decode(input)).toEqual(decode(example()));
  });

  it.fails.each<[string, string]>([
    ["-", "-"],
    ["_", "_"],
    ["*", "*"],
    ["U+00A0 no-break space", "\u00a0"],
    ["form feed", "\f"],
    ["vertical tab", "\v"],
  ])(
    "rejects %s inserted at body character 20 with MalformedExportError (M1-03)",
    (_label, character) => {
      // Synthetic: the fixture body with one character INSERTED, not replaced, so a
      // decoder that skips non-alphabet characters would recover the valid body
      // and fail this grader (code review of PR #17; security review H4).
      const body = exampleBody();
      const corrupted = `!GSE3!${body.slice(0, 20)}${character}${body.slice(20)}`;
      expect(corrupted.replace(character, "")).toBe(example());
      expect(thrown(() => decode(corrupted))).toBeInstanceOf(MalformedExportError);
    },
  );

  it.fails.each<[string, (unpadded: string) => string]>([
    ["bare", (unpadded) => `!GSE3!${unpadded}`],
    ["with a trailing newline", (unpadded) => `!GSE3!${unpadded}\n`],
  ])("rejects unpadded Base64 (%s) with MalformedExportError (M1-03)", (_label, build) => {
    const body = exampleBody();
    expect(body.endsWith("=")).toBe(true); // the §1.4 body is padded
    expect(thrown(() => decode(build(body.replace(/=+$/, ""))))).toBeInstanceOf(
      MalformedExportError,
    );
  });
});

describe("!GSE3! codec — size caps", () => {
  // Conductor ruling, 2026-09-13 (recorded in docs/GSE_FORMAT.md): the input
  // string is capped at 1 MiB characters — the whole string as given, prefix
  // included, checked before Base64 decoding — and the inflated payload at
  // 4 MiB bytes, checked during inflate. Synthetic builders
  // (exampleCborWithHelp, helpLengthForCborBytes, exportOfLength) live in
  // tests/helpers/gse3-inputs.ts.

  it.fails(
    "decodes a valid export of 1,048,574 characters, the longest padded Base64 under the cap (M1-03)",
    () => {
      const { encoded, helpLength } = exportOfLength(MAX_ENCODED_CHARS - 2);
      const decoded = decode(encoded);
      expect(decoded.kind).toBe("sequence");
      expect((decoded.value as Sequence).MetaData.Help).toHaveLength(helpLength);
    },
  );

  it.fails(
    "applies the cap to the raw pasted string: that export plus three trailing newlines throws SizeLimitError(encoded) (M1-03)",
    () => {
      // Whitespace would be stripped by normalisation, but the cap is checked first.
      const { encoded } = exportOfLength(MAX_ENCODED_CHARS - 2);
      const pasted = `${encoded}\n\n\n`;
      expect(pasted).toHaveLength(MAX_ENCODED_CHARS + 1);
      const error = thrown(() => decode(pasted));
      expect(error).toBeInstanceOf(SizeLimitError);
      expect((error as SizeLimitError).limit).toBe("encoded");
      expect((error as SizeLimitError).max).toBe(MAX_ENCODED_CHARS);
    },
  );

  it.fails(
    "an input of exactly 1,048,576 characters passes the cap and fails later as MalformedExportError (M1-03)",
    () => {
      // Hand-built. 6 prefix + 1,048,570 Base64 characters is not a multiple of
      // four, so no valid export has this length: it must get past the size
      // check and be refused by strict Base64 instead.
      const atLimit = `!GSE3!${"A".repeat(MAX_ENCODED_CHARS - 6)}`;
      expect(atLimit).toHaveLength(MAX_ENCODED_CHARS);
      const error = thrown(() => decode(atLimit));
      expect(error).not.toBeInstanceOf(SizeLimitError);
      expect(error).toBeInstanceOf(MalformedExportError);
    },
  );

  it.fails(
    "an input of 1,048,577 characters throws SizeLimitError(encoded, 1048576) (M1-03)",
    () => {
      // Hand-built, one character over.
      const overLimit = `!GSE3!${"A".repeat(MAX_ENCODED_CHARS - 5)}`;
      expect(overLimit).toHaveLength(MAX_ENCODED_CHARS + 1);
      const error = thrown(() => decode(overLimit));
      expect(error).toBeInstanceOf(SizeLimitError);
      expect((error as SizeLimitError).limit).toBe("encoded");
      expect((error as SizeLimitError).max).toBe(MAX_ENCODED_CHARS);
    },
  );

  it.fails(
    "a valid export of 1,048,578 characters, the shortest over the cap, throws SizeLimitError(encoded) (M1-03)",
    () => {
      const { encoded } = exportOfLength(MAX_ENCODED_CHARS + 2);
      const error = thrown(() => decode(encoded));
      expect(error).toBeInstanceOf(SizeLimitError);
      expect((error as SizeLimitError).limit).toBe("encoded");
      expect((error as SizeLimitError).max).toBe(MAX_ENCODED_CHARS);
    },
  );

  it.fails("decodes a payload that inflates to exactly 4,194,304 bytes (M1-03)", () => {
    const helpLength = helpLengthForCborBytes(MAX_INFLATED_BYTES);
    const encoded = gse3StringOf(exampleCborWithHelp(helpLength));
    expect(encoded.length).toBeLessThan(MAX_ENCODED_CHARS);
    const decoded = decode(encoded);
    expect(decoded.kind).toBe("sequence");
    expect((decoded.value as Sequence).MetaData.Help).toHaveLength(helpLength);
  });

  it.fails(
    "a payload that inflates to 4,194,305 bytes throws SizeLimitError(inflated, 4194304) (M1-03)",
    () => {
      const cbor = exampleCborWithHelp(helpLengthForCborBytes(MAX_INFLATED_BYTES) + 1);
      expect(cbor.length).toBe(MAX_INFLATED_BYTES + 1);
      const encoded = gse3StringOf(cbor);
      expect(encoded.length).toBeLessThan(MAX_ENCODED_CHARS);
      const error = thrown(() => decode(encoded));
      expect(error).toBeInstanceOf(SizeLimitError);
      expect((error as SizeLimitError).limit).toBe("inflated");
      expect((error as SizeLimitError).max).toBe(MAX_INFLATED_BYTES);
    },
  );

  it.fails("stops a 64 MiB DEFLATE bomb with SizeLimitError(inflated) (M1-03)", () => {
    // 64 MiB of zeros deflates to a small input; the cap must be on output.
    const bomb = `!GSE3!${deflateRawSync(Buffer.alloc(64 * 1024 * 1024)).toString("base64")}`;
    expect(bomb.length).toBeLessThan(MAX_ENCODED_CHARS);
    const error = thrown(() => decode(bomb));
    expect(error).toBeInstanceOf(SizeLimitError);
    expect((error as SizeLimitError).limit).toBe("inflated");
    expect((error as SizeLimitError).max).toBe(MAX_INFLATED_BYTES);
  });
});

describe("!GSE3! codec — integer keys on the wire (byte inspection)", () => {
  it.fails.each([[["1"]], [["1", "2"]], [["1", "3"]]])(
    "Versions keyed %j is a CBOR map with unsigned-integer keys and array Actions (M1-03)",
    (keys) => {
      const sequence = exampleSequence();
      const only = sequence.Versions["1"];
      if (!only) throw new Error("the example has no Versions[1]");
      sequence.Versions = Object.fromEntries(keys.map((key) => [key, structuredClone(only)]));

      const versions = mapGet(sequenceTableOf(encode("sequence", sequence)), "Versions");
      // §8: emit a map always, even when the keys are gapless from 1.
      expect(versions.major).toBe(5);
      expect(integerKeysOf(versions, "Versions").sort((a, b) => a - b)).toEqual(keys.map(Number));
      for (const [, version] of asMap(versions, "Versions")) {
        expect(mapGet(version, "Actions").major).toBe(4);
      }
    },
  );

  // Conductor ruling, 2026-09-13 (recorded in docs/GSE_FORMAT.md): the client
  // may serialise a gapless integer-keyed table as a CBOR array. decode()
  // normalises it into the record model; the schema itself stays strict.
  it.fails.each([1, 2])(
    "decode accepts Versions as a gapless CBOR array of %i, normalises it to integer keys, and encode emits a map (M1-03)",
    (n) => {
      // Synthetic, hand-built: the §1.4 fixture's CBOR, Versions[1] repeated
      // n times, written once as a map keyed 1..n and once as a CBOR array.
      const tree = exampleTree();
      const table = asArray(tree, "top level")[1];
      const first = mapGetInteger(mapGet(table, "Versions"), 1, "Versions");
      const versions = Array.from({ length: n }, () => first);
      const keys = versions.map((_, i) => i + 1);

      setMapValue(table, "Versions", {
        major: 5,
        entries: versions.map((v, i): [CborNode, CborNode] => [{ major: 0, value: i + 1 }, v]),
      });
      const mapShaped = gse3StringOf(writeCbor(tree));
      setMapValue(table, "Versions", { major: 4, items: versions });
      const arrayShaped = gse3StringOf(writeCbor(tree));
      expect(arrayShaped).not.toBe(mapShaped);

      const fromArray = decode(arrayShaped);
      expect(fromArray).toEqual(decode(mapShaped));
      const model = fromArray.value as Sequence;
      expect(Object.keys(model.Versions)).toEqual(keys.map(String));
      // Normalised by the codec, not tolerated by the schema.
      expect(
        SequenceSchema.safeParse({ ...model, Versions: Object.values(model.Versions) }).success,
      ).toBe(false);

      const emitted = mapGet(sequenceTableOf(encode(fromArray.kind, fromArray.value)), "Versions");
      expect(emitted.major).toBe(5);
      expect(integerKeysOf(emitted, "Versions").sort((a, b) => a - b)).toEqual(keys);
    },
  );

  it.fails(
    "Loop children and If branches keep unsigned-integer keys beside string config (M1-03)",
    () => {
      const sequence = exampleSequence();
      const loop = {
        1: { Type: "Action", type: "macro", macro: "/cast 133" },
        2: { Type: "Pause", Clicks: 2 },
        Type: "Loop",
        Repeat: "3",
        StepFunction: "Sequential",
      } as unknown as GseBlock;
      const branch = {
        1: [{ Type: "Action", type: "macro", macro: "/cast 133" }],
        2: [{ Type: "Action", type: "macro", macro: "/cast 116" }],
        Type: "If",
        Variable: "=GSE.V.Probe()",
      } as unknown as GseBlock;
      sequence.Versions["1"]!.Actions = [loop, branch];

      const version = mapGetInteger(
        mapGet(sequenceTableOf(encode("sequence", sequence)), "Versions"),
        1,
        "Versions",
      );
      const [loopNode, ifNode] = asArray(mapGet(version, "Actions"), "Versions[1].Actions");

      const cases: [string, CborNode | undefined, string[]][] = [
        ["Loop", loopNode, ["Repeat", "StepFunction", "Type"]],
        ["If", ifNode, ["Type", "Variable"]],
      ];
      for (const [type, node, config] of cases) {
        expect(keyText(mapGet(node, "Type", type))).toBe(type);
        const entries = asMap(node, type);
        const integer = entries
          .filter(([k]) => k.major === 0)
          .map(([k]) => (k as { value: number }).value);
        const strings = entries
          .map(([k]) => keyText(k))
          .filter((k): k is string => k !== undefined);
        expect(
          integer.sort((a, b) => a - b),
          `${type} child keys`,
        ).toEqual([1, 2]);
        expect(strings.sort(), `${type} config keys`).toEqual(config);
        expect(entries).toHaveLength(config.length + 2);
      }
      // If branches are arrays of blocks.
      expect(mapGetInteger(ifNode, 1, "If[1]").major).toBe(4);
      expect(mapGetInteger(ifNode, 2, "If[2]").major).toBe(4);
    },
  );
});

describe("!GSE3! codec — export-managed MetaData", () => {
  // ADR-0004 and conductor ruling, 2026-09-13: encode always emits the number
  // 3300 — the lowest version that accepts our output (§1.8: > 3200) — even
  // when the model holds a higher one.
  it.fails.each<[string, number | undefined]>([
    ["absent", undefined],
    ["0", 0],
    ["3100", 3100],
    ["3300", 3300],
    ["3307", 3307],
  ])(
    "emits GSEVersion as the unsigned integer 3300 when the model's is %s (M1-03)",
    (_label, input) => {
      const sequence = exampleSequence();
      if (input === undefined) delete sequence.MetaData.GSEVersion;
      else sequence.MetaData.GSEVersion = input;

      const encoded = encode("sequence", sequence);
      // On the wire: CBOR major type 0 holding 3300, not a string or a float.
      expect(mapGet(mapGet(sequenceTableOf(encoded), "MetaData"), "GSEVersion")).toEqual({
        major: 0,
        value: 3300,
      });
      expect((decode(encoded).value as Sequence).MetaData.GSEVersion).toBe(3300);
    },
  );

  it.fails.each(["v1:0badf00d", "v2:AAAA", "no_checksum"])(
    "never emits a Checksum, even when the input carries %s (M1-03)",
    (checksum) => {
      const sequence = exampleSequence();
      sequence.MetaData.Checksum = checksum;
      // Positive control: an unmodelled MetaData key is carried, so the
      // omission is specific to Checksum and not a dropped-field bug.
      (sequence.MetaData as Record<string, unknown>)["ArchitectProbe"] = "kept";

      const encoded = encode("sequence", sequence);
      const keys = [...mapEntries(cborOfExport(encoded))].map((entry) => keyText(entry.key));
      expect(keys).not.toContain("Checksum");
      expect(keys).toContain("ArchitectProbe");
      const meta = (decode(encoded).value as Sequence).MetaData as Record<string, unknown>;
      expect(meta).not.toHaveProperty("Checksum");
      expect(meta["ArchitectProbe"]).toBe("kept");
    },
  );

  it.fails(
    "populates MetaData.Dependencies as sorted, de-duplicated arrays, replacing stale input (M1-03)",
    () => {
      const sequence = exampleSequence();
      sequence.MetaData.Dependencies = {
        Variables: ["Stale"],
        Sequences: ["Stale"],
        Macros: ["Stale"],
      };
      // One reference per documented scanner pattern (§4.1, Utils.lua:982-1027),
      // out of order and with a duplicate.
      sequence.Versions["1"]!.Actions = [
        { Type: "Action", type: "macro", macro: "=GSE.V.Zeta()" },
        { Type: "Action", type: "macro", macro: '/run local x = GSE.V["Alpha"]' },
        { Type: "Action", type: "macro", macro: "=GSE.V.Zeta()" },
        { Type: "Embed", Sequence: "ZSeq" },
        { Type: "Embed", Sequence: "ASeq" },
        {
          Type: "Action",
          type: "macro",
          macro: '/run PickupMacro(GetMacroIndexByName("MyMacro"))',
        },
        { Type: "Action", type: "macro", macro: "/run GetMacroInfo('BMacro')" },
      ] as unknown as GseBlock[];
      const expected = {
        Variables: ["Alpha", "Zeta"],
        Sequences: ["ASeq", "ZSeq"],
        Macros: ["BMacro", "MyMacro"],
      };

      const encoded = encode("sequence", sequence);
      expect((decode(encoded).value as Sequence).MetaData.Dependencies).toEqual(expected);
      const deps = mapGet(mapGet(sequenceTableOf(encoded), "MetaData"), "Dependencies");
      for (const [name, list] of Object.entries(expected)) {
        const items = asArray(mapGet(deps, name, `Dependencies.${name}`), `Dependencies.${name}`);
        expect(items.map((item) => keyText(item))).toEqual(list);
      }
    },
  );
});

describe("!GSE3! codec — protected content is never re-emitted", () => {
  it.fails("refuses to encode a sequence marked MetaData.noExport (M1-03)", () => {
    const sequence = exampleSequence();
    sequence.MetaData.noExport = true;
    expect(thrown(() => encode("sequence", sequence))).toBeInstanceOf(ProtectedContentError);
  });

  it.fails("refuses to encode a collection carrying a !GSE3!+ member (M1-03)", () => {
    // Hand-built member string, not a real envelope.
    const collection = {
      Sequences: { Sealed: "!GSE3!+AAAAAAAAAAAAAAAA" },
      ElementCount: 1,
    } as unknown as Collection;
    expect(thrown(() => encode("collection", collection))).toBeInstanceOf(ProtectedContentError);
  });

  it.fails(
    "encodes a plain collection as {type=COLLECTION, payload} with raw member tables (M1-03)",
    () => {
      // Positive control for the refusal above, shaped per §3.
      const collection = {
        Sequences: { DemoArcane: exampleSequence() },
        ElementCount: 1,
      } as Collection;
      const encoded = encode("collection", collection);
      const root = cborOfExport(encoded);
      expect(keyText(mapGet(root, "type"))).toBe("COLLECTION");
      const member = mapGet(mapGet(mapGet(root, "payload"), "Sequences"), "DemoArcane");
      // A raw table: not the [name, table] wrapper, not a nested !GSE3! string.
      expect(member.major).toBe(5);
      expect(
        integerKeysOf(mapGet(member, "Versions"), "payload.Sequences.DemoArcane.Versions"),
      ).toEqual([1]);
      expect(decode(encoded).kind).toBe("collection");
    },
  );
});

describe("!GSE3! codec — lossless for what we do not model", () => {
  it.fails(
    "carries unknown top-level, MetaData, Version and block keys and unknown block Types (M1-03)",
    () => {
      const sequence = exampleSequence() as Sequence & Record<string, unknown>;
      sequence["GSEDeltaFork"] = "probe-fork";
      sequence["ArchitectFutureTop"] = { nested: "value", count: 7 };
      (sequence.MetaData as Record<string, unknown>)["ArchitectFutureMeta"] = "kept";
      const version = sequence.Versions["1"]! as Record<string, unknown>;
      version["ArchitectFutureVersion"] = true;
      sequence.Versions["1"]!.Actions = [
        ...(sequence.Versions["1"]!.Actions ?? []),
        { Type: "Action", type: "macro", macro: "/cast 133", ArchitectFutureField: "x" },
        { Type: "FutureBlock", Anything: 1 },
      ] as GseBlock[];

      const again = decode(encode("sequence", sequence));
      expect(again.kind).toBe("sequence");
      expect(withoutExportManaged(again.value)).toEqual(withoutExportManaged(sequence));
    },
  );
});

describe("!GSE3! codec — every indexed fixture round-trips", () => {
  const gse3Rows = INDEX.filter((row) => row.file.endsWith(".gse3"));
  const legacyRows = INDEX.filter((row) => row.file.endsWith(".legacy"));

  const roundTrip = (row: FixtureRow): void => {
    const first = decode(readFixture(row.file));
    expect(first.kind).toBe(row.kind);

    const reencoded = encode(first.kind, first.value);
    expect(reencoded.startsWith("!GSE3!")).toBe(true);
    expect(reencoded.startsWith("!GSE3!+")).toBe(false);
    for (const { key, value, path } of mapEntries(cborOfExport(reencoded))) {
      const name = keyText(key);
      if (name === "Versions") integerKeysOf(value, path);
      if (name === "Actions") expect(value.major, path).toBe(4);
      expect(name, path).not.toBe("Checksum");
    }

    const second = decode(reencoded);
    expect(second.kind).toBe(first.kind);
    expect(withoutExportManaged(second.value)).toEqual(withoutExportManaged(first.value));
    // A fixed point after one export: nothing drifts on a second pass.
    expect(decode(encode(second.kind, second.value))).toEqual(second);
  };

  it.fails.each(gse3Rows)(
    "$file ($consent) decodes, re-encodes and decodes to structural equality (M1-03)",
    roundTrip,
  );

  if (legacyRows.length > 0) {
    it.fails.each(legacyRows)(
      "$file ($consent) decodes as legacy and re-encodes as !GSE3! to structural equality (M1-04)",
      roundTrip,
    );
  }
});

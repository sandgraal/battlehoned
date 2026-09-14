/**
 * Graders for the legacy (GSE ≤ 3.2.27) decoder, `src/codec/legacy/` — M1-04T.
 *
 * Every `it.fails` names M1-04, the ticket that flips it. Expectations come
 * from reading the sources below, never from the code under test:
 *
 * - 6-bit text: GSE `GSE/API/Serialisation.lua:8-198` at `f336a08d` (the parent
 *   of `dc4fffd8`, where the legacy pipeline was deleted); identical in
 *   `GSE_2.4.10` `Serialisation.lua:8-87`. GSE is All Rights Reserved: read
 *   and cited, never copied.
 * - LibCompress: `LibCompress.lua` (GPL-2.0) at WoWAddonMirrors/LibCompress
 *   `ebe8f389` (wowace svn trunk r83), the library GSE loaded (`.pkgmeta`).
 * - AceSerializer-3.0: `AceSerializer-3.0/AceSerializer-3.0.lua` at
 *   WoWUIDev/Ace3 `88e0a173`.
 * - GSE2 record shape: `GSE.EncodeMessage({sequenceName, sequence})` at
 *   `GSE_2.4.10` `GSE/API/Storage.lua:538`; keys and nesting after
 *   `Deprecated/OldSampleMacros/Paladin.lua` at `f336a08d` (structure only).
 *
 * **Every inline input is synthetic.** No real pre-3.2.28 capture exists yet
 * (M0-04). Short inputs are built by hand from the algorithms. The compressed
 * ones were produced off-client by running the public AceSerializer-3.0 and
 * LibCompress Lua, and each was checked against those libraries' own
 * `Deserialize` / `Decompress` before it was pasted here. They are structure
 * evidence, not proof of what the game emitted. The block at the bottom
 * decodes every `.legacy` row of the fixture index, so real captures join
 * automatically.
 *
 * The positions of `(` and `)` in the 6-bit alphabet are **verify**
 * (`docs/GSE_FORMAT.md` §8). Their graders are skipped, and every 6-bit string
 * below was chosen so it contains neither character.
 *
 * Review round 2 (`docs/GSE_FORMAT.md` §9 "Legacy decode rules", 2026-09-14)
 * lives beside this file in `legacy-decoder-bounds.test.ts`,
 * `legacy-decoder-ace-rules.test.ts` and `legacy-decoder-proto.test.ts`. Rows
 * here that §9 changed say so.
 */
import { describe, expect, it } from "vitest";

import {
  AceSerializerError,
  type AceTable,
  type AceValue,
  decodeLegacy,
  decodeLegacyBase64,
  decompressLibCompress,
  deserializeAce,
  LegacyDecodeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
} from "../src/codec/legacy/index";

// ---------------------------------------------------------------------------
// Helpers — test data construction only.

function bytes(...values: number[]): Uint8Array {
  return Uint8Array.from(values);
}

function hex(text: string): Uint8Array {
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(text.slice(2 * i, 2 * i + 2), 16);
  }
  return out;
}

/** Single-byte characters only. */
function ascii(text: string): Uint8Array {
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

/** A Lua table with explicit keys: `lua(["Type", "Action"], [1, "x"])`. */
function lua(...entries: [AceValue, AceValue][]): AceTable {
  return new Map(entries);
}

/** A Lua sequence `{ a, b, c }`: number keys from 1. */
function list(...values: AceValue[]): AceTable {
  return new Map(values.map((value, i): [AceValue, AceValue] => [i + 1, value]));
}

/** Run `fn`, require it to throw a `type` that is also a `LegacyDecodeError`. */
function caught<T extends Error>(fn: () => unknown, type: abstract new (...args: never[]) => T): T {
  let error: unknown;
  try {
    fn();
  } catch (thrown) {
    error = thrown;
  }
  expect(error).toBeInstanceOf(type);
  expect(error).toBeInstanceOf(LegacyDecodeError);
  // §9: legacy error messages stay under 200 characters.
  expect((error as Error).message.length).toBeLessThan(200);
  return error as T;
}

// ---------------------------------------------------------------------------
// Synthetic LibCompress streams (hex), produced by LibCompress r83.

/** `CompressLZW("ab" x 100)`: 81 bytes. */
const LZW_AB_100 =
  "026162fe0202fe0402fe0302fe0602fe0502fe0802fe0702fe0a02fe0902fe0c02fe0b02fe0e02fe0d02fe1002fe0f02fe1202fe1102fe1402fe1302fe1602fe1502fe1802fe1702fe1a02fe1902fe0502";

/** `CompressLZW("a" x 1000)`: 134 bytes that inflate to 1000. */
const LZW_A_1000 =
  "0261fe0202fe0302fe0402fe0502fe0602fe0702fe0802fe0902fe0a02fe0b02fe0c02fe0d02fe0e02fe0f02fe1002fe1102fe1202fe1302fe1402fe1502fe1602fe1702fe1802fe1902fe1a02fe1b02fe1c02fe1d02fe1e02fe1f02fe2002fe2102fe2202fe2302fe2402fe2502fe2602fe2702fe2802fe2902fe2a02fe2b02fe2c02fe0a02";

/** `CompressHuffman("aaaaaaaabbbbccd")`: header 03 03 0f 00 00. */
const HUFFMAN_SMALL = "03030f000063e5308b65b26a80aaed";

/** `CompressHuffman(("aab" x 334):sub(1, 1000))`: header 03 01 e8 03 00. */
const HUFFMAN_AAB_1000 =
  "0301e8030061166b9224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224";

// ---------------------------------------------------------------------------
// 6-bit text.

const LETTERS_AND_DIGITS = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

describe("legacy 6-bit text (GSE Serialisation.lua:8-198)", () => {
  // `<c>a` puts index(c) in the low six bits of the first byte and zero in
  // the top two, so it decodes to exactly one byte whose value is the index.
  it.fails.each([...LETTERS_AND_DIGITS].map((c, i): [string, number] => [c, i]))(
    "decodes '%s' as alphabet index %i (M1-04)",
    (character, index) => {
      expect(decodeLegacyBase64(`${character}a`)).toEqual(bytes(index));
    },
  );

  // verify (docs/GSE_FORMAT.md §8): "(" at 62 and ")" at 63 are read from
  // GSE's source but not yet confirmed against a real pre-3.2.28 export.
  // Unskip when M0-04 lands a real legacy capture.
  it.skip("decodes '(' as alphabet index 62 (M1-04; verify, blocked on M0-04)", () => {
    expect(decodeLegacyBase64("(a")).toEqual(bytes(62));
  });
  it.skip("decodes ')' as alphabet index 63 (M1-04; verify, blocked on M0-04)", () => {
    expect(decodeLegacyBase64(")a")).toEqual(bytes(63));
  });

  it.fails(
    "packs little-endian: each character sits above the bits already buffered (M1-04)",
    () => {
      // b(1) then b(1) << 6 = 65.
      expect(decodeLegacyBase64("bb")).toEqual(bytes(65));
      // bits 0-5 = 1, 6-11 = 0, 12-17 = 1: byte 0 = 1, byte 1 = 1 << 4 = 16.
      expect(decodeLegacyBase64("bab")).toEqual(bytes(1, 16));
    },
  );

  // n characters carry 6n bits; GSE.decodeB64 emits floor(6n / 8) whole bytes.
  // Rows 3, 4 and 6 straddle a whole 24-bit group. §9 refuses a length of
  // 1 mod 4 (the former rows 1 and 5): graded in legacy-decoder-bounds.test.ts.
  it.fails.each([
    [0, []],
    [2, [65]],
    [3, [65, 16]],
    [4, [65, 16, 4]],
    [6, [65, 16, 4, 65]],
    [7, [65, 16, 4, 65, 16]],
    [8, [65, 16, 4, 65, 16, 4]],
  ] as [number, number[]][])(
    "decodes %i characters to floor(6n / 8) bytes (M1-04)",
    (count, expected) => {
      const out = decodeLegacyBase64("b".repeat(count));
      expect(out).toHaveLength(Math.floor((6 * count) / 8));
      expect(out).toEqual(Uint8Array.from(expected));
    },
  );

  it.fails("decodes multi-byte strings, no prefix and no padding (M1-04)", () => {
    expect(decodeLegacyBase64("EfJxEb")).toEqual(ascii("^1^^"));
    expect(decodeLegacyBase64("EfJxtHuAE5f")).toEqual(ascii("^1^SHi^^"));
    expect(decodeLegacyBase64("aeGadqqb")).toEqual(bytes(0, 1, 2, 3, 4, 5));
  });
});

// ---------------------------------------------------------------------------
// LibCompress.

describe("LibCompress method dispatch (LibCompress.lua:780-814)", () => {
  it.fails("\\001 store returns everything after the method byte verbatim (M1-04)", () => {
    expect(decompressLibCompress(Uint8Array.from([1, ...ascii("^1^SHi^^")]))).toEqual(
      ascii("^1^SHi^^"),
    );
    expect(decompressLibCompress(bytes(1))).toEqual(new Uint8Array(0));
  });

  // LibCompress `encode` (lines 100-120): codes 1-249 are one byte; 0 and
  // 250-254 are 0xFF then value + 1; 255 and up are 0xFE then two base-255
  // digits, low first, each + 1. `decode` (124-137) inverts it.
  it.fails.each([
    ["code 0", "02ff01", [0]],
    ["code 1", "0201", [1]],
    ["code 249", "02f9", [249]],
    ["code 250", "02fffb", [250]],
    ["code 254", "02ffff", [254]],
    ["code 255", "02fe0102", [255]],
  ] as [string, string, number[]][])(
    "\\002 LZW decodes %s from its byte encoding (M1-04)",
    (_label, input, expected) => {
      expect(decompressLibCompress(hex(input))).toEqual(Uint8Array.from(expected));
    },
  );

  it.fails(
    "\\002 LZW resolves the code equal to the next dictionary index as w + w[1] (M1-04)",
    () => {
      // "a" (97), then code 256 before it exists: entry = "a" .. "a" (line 223).
      expect(decompressLibCompress(hex("0261fe0202"))).toEqual(ascii("aaa"));
    },
  );

  it.fails("\\002 LZW decodes a LibCompress stream (M1-04)", () => {
    expect(decompressLibCompress(hex(LZW_AB_100))).toEqual(ascii("ab".repeat(100)));
  });

  it.fails("\\003 Huffman decodes a four-symbol stream (M1-04)", () => {
    // Header (lines 632-636): method 3, symbols - 1 = 3, size 15 as 24-bit LE.
    expect([...hex(HUFFMAN_SMALL).slice(0, 5)]).toEqual([3, 3, 15, 0, 0]);
    expect(decompressLibCompress(hex(HUFFMAN_SMALL))).toEqual(ascii("aaaaaaaabbbbccd"));
  });

  it.fails("\\003 Huffman decodes a 1000-byte two-symbol stream (M1-04)", () => {
    expect([...hex(HUFFMAN_AAB_1000).slice(0, 5)]).toEqual([3, 1, 0xe8, 0x03, 0]);
    expect(decompressLibCompress(hex(HUFFMAN_AAB_1000))).toEqual(
      ascii("aab".repeat(334).slice(0, 1000)),
    );
  });

  it.fails.each([0, 4, 255])(
    "throws UnknownCompressionMethodError naming method byte %i (M1-04)",
    (methodByte) => {
      const error = caught(
        () => decompressLibCompress(bytes(methodByte, 0x61, 0x62, 0x63)),
        UnknownCompressionMethodError,
      );
      expect(error.name).toBe("UnknownCompressionMethodError");
      expect(error.methodByte).toBe(methodByte);
      expect(error.message).toMatch(new RegExp(`\\b${methodByte}\\b`));
    },
  );

  it.fails("throws UnknownCompressionMethodError for an empty payload (M1-04)", () => {
    // `string_byte("")` is nil: LibCompress reports "Unknown compression method (nil)".
    const error = caught(
      () => decompressLibCompress(new Uint8Array(0)),
      UnknownCompressionMethodError,
    );
    expect(error.methodByte).toBeUndefined();
  });
});

describe("LibCompress output caps", () => {
  const inflating: [string, "lzw" | "huffman", string, string][] = [
    ["LZW", "lzw", LZW_A_1000, "a".repeat(1000)],
    ["Huffman", "huffman", HUFFMAN_AAB_1000, "aab".repeat(334).slice(0, 1000)],
  ];

  // Positive control: the cap is inclusive.
  it.fails.each(inflating)(
    "%s output of exactly maxOutputBytes decodes (M1-04)",
    (_label, _method, stream, plain) => {
      expect(decompressLibCompress(hex(stream), { maxOutputBytes: 1000 })).toEqual(ascii(plain));
    },
  );

  it.fails.each(inflating)(
    "%s output one byte past maxOutputBytes throws LegacyOutputCapError (M1-04)",
    (label, method, stream) => {
      const error = caught(
        () => decompressLibCompress(hex(stream), { maxOutputBytes: 999 }),
        LegacyOutputCapError,
      );
      expect(error.name).toBe("LegacyOutputCapError");
      expect(error.method).toBe(method);
      expect(error.limit).toBe(999);
      expect(error.message).toMatch(new RegExp(label, "i"));
      expect(error.message).toMatch(/\b999\b/);
    },
  );

  // Reading: DecompressHuffman decodes until the size its header declares
  // (lines 636, 724-726), so a header over the cap is a stream that would
  // inflate past it. The reference library, fed this body, stops early when
  // input runs out and returns 1009 bytes; the cap must not depend on that.
  it.fails(
    "a Huffman header declaring more than maxOutputBytes throws LegacyOutputCapError (M1-04)",
    () => {
      const stream = hex(HUFFMAN_AAB_1000);
      stream.set([0xff, 0xff, 0xff], 2); // declared size 16 777 215
      const error = caught(
        () => decompressLibCompress(stream, { maxOutputBytes: 65536 }),
        LegacyOutputCapError,
      );
      expect(error.method).toBe("huffman");
      expect(error.limit).toBe(65536);
      expect(error.message).toMatch(/huffman/i);
      expect(error.message).toMatch(/\b65536\b/);
    },
  );
});

// ---------------------------------------------------------------------------
// AceSerializer-3.0.

describe("AceSerializer-3.0 tokens (AceSerializer-3.0.lua:136-257)", () => {
  it.fails("^1 then ^^ with nothing between yields no values (M1-04)", () => {
    expect(deserializeAce("^1^^")).toEqual([]);
  });

  it.fails("^S yields a string (M1-04)", () => {
    expect(deserializeAce("^1^SHello^^")).toEqual(["Hello"]);
  });

  // §9: `^N` accepts only finite decimal numbers. The infinity spellings
  // (`1.#INF`, `inf`, `-1.#INF`, `-inf`) are now refused, graded in
  // legacy-decoder-ace-rules.test.ts. `1e+20` is no longer graded: whether an
  // exponent-form integer past the safe-integer range is refused is open.
  it.fails.each([
    ["70", 70],
    ["0", 0],
    ["-12", -12],
    ["3.5", 3.5],
  ] as [string, number][])("^N%s yields the number %s (M1-04)", (text, value) => {
    expect(deserializeAce(`^1^N${text}^^`)).toEqual([value]);
  });

  it.fails("^B and ^b yield true and false, ignoring data after the code (M1-04)", () => {
    expect(deserializeAce("^1^B^^")).toEqual([true]);
    expect(deserializeAce("^1^b^^")).toEqual([false]);
    expect(deserializeAce("^1^Bxyz^^")).toEqual([true]);
  });

  it.fails("a top-level ^Z yields null (M1-04)", () => {
    expect(deserializeAce("^1^Z^^")).toEqual([null]);
  });

  it.fails("^T ... ^t yields a table whose keys keep their Lua type (M1-04)", () => {
    const [table] = deserializeAce("^1^T^N1^SAction^S1^SMacro^t^^");
    expect(table).toEqual(lua([1, "Action"], ["1", "Macro"]));
    expect((table as AceTable).get(1)).toBe("Action");
    expect((table as AceTable).get("1")).toBe("Macro");
  });

  it.fails("^T^t is an empty table, and tables nest (M1-04)", () => {
    expect(deserializeAce("^1^T^t^^")).toEqual([lua()]);
    expect(deserializeAce("^1^T^SKeyPress^T^N1^S/startattack^t^t^^")).toEqual([
      lua(["KeyPress", list("/startattack")]),
    ]);
  });

  it.fails("boolean table keys stay booleans (M1-04)", () => {
    expect(deserializeAce("^1^T^B^N1^b^N2^t^^")).toEqual([lua([true, 1], [false, 2])]);
  });

  it.fails("ignores data after ^T and ^t (M1-04)", () => {
    expect(deserializeAce("^1^Ttabledata^N1^SA^tend^^")).toEqual([list("A")]);
  });

  // DeserializeStringHelper (lines 136-149); the encoder side is 36-52.
  it.fails.each([
    ["~@", "\u0000"],
    ["~J", "\n"],
    ["~`", " "],
    ["~z", "\u001e"],
    ["~{", "\u007f"],
    ["~|", "~"],
    ["~}", "^"],
  ])("^S unescapes %s (M1-04)", (escape, character) => {
    expect(deserializeAce(`^1^Sa${escape}b^^`)).toEqual([`a${character}b`]);
  });

  it.fails("ignores control characters and spaces anywhere in the input (M1-04)", () => {
    expect(deserializeAce("^1 ^S a b\t\nc ^^")).toEqual(["abc"]);
    expect(deserializeAce("^1^S~`~`^^")).toEqual(["  "]);
  });

  it.fails("returns every top-level value in order and ignores data after ^^ (M1-04)", () => {
    expect(deserializeAce("^1^SA^N1^B^^")).toEqual(["A", 1, true]);
    expect(deserializeAce("^1^SA^^^Sjunk")).toEqual(["A"]);
    expect(deserializeAce("^1abc^SA^^")).toEqual(["A"]);
  });

  it.fails.each([
    ["an empty string", "", [/\^1/]],
    ["a missing ^1 header", "^S x^^", [/\^1/]],
    ["a ^2 header", "^2^SA^^", [/\^1/]],
    ["a missing ^^ terminator", "^1^SA", [/\^\^/]],
    ["an unknown control code", "^1^XA^^", [/\^X/]],
    ["a ^N with no text", "^1^N^^", [/number/i]],
    ["a ^N that is not a number", "^1^Nabc^^", [/number/i, /abc/]],
    ["a ^N with two decimal points", "^1^N1.2.3^^", [/number/i, /1\.2\.3/]],
    ["a nil table value", "^1^T^N1^Z^t^^", [/table/i]],
    ["a nil table key", "^1^T^Z^N1^t^^", [/table/i]],
    ["a table cut off by ^^", "^1^T^N1^SA^^", [/table/i]],
  ] as [string, string, RegExp[]][])(
    "throws AceSerializerError for %s (M1-04)",
    (_label, input, messageParts) => {
      const error = caught(() => deserializeAce(input), AceSerializerError);
      expect(error.name).toBe("AceSerializerError");
      for (const part of messageParts) {
        expect(error.message).toMatch(part);
      }
    },
  );
});

describe("AceSerializer-3.0 round trip of GSE2 sample-macro structure", () => {
  // synthetic: AceSerializer-3.0 `Serialize` of a `{name, sequence}` table with
  // the keys and nesting of the GSE2 sample macros — positional macro lines
  // beside string keys, KeyPress / KeyRelease / PreMacro / PostMacro lists,
  // booleans, LoopLimit. Values are synthetic. Key order is whatever Lua's
  // `pairs` produced.
  const GSE2_SAMPLE_ACE =
    "^1^T^N1^SSAM_FIXTURE^N2^T^SHelp^SSynthetic~`GSE2-shaped~`record~`for~`the~`M1-04T~`graders.~`Überprüfung.^SSpecID^N70^SAuthor^SFixture@Realm^SRaid^N2^SMythic^N2^SMacroVersions^T^N1^T^N1^S/cast~`35395^N2^S/cast~`20271^N3^S/cast~`184575^SKeyRelease^T^t^SCombat^b^SKeyPress^T^N1^S/targetenemy~`[noharm][dead]^t^STrinket1^B^SStepFunction^SPriority^t^N2^T^N1^S/cast~`85256^N2^S/cast~`35395^N3^S/cast~`20271^SPostMacro^T^N1^S/startattack^t^SPreMacro^T^N1^S/cast~`31884^t^SLoopLimit^N5^SStepFunction^SSequential^t^t^SPVP^N1^STalents^S1112111^SDefault^N1^t^t^^";

  const GSE2_SAMPLE = list(
    "SAM_FIXTURE",
    lua(
      ["Author", "Fixture@Realm"],
      ["SpecID", 70],
      ["Talents", "1112111"],
      ["Help", "Synthetic GSE2-shaped record for the M1-04T graders. Überprüfung."],
      ["Default", 1],
      ["Raid", 2],
      ["PVP", 1],
      ["Mythic", 2],
      [
        "MacroVersions",
        list(
          lua(
            [1, "/cast 35395"],
            [2, "/cast 20271"],
            [3, "/cast 184575"],
            ["StepFunction", "Priority"],
            ["Trinket1", true],
            ["Combat", false],
            ["KeyPress", list("/targetenemy [noharm][dead]")],
            ["KeyRelease", lua()],
          ),
          lua(
            [1, "/cast 85256"],
            [2, "/cast 35395"],
            [3, "/cast 20271"],
            ["StepFunction", "Sequential"],
            ["LoopLimit", 5],
            ["PreMacro", list("/cast 31884")],
            ["PostMacro", list("/startattack")],
          ),
        ),
      ],
    ),
  );

  it.fails(
    "parses a GSE2 {name, sequence} record back to the table that was serialised (M1-04)",
    () => {
      expect(deserializeAce(GSE2_SAMPLE_ACE)).toEqual([GSE2_SAMPLE]);
    },
  );

  it.fails("keeps positional macro lines as number keys beside string keys (M1-04)", () => {
    const [record] = deserializeAce(GSE2_SAMPLE_ACE);
    const sequence = (record as AceTable).get(2) as AceTable;
    const version = (sequence.get("MacroVersions") as AceTable).get(1) as AceTable;
    expect(version.get(1)).toBe("/cast 35395");
    expect(version.has("1")).toBe(false);
    expect(version.get("StepFunction")).toBe("Priority");
    expect(sequence.has("MacroVersions")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The whole pipeline.

describe("decodeLegacy: 6-bit text, LibCompress, UTF-8, AceSerializer", () => {
  // synthetic, built as GSE.EncodeMessage did (Serialisation.lua:201-209):
  // AceSerializer-3.0 Serialize, then LibCompress with the method forced, then
  // the 6-bit packer. Macro lines have no spaces and names were varied until
  // the 6-bit text contained no "(" or ")" (verify, M0-04).

  /** The pipeline record family: GSE2 sample-macro shape, `reps` line pairs in version 1. */
  function gse2Record(name: string, help: string, reps: number): AceTable {
    const version1 = lua(
      ["StepFunction", "Priority"],
      ["Trinket1", true],
      ["KeyPress", list("/targetenemy")],
      ["KeyRelease", lua()],
    );
    for (let i = 0; i < reps; i++) {
      version1.set(2 * i + 1, "/startattack");
      version1.set(2 * i + 2, "/petattack");
    }
    const version2 = lua(
      [1, "/startattack"],
      ["StepFunction", "Sequential"],
      ["LoopLimit", 2],
      ["Combat", false],
    );
    return list(
      name,
      lua(
        ["Author", "Fixture@Realm"],
        ["SpecID", 70],
        ["Default", 1],
        ["Help", help],
        ["MacroVersions", list(version1, version2)],
      ),
    );
  }

  /** `gse2Record("SAM_FIXTURE", "Überprüfung", 1)`, \001 store, 315 bytes. */
  const STORE_GSE2_UTF8 =
    "b4vmErLxofJxtnvqn9LrjHfvvjvrE5KmErLxtruzMfwDSrNxofJxtnfCLnwse5Lt3aJxtHuzSbNxtnmNIvMCWj3W8AwDUDMxtfuD0H2BY51ugLgE0vNCLbKuLfgBT51unf2yY9MvLj3CP9MBZ5fvE5umErLxofJxt9YC0fMC0fgD0f2yR5LtY41uVaxz0fgD0f2yR51ulvwEqjxzZnNxu5LtX41uVqxyYDwz0vMBL1wEErNxtrLCP52ALrxmEjKxtTuz5jvzSvwyZvMxu5fDEn1u0vgCgvNBJrxAV5MxtbLCP9MCPrxEErNxojJxu5LtX41uVmhDHjhDHrhDHn2AEnftV9gCmLwBPrNxojJxtn0BTjwy05LyEn1u0vgCgvNBJrxAV5MxtnvzXvxzUrxAHXMx05fDErNx05Lx";

  /** `gse2Record("SAM_FIXTUREBO", "Synthetic", 6)`, \003 Huffman, 421 bytes inflating to 475. */
  const HUFFMAN_GSE2 =
    "dyZ2baaqQeDqQswivvEiLctKQIlsPOnkeJKsjNKQOxsL0mPs5Muf2jWpPuXqfkwQq1tHMkOUkvK2kveJLsPgUs2l6Vuj8BqoSQftvPhtXVe5Ys2mLk9zkvz0uv1Pv0Zek9ArnBLQBlK2nLmmQuDmP64urz5cEUuUgvuTnQaFJQuJJkOZrPQoVcnnQqnEQqUUcMozzkLzNWe0jIE5HlI4PTHDACB6NDiyJWe9PS7h2fbDI4QmE6dbE7orBv7lI4OL8V00q0Rb5puGyKPJ0qOCz867rj6XnbiNuH2eYQryc6eMGoXutpOlDtMGnIPvPlDtMGyjMA6bDPBYe4yIPvPlDtMaNtm10d6s3KjWbetRsx6MmbEtm10d6s3KjWHetRsx6Mmb2NyQPh0LUjtq3DIPvPlDtMGENyQPh0LUjtqFJyAv6s3Kj6AngtOAnctqNyspyVsLvfDKIiCyALl1PFeDTgJx71BfHPiIQwrgSmAczrmMWekm1ifbBeMGoXutpOlDtMOBqql3MrNIGnI2akQVx0xIOQvKblJMqweXYzdLLMFNIIIIea";

  /**
   * A pre-3.2.28 GSE3 record (`MetaData` + `Macros`, the shape GSE 3.2.27
   * checked for at `GSE_Utils/Utils.lua:32`), \001 store, holding
   * `{"SAM_FIXTURE", {MetaData = {Name = "SAM_FIXTURE", SpecID = 62, Author =
   * "Fixture@Realm", Default = 1, GSEVersion = 3227}, Macros = {{Actions =
   * {{Type = "Action", type = "macro", macro = "/startattack"}},
   * InbuiltVariables = {Combat = false}}}, WeakAuras = {}}}`.
   */
  const STORE_GSE3_LEGACY =
    "b4vmErLxofJxtnvqn9LrjHfvvjvrE5KmErLxt1uyJj3BZ5fvE5umErLxtf0y0L2BUnNxu5LtX4fvEnfv5bxzEnvqJrxAV5Mxt1wyJj3BEn1lZrxyYrxy0rxyJTMxtrxEWvMxt1wyJj3BErNx051uj5My1LgB0zvyYLwyIXwzZ5fvEn1qV1MyHrNxI5fDErNx051unvgDHruy0fMxu51uevMzHvhB05LtX41utbxzJLerE5KnY41uofwBL51utfutFzusyrvvsvKxtD0ufzvzYnxAV5MxonJmYCJxtfuD0H2BY51ugLgE0vNCLbKuLfgBT5fDEn1vLf2AbvNCHnNxu5fDErNx05Lx";

  /** `STORE_GSE3_LEGACY`'s MetaData as the plain-object model carries it. */
  const GSE3_LEGACY_METADATA = {
    Name: "SAM_FIXTURE",
    SpecID: 62,
    Author: "Fixture@Realm",
    Default: 1,
    GSEVersion: 3227,
  };

  it.fails("decodes a \\001 store payload with UTF-8 text intact (M1-04)", () => {
    // "Überprüfung" carries bytes 0x9C and 0xBC. AceSerializer strips `%c`,
    // which in the client's C locale is bytes 0-31 and 127 only.
    expect(decodeLegacy(STORE_GSE2_UTF8).value).toEqual(
      gse2Record("SAM_FIXTURE", "Überprüfung", 1),
    );
  });

  it.fails("decodes a \\003 Huffman payload (M1-04)", () => {
    const result = decodeLegacy(HUFFMAN_GSE2);
    expect(result.value).toEqual(gse2Record("SAM_FIXTUREBO", "Synthetic", 6));
    expect(result.format).toBe("legacy-gse2");
  });

  it.fails("reports a MacroVersions record as legacy-gse2 with a conversion hint (M1-04)", () => {
    const result = decodeLegacy(STORE_GSE2_UTF8);
    expect(result.format).toBe("legacy-gse2");
    expect(result.conversionHint).toBeTypeOf("string");
    expect(result.conversionHint?.trim()).not.toBe("");
  });

  it.fails("does not promote a GSE2 record to the GSE3 model (M1-04)", () => {
    const result = decodeLegacy(STORE_GSE2_UTF8);
    expect(result).not.toHaveProperty("kind");
    const sequence = (result.value as AceTable).get(2) as AceTable;
    expect(sequence.has("MacroVersions")).toBe(true);
    for (const promoted of ["Versions", "Macros", "MetaData"]) {
      expect(sequence.has(promoted)).toBe(false);
    }
  });

  // Negative control for the classification above. §9 (2026-09-14): a
  // legacy-gse3 value is the plain-object GSE model, not the Ace `Map`. Only
  // MetaData is graded; whether `Macros` becomes `Versions` is an open question.
  it.fails("does not report a MetaData + Macros record as legacy-gse2 (M1-04)", () => {
    const result = decodeLegacy(STORE_GSE3_LEGACY);
    expect(result.format).toBe("legacy-gse3");
    expect(result.value).not.toBeInstanceOf(Map);
    expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
    expect((result.value as Record<string, unknown>)["MetaData"]).toEqual(GSE3_LEGACY_METADATA);
    expect(Array.isArray(result.findings)).toBe(true);
  });

  it.fails("passes maxOutputBytes through to LibCompress, inclusive (M1-04)", () => {
    expect(decodeLegacy(HUFFMAN_GSE2, { maxOutputBytes: 475 }).format).toBe("legacy-gse2");
    const error = caught(
      () => decodeLegacy(HUFFMAN_GSE2, { maxOutputBytes: 474 }),
      LegacyOutputCapError,
    );
    expect(error.method).toBe("huffman");
    expect(error.limit).toBe(474);
  });
});

// ---------------------------------------------------------------------------
// Real captures: every `.legacy` row of the fixture index. None until M0-04.

const fixtureIndex =
  Object.values(
    import.meta.glob("../fixtures/README.md", { query: "?raw", import: "default", eager: true }),
  )[0] ?? "";
const legacyFiles = import.meta.glob("../fixtures/*.legacy", {
  query: "?raw",
  import: "default",
  eager: true,
});

if (!fixtureIndex.includes("## Index")) {
  throw new Error("fixtures/README.md was not read; the legacy fixture grader would grade nothing");
}

const legacyFixtures = (fixtureIndex.split(/^## Index$/m)[1]?.split(/^## /m)[0] ?? "")
  .split("\n")
  .filter((line) => line.startsWith("|"))
  .map((line) => (line.split("|")[1] ?? "").replaceAll("`", "").trim())
  .filter((file) => file.endsWith(".legacy"));

for (const file of legacyFixtures) {
  if (legacyFiles[`../fixtures/${file}`] === undefined) {
    throw new Error(`fixtures/README.md indexes ${file}, which is not in fixtures/`);
  }
}

describe("real legacy captures in the fixture index", () => {
  if (legacyFixtures.length === 0) {
    it.todo("a real pre-3.2.28 legacy capture from M0-04 decodes (M1-04)");
  }

  it.fails.each(legacyFixtures)("real legacy capture %s decodes (M1-04)", (file) => {
    const encoded = (legacyFiles[`../fixtures/${file}`] ?? "").replace(/\r?\n$/, "");
    const result = decodeLegacy(encoded);
    expect(result.format).toMatch(/^legacy-/);
    expect(Array.isArray(result.findings)).toBe(true);
    if (result.format === "legacy-gse2") {
      expect(result.value).toBeInstanceOf(Map);
      expect(result.conversionHint?.trim()).not.toBe("");
    } else {
      // §9: a legacy-gse3 value is the plain-object model.
      expect(Object.getPrototypeOf(result.value)).toBe(Object.prototype);
    }
  });
});

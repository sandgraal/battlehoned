/**
 * Graders for the legacy decoder's bounds and malformed-stream rules — M1-04T,
 * review round 2. Source of every expectation: `docs/GSE_FORMAT.md` §9 "Legacy
 * decode rules" (decided 2026-09-14 from the M1-04T code and security reviews),
 * checked against LibCompress `ebe8f389` under Lua 5.4 wherever the library can
 * produce the value. Group tags are review finding ids: C1 (code finding 1,
 * security C1) default output cap; H3 input cap; M1 malformed streams, with
 * code finding 3 (three-digit LZW codes); L1 strict 6-bit text; L3 `!`-led
 * input.
 *
 * Every input is **synthetic**, built by `helpers/legacy-inputs.ts`. Where the
 * library accepts an input §9 refuses, the row says what the library does and
 * the expectation comes from §9.
 *
 * Every `it.fails` names M1-04, the ticket that flips it.
 */
import { describe, expect, it, vi } from "vitest";

import {
  decodeLegacy,
  decodeLegacyBase64,
  decompressLibCompress,
  LegacyDecodeError,
  LegacyInputSizeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
} from "../src/codec/legacy/index";
import {
  aceRecord,
  ascii,
  bytes,
  caught,
  gse2Pairs,
  hasParens,
  hex,
  kwkwk,
  lzwCodeBytes,
  lzwParenFree,
  lzwThreeDigitBoundary,
  MAX_INPUT_CHARS,
  MAX_OUTPUT_BYTES,
  sixBit,
  storeStream,
  storeText,
  thrown,
  timed,
} from "./helpers/legacy-inputs";

// Every export stays the real function, wrapped in a spy, so H3 can prove the
// decompressor never runs for an oversized input.
vi.mock("../src/codec/legacy/libcompress", { spy: true });

/** Synthetic: `CompressHuffman(("aab" x 334):sub(1, 1000))` from LibCompress r83, header 03 01 e8 03 00. */
const HUFFMAN_AAB_1000 =
  "0301e8030061166b9224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224499224";

/** `HUFFMAN_AAB_1000` with its 24-bit little-endian size field (bytes 2-4) replaced. */
function huffmanDeclaring(size: [number, number, number]): Uint8Array {
  const stream = hex(HUFFMAN_AAB_1000);
  stream.set(size, 2);
  return stream;
}

/** A small valid store stream of a GSE2 record, for option checks. */
const GSE2_STORE_TEXT = storeText(aceRecord("SAM_FIXTURE", gse2Pairs()));

// Pipeline inputs, built once. `kwkwk(n)` cannot be used through the 6-bit
// layer: every `0xfe` in it lands on character 63, `)` (verify). These streams
// inflate to the same kind of all-`a` output and their text avoids `(` and `)`.
const aTimes = (n: number): Uint8Array => new Uint8Array(n).fill(0x61);
let pipelineCache: { overCap: string; atCap: string } | undefined;
function pipeline(): { overCap: string; atCap: string } {
  pipelineCache ??= {
    overCap: sixBit(lzwParenFree(aTimes(MAX_OUTPUT_BYTES + 1))),
    atCap: sixBit(lzwParenFree(aTimes(MAX_OUTPUT_BYTES))),
  };
  return pipelineCache;
}

describe("control (already satisfied): the synthetic builders", () => {
  it("kwkwk and the LZW code writer follow LibCompress encode", () => {
    expect([...kwkwk(1)]).toEqual([2, 0x61, 0xfe, 0x02, 0x02]);
    expect(lzwCodeBytes(97)).toEqual([97]);
    expect(lzwCodeBytes(0)).toEqual([0xff, 0x01]);
    expect(lzwCodeBytes(255)).toEqual([0xfe, 0x01, 0x02]);
    expect(lzwCodeBytes(65024)).toEqual([0xfe, 0xff, 0xff]);
    expect(lzwCodeBytes(65025)).toEqual([0xfd, 0x01, 0x01, 0x02]);
  });

  it("the pipeline texts avoid ( and ) and fit under the input cap", () => {
    for (const text of [pipeline().overCap, pipeline().atCap, GSE2_STORE_TEXT]) {
      expect(hasParens(text)).toBe(false);
      expect(text.length).toBeLessThan(MAX_INPUT_CHARS);
    }
  });

  it("sixBit packs little-endian with zero padding bits", () => {
    expect(sixBit(bytes(65))).toBe("bb");
    expect(sixBit(bytes(0x40, 0x20, 0x0c))).toBe("abcd");
    expect(sixBit(ascii("^1^^"))).toBe("EfJxEb");
  });
});

// ---------------------------------------------------------------------------

describe("C1: the default output cap is 4,194,304 bytes, inclusive, enforced while decoding", () => {
  it.fails("LZW kwkwk(2894) with no options decodes to 4,191,960 bytes of a (M1-04)", () => {
    // LibCompress r83 returns the same 4,191,960 bytes.
    const out = decompressLibCompress(kwkwk(2894));
    expect(out).toHaveLength(4_191_960);
    expect(out.every((byte) => byte === 0x61)).toBe(true);
  });

  it.fails(
    "LZW kwkwk(2895) with no options throws LegacyOutputCapError { lzw, 4194304 } (M1-04)",
    () => {
      // §9; LibCompress has no cap and returns 4,194,856 bytes.
      const error = caught(() => decompressLibCompress(kwkwk(2895)), LegacyOutputCapError);
      expect(error.method).toBe("lzw");
      expect(error.limit).toBe(MAX_OUTPUT_BYTES);
      expect(error.message).toMatch(/lzw/i);
      expect(error.message).toMatch(/\b4194304\b/);
    },
  );

  it.fails("LZW kwkwk(60000) throws the same cap error in under 1 s (M1-04)", () => {
    // §9 "never after allocation": the library would build about 1.8 GB.
    const input = kwkwk(60_000);
    const { error, ms } = timed(() => decompressLibCompress(input));
    expect(error).toBeInstanceOf(LegacyOutputCapError);
    expect(error).toMatchObject({ method: "lzw", limit: MAX_OUTPUT_BYTES });
    expect(ms).toBeLessThan(1000);
  });

  it.fails(
    "a Huffman header declaring 4,194,305 bytes (01 00 40) throws { huffman, 4194304 } (M1-04)",
    () => {
      // §9 refuses the header; LibCompress decodes until input runs out (1,009 bytes).
      const error = caught(
        () => decompressLibCompress(huffmanDeclaring([0x01, 0x00, 0x40])),
        LegacyOutputCapError,
      );
      expect(error.method).toBe("huffman");
      expect(error.limit).toBe(MAX_OUTPUT_BYTES);
    },
  );

  it.fails(
    "0300ffffff6103 (16,777,215 declared, a zero-length code) throws in under 100 ms (M1-04)",
    () => {
      // §9; LibCompress emits 16,777,215 bytes of a without reading a bit (8.6 s in Lua 5.4).
      const input = hex("0300ffffff6103");
      const { error, ms } = timed(() => decompressLibCompress(input));
      expect(error).toBeInstanceOf(LegacyDecodeError);
      expect((error as Error).message.length).toBeLessThan(200);
      expect(ms).toBeLessThan(100);
    },
  );

  it.fails(
    "a Huffman header declaring 10 bytes (0a 00 00) decodes to exactly aabaabaaba (M1-04)",
    () => {
      // LibCompress r83 returns the same ten bytes.
      expect(decompressLibCompress(huffmanDeclaring([0x0a, 0x00, 0x00]))).toEqual(
        ascii("aabaabaaba"),
      );
    },
  );

  it.fails("store of 4,194,305 bytes throws LegacyOutputCapError { store } (M1-04)", () => {
    // §9; LibCompress returns all 4,194,305 bytes.
    const error = caught(
      () => decompressLibCompress(storeStream(aTimes(MAX_OUTPUT_BYTES + 1))),
      LegacyOutputCapError,
    );
    expect(error.method).toBe("store");
    expect(error.limit).toBe(MAX_OUTPUT_BYTES);
  });

  it.fails("store of exactly 4,194,304 bytes decodes (M1-04)", () => {
    const out = decompressLibCompress(storeStream(aTimes(MAX_OUTPUT_BYTES)));
    expect(out).toHaveLength(MAX_OUTPUT_BYTES);
    expect(out.every((byte) => byte === 0x61)).toBe(true);
  });

  it.fails(
    "decodeLegacy applies the default cap: LZW text inflating to 4,194,305 bytes throws { lzw, 4194304 } (M1-04)",
    () => {
      const input = pipeline().overCap;
      const error = caught(() => decodeLegacy(input), LegacyOutputCapError);
      expect(error.method).toBe("lzw");
      expect(error.limit).toBe(MAX_OUTPUT_BYTES);
    },
  );

  it.fails(
    "decodeLegacy lets LZW text inflating to exactly 4,194,304 bytes past the cap (a later error) (M1-04)",
    () => {
      // Positive control. `a` x 4 MiB is not AceSerializer text, so a later layer refuses it.
      const error = thrown(() => decodeLegacy(pipeline().atCap));
      expect(error).toBeInstanceOf(LegacyDecodeError);
      expect(error).not.toBeInstanceOf(LegacyOutputCapError);
    },
  );

  const BAD_CAPS: [string, number][] = [
    ["0", 0],
    ["-1", -1],
    ["1.5", 1.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
  ];

  it.fails.each(BAD_CAPS)(
    "decompressLibCompress with maxOutputBytes %s throws TypeError (M1-04)",
    (_label, maxOutputBytes) => {
      const error = thrown(() => decompressLibCompress(kwkwk(3), { maxOutputBytes }));
      expect(error).toBeInstanceOf(TypeError);
      expect(error).not.toBeInstanceOf(LegacyDecodeError);
    },
  );

  it.fails.each(BAD_CAPS)(
    "decodeLegacy with maxOutputBytes %s throws TypeError (M1-04)",
    (_label, maxOutputBytes) => {
      const error = thrown(() => decodeLegacy(GSE2_STORE_TEXT, { maxOutputBytes }));
      expect(error).toBeInstanceOf(TypeError);
      expect(error).not.toBeInstanceOf(LegacyDecodeError);
    },
  );
});

// ---------------------------------------------------------------------------

describe("H3: raw input over 1,048,576 characters is refused before any decoding", () => {
  it.fails.each<[string, () => string]>([
    ["1,048,577 characters", () => "a".repeat(MAX_INPUT_CHARS + 1)],
    ["10,000,000 characters", () => "a".repeat(10_000_000)],
    ["1,048,576 characters and a trailing newline", () => `${"a".repeat(MAX_INPUT_CHARS)}\n`],
  ])(
    "decodeLegacy of %s throws LegacyInputSizeError { limit: 1048576 } in under 50 ms without decompressing (M1-04)",
    (_label, build) => {
      const input = build();
      vi.mocked(decompressLibCompress).mockClear();
      const { ms } = timed(() => decodeLegacy(input));
      const error = caught(() => decodeLegacy(input), LegacyInputSizeError);
      expect(error.limit).toBe(MAX_INPUT_CHARS);
      expect(error).not.toBeInstanceOf(UnknownCompressionMethodError);
      expect(ms).toBeLessThan(50);
      expect(vi.mocked(decompressLibCompress)).not.toHaveBeenCalled();
    },
  );

  it.fails(
    "decodeLegacy of exactly 1,048,576 characters passes the size check (a later error) (M1-04)",
    () => {
      // 786,432 zero bytes: method byte 0, so a later layer refuses it.
      const error = thrown(() => decodeLegacy("a".repeat(MAX_INPUT_CHARS)));
      expect(error).toBeInstanceOf(LegacyDecodeError);
      expect(error).not.toBeInstanceOf(LegacyInputSizeError);
    },
  );

  it.fails(
    "decodeLegacyBase64 of 1,048,577 characters throws LegacyInputSizeError { limit: 1048576 } (M1-04)",
    () => {
      const input = "a".repeat(MAX_INPUT_CHARS + 1);
      const error = caught(() => decodeLegacyBase64(input), LegacyInputSizeError);
      expect(error.limit).toBe(MAX_INPUT_CHARS);
    },
  );

  it.fails("decodeLegacyBase64 of exactly 1,048,576 characters decodes (M1-04)", () => {
    const out = decodeLegacyBase64("a".repeat(MAX_INPUT_CHARS));
    expect(out).toHaveLength(786_432);
    expect(out.every((byte) => byte === 0)).toBe(true);
  });
});

// ---------------------------------------------------------------------------

describe("M1: malformed LibCompress streams are a typed LegacyDecodeError", () => {
  // §9: LZW accepts a code already in the dictionary or equal to the next
  // index; anything else, or a truncated code, is refused. Each label says what
  // LibCompress r83 does with the same bytes.
  it.fails.each<[string, string]>([
    ["no first code (Lua error)", "02"],
    ["a truncated two-digit first code (Lua error)", "02fe02"],
    ["a truncated three-digit code (Lua error)", "0261fd0202"],
    ["a first code that is not a literal (returns empty)", "02fe0202"],
    ["code -1 (read as the next index: aaa)", "0261ff00"],
    ["code 512, past the next index (read as the next index: aaa)", "0261fe0303"],
    ["code 65024, past the next index (read as the next index: aaa)", "0261feffff"],
    ["a six-digit code, past the next index (read as the next index: aaa)", "0261faffffffffffff"],
    [
      "code -1 repeated 3,000 times (read as the next index: 4,504,501 bytes)",
      `0261${"ff00".repeat(3000)}`,
    ],
  ])("\\002 LZW with %s throws LegacyDecodeError (M1-04)", (_label, stream) => {
    const input = hex(stream);
    const error = caught(() => decompressLibCompress(input), LegacyDecodeError);
    expect(error).not.toBeInstanceOf(UnknownCompressionMethodError);
  });

  it.fails.each<[string, string]>([
    ["only the method byte (Lua error)", "03"],
    ["a two-byte header (Lua error)", "0300"],
    ["a four-byte header (Lua error)", "03000a00"],
    ["a map cut off after its first symbol (Cannot decode map)", "0301ff000061"],
    ["a zero-length code (emits ten a without reading a bit)", "03000a00006103"],
    ["a 33-bit code (Unsupported symbol code length (33))", "03000a0000610000000006"],
  ])("\\003 Huffman with %s throws LegacyDecodeError (M1-04)", (_label, stream) => {
    const input = hex(stream);
    const error = caught(() => decompressLibCompress(input), LegacyDecodeError);
    expect(error).not.toBeInstanceOf(UnknownCompressionMethodError);
  });

  it.fails(
    "\\002 LZW decodes the three-digit code form at its lower boundary, 65025 (fd 01 01 02), beside 65024 (fe ff ff) (M1-04)",
    () => {
      // LibCompress r83 inflates this stream to the same 64,775 bytes.
      const { stream, plain } = lzwThreeDigitBoundary();
      const out = decompressLibCompress(stream);
      expect(out).toHaveLength(64_775);
      expect([...out.slice(-4)]).toEqual([29, 30, 30, 31]);
      expect(out).toEqual(plain);
    },
  );
});

// ---------------------------------------------------------------------------

describe("L1: strict 6-bit text", () => {
  // §9: after whitespace normalisation, any character outside a-zA-Z0-9() is refused.
  it.fails.each<[string, string]>([
    ["!", "ab!c"],
    ["-", "ab-c"],
    ["+", "ab+c"],
    ["/", "ab/c"],
    ["=", "ab=c"],
    ["U+00DC", "ab\u00dcc"],
    ["U+00A0 no-break space", "ab\u00a0c"],
    ["U+200B zero-width space", "ab\u200bc"],
  ])("decodeLegacyBase64 refuses %s inside the text (M1-04)", (_label, input) => {
    caught(() => decodeLegacyBase64(input), LegacyDecodeError);
  });

  it.fails("decodeLegacyBase64 removes internal and surrounding ASCII whitespace (M1-04)", () => {
    // "abcd" = 0 | 1 << 6 | 2 << 12 | 3 << 18 = 0x0c2040.
    expect(decodeLegacyBase64("ab\ncd")).toEqual(bytes(0x40, 0x20, 0x0c));
    expect(decodeLegacyBase64(" abcd \r\n")).toEqual(bytes(0x40, 0x20, 0x0c));
  });

  it.fails.each([1, 5, 9])(
    "decodeLegacyBase64 refuses a length of %i, 1 mod 4 (M1-04)",
    (length) => {
      caught(() => decodeLegacyBase64("b".repeat(length)), LegacyDecodeError);
    },
  );

  it.fails("decodeLegacyBase64 refuses non-zero leftover bits: be, but bb is [65] (M1-04)", () => {
    // "be" = 1 | 4 << 6 = 257: byte 0x01 and a set bit above it.
    caught(() => decodeLegacyBase64("be"), LegacyDecodeError);
    expect(decodeLegacyBase64("bb")).toEqual(bytes(65));
  });
});

describe("L1 / L3: decodeLegacy refuses input that begins with !", () => {
  it.fails.each<[string, string]>([
    ["!GSE3! and a valid legacy body", `!GSE3!${GSE2_STORE_TEXT}`],
    ["! and a valid legacy body", `!${GSE2_STORE_TEXT}`],
  ])("decodeLegacy refuses %s with a LegacyDecodeError (M1-04)", (_label, input) => {
    caught(() => decodeLegacy(input), LegacyDecodeError);
  });
});

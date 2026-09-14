/**
 * Graders for `src/codec/cbor.ts` (M1-02T → flipped by M1-02).
 *
 * Contract sources:
 * - `docs/GSE_FORMAT.md` §1.1 (SerializeCBOR subset) and §8 (emit byte strings
 *   for keys and values; always emit `Versions` as a map).
 * - `docs/IMPLEMENTATION_PLAN.md` §6, `codec/cbor.ts` row (integer keys;
 *   depth ≤ 100; size caps) and the integer-key record model (2026-09-13).
 * - warcraft.wiki.gg `API:C_EncodingUtil.SerializeCBOR` / `DeserializeCBOR`:
 *   preferred serialization for numbers, strings always major 2, no tags, no
 *   indefinite lengths, major 3 decoded as a plain string, depth limit 100
 *   (`Constants.EncodingLimits.EncodingStackSizeLimit`).
 * - RFC 8949 §3 and Appendix A for every expected byte below. All expected
 *   bytes are written by hand; none is produced by a CBOR library.
 *
 * The payloads in `./synthetic-cbor-payloads.ts` are SYNTHETIC and
 * hand-authored from RFC 8949; nothing is copied from GSE. They prove
 * structure only; the real-fixture byte round-trip lives with the `!GSE3!`
 * codec graders (M1-03T).
 */
import { describe, expect, it } from "vitest";

import {
  CborDecodeError,
  CborDepthError,
  CborError,
  CborSizeError,
  DEFAULT_CBOR_MAX_BYTES,
  decodeCbor,
  encodeCbor,
  type CborKey,
  type CborValue,
} from "../../src/codec/cbor";
import { SYNTHETIC_CBOR_PAYLOADS } from "./synthetic-cbor-payloads";

// ---------------------------------------------------------------------------
// Test-side helpers. None of these encodes or decodes CBOR.

/** "a1 01 41 61" → bytes. */
function bytes(spaced: string): Uint8Array {
  const trimmed = spaced.trim();
  if (trimmed === "") return new Uint8Array(0);
  return Uint8Array.from(trimmed.split(/\s+/).map((h) => parseInt(h, 16)));
}

/** bytes → "a1 01 41 61". */
function hex(data: Uint8Array): string {
  return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join(" ");
}

/** `n` copies of a hex token, space separated. */
function times(token: string, n: number): string {
  return Array.from({ length: n }, () => token).join(" ");
}

const m = (...entries: [CborKey, CborValue][]) => new Map<CborKey, CborValue>(entries);

/** Run `fn`, return what it threw; fail the test if it returned. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw, but it returned");
}

/** `levels` nested arrays, innermost empty: 1 → [], 2 → [[]]. */
function nestedArrays(levels: number): CborValue {
  let value: CborValue = [];
  for (let i = 1; i < levels; i += 1) value = [value];
  return value;
}

/** How many arrays deep a first-element chain goes. */
function arrayDepth(value: CborValue): number {
  let depth = 0;
  let current: CborValue | undefined = value;
  while (Array.isArray(current)) {
    depth += 1;
    current = current[0];
  }
  return depth;
}

const ASCII = {
  Versions: "56 65 72 73 69 6f 6e 73",
  Actions: "41 63 74 69 6f 6e 73",
  Type: "54 79 70 65",
  Action: "41 63 74 69 6f 6e",
  Loop: "4c 6f 6f 70",
  Repeat: "52 65 70 65 61 74",
  macro: "6d 61 63 72 6f",
  Default: "44 65 66 61 75 6c 74",
};

// ---------------------------------------------------------------------------

describe("CBOR integer map keys are major type 0 on the wire", () => {
  it.fails("encodes a number map key as an unsigned integer, not a string (M1-02)", () => {
    // a1 = map(1); 01 = uint 1; 41 61 = bytes "a"
    expect(hex(encodeCbor(m([1, "a"])))).toBe("a1 01 41 61");
  });

  it.fails('encodes the string key "1" as a byte string and never coerces it (M1-02)', () => {
    // The codec does not guess; the model → Map conversion (toIntegerKeyMap) decides.
    expect(hex(encodeCbor(m(["1", "a"])))).toBe("a1 41 31 41 61");
  });

  it.fails(
    "encodes a Loop block's integer children as major 0 beside string config keys (M1-02)",
    () => {
      const loop = m([1, "a"], [2, "b"], ["Type", "Loop"], ["Repeat", 2]);
      expect(hex(encodeCbor(loop))).toBe(
        `a4 01 41 61 02 41 62 44 ${ASCII.Type} 44 ${ASCII.Loop} 46 ${ASCII.Repeat} 02`,
      );
    },
  );

  it.fails("encodes Versions[1] with an integer key inside a sequence-shaped map (M1-02)", () => {
    const sequence = m(
      ["Versions", m([1, m(["Actions", [m(["Type", "Action"], ["macro", "/cast 1"])]])])],
      ["Default", 1],
    );
    const out = encodeCbor(sequence);
    expect(hex(out)).toBe(
      [
        "a2",
        `48 ${ASCII.Versions}`,
        "a1 01", // Versions: map(1), key uint 1
        `a1 47 ${ASCII.Actions}`,
        "81", // Actions: array(1)
        `a2 44 ${ASCII.Type} 46 ${ASCII.Action} 45 ${ASCII.macro} 47 2f 63 61 73 74 20 31`,
        `47 ${ASCII.Default} 01`,
      ].join(" "),
    );
    // Byte inspection, independent of the string above: a2 is offset 0, 48 is
    // offset 1, "Versions" fills offsets 2..9, so offset 10 is the Versions map
    // header and offset 11 its first key.
    expect(out[10]).toBe(0xa1);
    expect((out[11] ?? 0xff) >> 5).toBe(0); // major type 0
    expect((out[11] ?? 0xff) & 0x1f).toBe(1); // value 1
  });

  it.fails.each([
    [0, "a1 00 f6"],
    [23, "a1 17 f6"],
    [24, "a1 18 18 f6"],
    [255, "a1 18 ff f6"],
    [256, "a1 19 01 00 f6"],
    [65536, "a1 1a 00 01 00 00 f6"],
  ])("encodes integer map key %i in preferred form (M1-02)", (key, expected) => {
    expect(hex(encodeCbor(m([key, null])))).toBe(expected);
  });

  it.fails("decodes a major-0 map key as a number key (M1-02)", () => {
    const decoded = decodeCbor(bytes("a1 01 41 61"));
    expect(decoded).toBeInstanceOf(Map);
    const keys = [...(decoded as Map<CborKey, CborValue>).keys()];
    expect(keys).toStrictEqual([1]);
    expect(typeof keys[0]).toBe("number");
  });

  it.fails('decodes 1 and "1" as two different keys in the same map (M1-02)', () => {
    const decoded = decodeCbor(bytes("a2 01 41 61 41 31 41 62")) as Map<CborKey, CborValue>;
    expect(decoded.size).toBe(2);
    expect(decoded.get(1)).toBe("a");
    expect(decoded.get("1")).toBe("b");
  });

  it.fails("round-trips its own integer-keyed bytes byte for byte (M1-02)", () => {
    const loopBytes = `a4 01 41 61 02 41 62 44 ${ASCII.Type} 44 ${ASCII.Loop} 46 ${ASCII.Repeat} 02`;
    expect(hex(encodeCbor(decodeCbor(bytes(loopBytes))))).toBe(loopBytes);
  });
});

describe("CBOR arrays versus maps", () => {
  it.fails.each([
    [[], "80"],
    [["a", "b"], "82 41 61 41 62"],
    [[1, [2, 3], [4, 5]], "83 01 82 02 03 82 04 05"], // RFC 8949 Appendix A
  ] as [CborValue, string][])(
    "encodes the gapless sequence %j as a major-4 array (M1-02)",
    (value, expected) => {
      expect(hex(encodeCbor(value))).toBe(expected);
    },
  );

  it.fails.each([
    [23, "97"],
    [24, "98 18"],
    [255, "98 ff"],
    [256, "99 01 00"],
  ])("encodes a %i-element array with the right length header (M1-02)", (n, header) => {
    const out = encodeCbor(Array.from({ length: n }, () => 1));
    const headerLength = header.split(" ").length;
    expect(hex(out.subarray(0, headerLength))).toBe(header);
    expect(out.length).toBe(headerLength + n);
  });

  it.fails("encodes sparse Versions {1, 3} as a major-5 map with integer keys (M1-02)", () => {
    expect(hex(encodeCbor(m([1, "x"], [3, "y"])))).toBe("a2 01 41 78 03 41 79");
  });

  it.fails("keeps a Map with gapless integer keys {1, 2} a map, never an array (M1-02)", () => {
    // docs/GSE_FORMAT.md §8: emit Versions as a map always.
    expect(hex(encodeCbor(m([1, "x"], [2, "y"])))).toBe("a2 01 41 78 02 41 79");
  });

  it.fails("keeps a single-version Versions {1} a map (M1-02)", () => {
    expect(hex(encodeCbor(m([1, "x"])))).toBe("a1 01 41 78");
  });

  it.fails("encodes a 24-entry map with a one-byte length argument (M1-02)", () => {
    const map = m(...Array.from({ length: 24 }, (_, i) => [i + 1, null] as [CborKey, CborValue]));
    const out = encodeCbor(map);
    expect(hex(out.subarray(0, 4))).toBe("b8 18 01 f6");
  });

  it.fails("decodes a major-4 array to a JS array (M1-02)", () => {
    const decoded = decodeCbor(bytes("82 41 61 41 62"));
    expect(Array.isArray(decoded)).toBe(true);
    expect(decoded).toStrictEqual(["a", "b"]);
  });

  it.fails("decodes a gapless integer-keyed map to a Map, not an array (M1-02)", () => {
    const decoded = decodeCbor(bytes("a2 01 41 61 02 41 62"));
    expect(Array.isArray(decoded)).toBe(false);
    expect(decoded).toStrictEqual(m([1, "a"], [2, "b"]));
  });

  it.fails("decodes a sparse integer-keyed map with its gaps intact (M1-02)", () => {
    const decoded = decodeCbor(bytes("a2 01 41 61 03 41 62")) as Map<CborKey, CborValue>;
    expect([...decoded.keys()]).toStrictEqual([1, 3]);
  });

  it.fails("emits map keys in insertion order, unsorted (M1-02)", () => {
    expect(hex(encodeCbor(m([3, "x"], [1, "y"])))).toBe("a2 03 41 78 01 41 79");
    expect(hex(encodeCbor(m(["b", 1], ["a", 2])))).toBe("a2 41 62 01 41 61 02");
  });

  it.fails("decodes map keys in wire order (M1-02)", () => {
    const decoded = decodeCbor(bytes("a3 41 62 01 03 02 41 61 03")) as Map<CborKey, CborValue>;
    expect([...decoded.keys()]).toStrictEqual(["b", 3, "a"]);
  });
});

describe("CBOR strings are emitted as major-2 byte strings", () => {
  it.fails.each([
    ["", "40"],
    ["a", "41 61"],
    ["IETF", "44 49 45 54 46"],
    ["ü", "42 c3 bc"],
    ["水", "43 e6 b0 b4"],
    ["/cast 34026", "4b 2f 63 61 73 74 20 33 34 30 32 36"],
  ])("encodes %j as a UTF-8 byte string (M1-02)", (value, expected) => {
    expect(hex(encodeCbor(value))).toBe(expected);
  });

  it.fails.each([
    [23, "57"],
    [24, "58 18"],
    [255, "58 ff"],
    [256, "59 01 00"],
    [65535, "59 ff ff"],
    [65536, "5a 00 01 00 00"],
  ])("encodes a %i-byte string with the right length header (M1-02)", (n, header) => {
    const out = encodeCbor("a".repeat(n));
    const headerLength = header.split(" ").length;
    expect(hex(out.subarray(0, headerLength))).toBe(header);
    expect(out.length).toBe(headerLength + n);
  });

  it.fails("encodes string map keys as byte strings too (M1-02)", () => {
    // docs/GSE_FORMAT.md §8: byte strings for keys and values.
    expect(hex(encodeCbor(m(["a", 1])))).toBe("a1 41 61 01");
  });
});

describe("the CBOR decoder accepts major-3 text strings", () => {
  it.fails.each([
    ["60", ""],
    ["61 61", "a"],
    ["64 49 45 54 46", "IETF"],
    ["62 c3 bc", "ü"],
    ["63 e6 b0 b4", "水"],
  ])("decodes text string %s (M1-02)", (input, expected) => {
    expect(decodeCbor(bytes(input))).toBe(expected);
  });

  it.fails.each([
    ["40", ""],
    ["41 61", "a"],
    ["44 49 45 54 46", "IETF"],
    ["42 c3 bc", "ü"],
  ])("decodes byte string %s to the same string (M1-02)", (input, expected) => {
    expect(decodeCbor(bytes(input))).toBe(expected);
  });

  it.fails("treats a major-3 map key like a major-2 key and re-emits it as major 2 (M1-02)", () => {
    const fromText = decodeCbor(bytes("a1 61 61 01"));
    expect(fromText).toStrictEqual(decodeCbor(bytes("a1 41 61 01")));
    expect(hex(encodeCbor(fromText))).toBe("a1 41 61 01");
  });
});

describe("CBOR numbers and simple values", () => {
  // RFC 8949 Appendix A vectors plus the preferred-form length boundaries.
  const integers: [number, string][] = [
    [0, "00"],
    [1, "01"],
    [10, "0a"],
    [23, "17"],
    [24, "18 18"],
    [25, "18 19"],
    [100, "18 64"],
    [255, "18 ff"],
    [256, "19 01 00"],
    [999, "19 03 e7"],
    [1000, "19 03 e8"],
    [65535, "19 ff ff"],
    [65536, "1a 00 01 00 00"],
    [1000000, "1a 00 0f 42 40"],
    [4294967295, "1a ff ff ff ff"],
    [4294967296, "1b 00 00 00 01 00 00 00 00"],
    [-1, "20"],
    [-10, "29"],
    [-24, "37"],
    [-25, "38 18"],
    [-100, "38 63"],
    [-256, "38 ff"],
    [-257, "39 01 00"],
    [-1000, "39 03 e7"],
  ];

  it.fails.each(integers)("encodes integer %i in preferred form (M1-02)", (value, expected) => {
    expect(hex(encodeCbor(value))).toBe(expected);
  });

  it.fails.each(integers)("decodes integer %i (M1-02)", (value, input) => {
    expect(decodeCbor(bytes(input))).toBe(value);
  });

  it.fails.each([["18 01"], ["19 00 01"], ["1a 00 00 00 01"], ["1b 00 00 00 00 00 00 00 01"]])(
    "decodes the non-preferred integer encoding %s as 1 (M1-02)",
    (input) => {
      expect(decodeCbor(bytes(input))).toBe(1);
    },
  );

  it.fails("decodes a non-preferred integer map key as the number key (M1-02)", () => {
    expect(decodeCbor(bytes("a1 18 01 41 78"))).toStrictEqual(m([1, "x"]));
  });

  // SerializeCBOR uses preferred serialization for numbers, NaN and ±Infinity
  // included (wiki); vectors from RFC 8949 Appendix A except 100000.5, which is
  // the hand-derived float32 0x47c35040.
  it.fails.each([
    [1.5, "f9 3e 00"],
    [1.1, "fb 3f f1 99 99 99 99 99 9a"],
    [-4.1, "fb c0 10 66 66 66 66 66 66"],
    [5.960464477539063e-8, "f9 00 01"], // 2^-24: a half-precision subnormal
    [100000.5, "fa 47 c3 50 40"],
    [Infinity, "f9 7c 00"],
    [-Infinity, "f9 fc 00"],
    [NaN, "f9 7e 00"],
  ])("encodes the float %d in preferred form (M1-02)", (value, expected) => {
    expect(hex(encodeCbor(value))).toBe(expected);
  });

  it.fails.each([["f9 3e 00"], ["fa 3f c0 00 00"], ["fb 3f f8 00 00 00 00 00 00"]])(
    "decodes %s as 1.5 (M1-02)",
    (input) => {
      expect(decodeCbor(bytes(input))).toBe(1.5);
    },
  );

  it.fails("decodes half-precision Infinity, -Infinity and NaN (M1-02)", () => {
    expect(decodeCbor(bytes("f9 7c 00"))).toBe(Infinity);
    expect(decodeCbor(bytes("f9 fc 00"))).toBe(-Infinity);
    expect(Number.isNaN(decodeCbor(bytes("f9 7e 00")))).toBe(true);
  });

  it.fails.each([
    [false, "f4"],
    [true, "f5"],
    [null, "f6"],
  ] as [CborValue, string][])("encodes and decodes %j (M1-02)", (value, encoded) => {
    expect(hex(encodeCbor(value))).toBe(encoded);
    expect(decodeCbor(bytes(encoded))).toBe(value);
  });
});

describe("malformed or unsupported CBOR raises CborDecodeError", () => {
  it.fails.each([
    ["empty input", ""],
    ["truncated byte string", "44 61 62"],
    ["truncated array", "83 01 02"],
    ["truncated map", "a2 01 41 61"],
    ["truncated integer argument", "19 01"],
    ["truncated float", "fb 3f f8"],
    ["tag (major 6)", "c1 1a 51 4b 67 b0"],
    ["indefinite-length byte string", "5f 41 61 ff"],
    ["indefinite-length text string", "7f 61 61 ff"],
    ["indefinite-length array", "9f ff"],
    ["indefinite-length map", "bf ff"],
    ["reserved additional info 28", "1c"],
    ["reserved additional info 30 on a byte string", "5e"],
    ["a lone break byte", "ff"],
  ])("rejects %s (M1-02)", (_label, input) => {
    const error = thrown(() => decodeCbor(bytes(input)));
    expect(error).toBeInstanceOf(CborDecodeError);
    expect(error).toBeInstanceOf(CborError);
  });
});

describe("CBOR nesting depth is capped at 100", () => {
  it.fails.each([[1], [99], [100]])("decodes %i nested arrays (M1-02)", (levels) => {
    const input = bytes(`${times("81", levels - 1)} 80`);
    expect(arrayDepth(decodeCbor(input))).toBe(levels);
  });

  it.fails("rejects 101 nested arrays with CborDepthError(limit 100) (M1-02)", () => {
    const error = thrown(() => decodeCbor(bytes(`${times("81", 100)} 80`)));
    expect(error).toBeInstanceOf(CborDepthError);
    expect((error as CborDepthError).limit).toBe(100);
  });

  it.fails("decodes 100 nested integer-keyed maps (M1-02)", () => {
    expect(decodeCbor(bytes(`${times("a1 01", 99)} a0`))).toBeInstanceOf(Map);
  });

  it.fails("rejects 101 nested integer-keyed maps with CborDepthError (M1-02)", () => {
    const error = thrown(() => decodeCbor(bytes(`${times("a1 01", 100)} a0`)));
    expect(error).toBeInstanceOf(CborDepthError);
    expect((error as CborDepthError).limit).toBe(100);
  });

  it.fails(
    "rejects hostile 100 000-deep input with CborDepthError, not a stack overflow (M1-02)",
    () => {
      const input = new Uint8Array(100_001).fill(0x81);
      input[100_000] = 0x80;
      const error = thrown(() => decodeCbor(input));
      expect(error).not.toBeInstanceOf(RangeError);
      expect(error).toBeInstanceOf(CborDepthError);
    },
  );

  it.fails("encodes 100 nested arrays (M1-02)", () => {
    expect(hex(encodeCbor(nestedArrays(100)))).toBe(`${times("81", 99)} 80`);
  });

  it.fails("refuses to encode 101 nested arrays with CborDepthError(limit 100) (M1-02)", () => {
    const error = thrown(() => encodeCbor(nestedArrays(101)));
    expect(error).toBeInstanceOf(CborDepthError);
    expect((error as CborDepthError).limit).toBe(100);
  });

  it.fails(
    "refuses a self-referencing value with a CborError, not a stack overflow (M1-02)",
    () => {
      // SerializeCBOR errors on recursive table references (wiki).
      const cyclic: CborValue[] = [];
      cyclic.push(cyclic);
      const error = thrown(() => encodeCbor(cyclic));
      expect(error).not.toBeInstanceOf(RangeError);
      expect(error).toBeInstanceOf(CborError);
    },
  );
});

describe("CBOR size caps", () => {
  it.fails("decodes input of exactly maxBytes (M1-02)", () => {
    expect(decodeCbor(bytes("45 61 62 63 64 65"), { maxBytes: 6 })).toBe("abcde");
  });

  it.fails("rejects input one byte over maxBytes with CborSizeError (M1-02)", () => {
    const error = thrown(() => decodeCbor(bytes("45 61 62 63 64 65"), { maxBytes: 5 }));
    expect(error).toBeInstanceOf(CborSizeError);
    expect((error as CborSizeError).limit).toBe(5);
  });

  it.fails("encodes output of exactly maxBytes (M1-02)", () => {
    expect(hex(encodeCbor("abcde", { maxBytes: 6 }))).toBe("45 61 62 63 64 65");
  });

  it.fails("refuses output one byte over maxBytes with CborSizeError (M1-02)", () => {
    const error = thrown(() => encodeCbor("abcde", { maxBytes: 5 }));
    expect(error).toBeInstanceOf(CborSizeError);
    expect((error as CborSizeError).limit).toBe(5);
  });

  it.fails(
    "defaults maxBytes to DEFAULT_CBOR_MAX_BYTES = 4 MiB for decode and encode (M1-02)",
    () => {
      expect(DEFAULT_CBOR_MAX_BYTES).toBe(4 * 1024 * 1024);

      // Exactly at the limit: 5a 00 3f ff fb = byte string with a four-byte
      // length 0x3ffffb = 4 194 299; 5 header bytes + 4 194 299 = 4 194 304.
      const atLimit = new Uint8Array(4_194_304).fill(0x61);
      atLimit.set([0x5a, 0x00, 0x3f, 0xff, 0xfb]);
      const decoded = decodeCbor(atLimit);
      expect(typeof decoded).toBe("string");
      expect((decoded as string).length).toBe(4_194_299);

      // One byte over: length 0x3ffffc = 4 194 300; 5 + 4 194 300 = 4 194 305.
      const overLimit = new Uint8Array(4_194_305).fill(0x61);
      overLimit.set([0x5a, 0x00, 0x3f, 0xff, 0xfc]);
      const decodeError = thrown(() => decodeCbor(overLimit));
      expect(decodeError).toBeInstanceOf(CborSizeError);
      expect((decodeError as CborSizeError).limit).toBe(4_194_304);

      const encoded = encodeCbor("a".repeat(4_194_299));
      expect(encoded.length).toBe(4_194_304);
      expect(hex(encoded.subarray(0, 5))).toBe("5a 00 3f ff fb");

      const encodeError = thrown(() => encodeCbor("a".repeat(4_194_300)));
      expect(encodeError).toBeInstanceOf(CborSizeError);
      expect((encodeError as CborSizeError).limit).toBe(4_194_304);
    },
  );

  // A declared length or count is never trusted for allocation. With default
  // options these must fail fast with a typed error (size or truncation),
  // never a RangeError or an out-of-memory.
  it.fails.each([
    ["byte string of 2^53-1 bytes", "5b 00 1f ff ff ff ff ff ff"],
    ["byte string of 2^32-1 bytes", "5a ff ff ff ff"],
    ["array of 2^53-1 items", "9b 00 1f ff ff ff ff ff ff"],
    ["array of 2^32-1 items", "9a ff ff ff ff"],
    ["map of 2^32-1 pairs", "ba ff ff ff ff"],
  ])("rejects a header declaring a %s without allocating it (M1-02)", (_label, input) => {
    const error = thrown(() => decodeCbor(bytes(input)));
    expect(error).not.toBeInstanceOf(RangeError);
    expect(error instanceof CborSizeError || error instanceof CborDecodeError).toBe(true);
  });
});

/** A hand-authored synthetic payload's input bytes, by name. */
function payloadBytes(name: string): Uint8Array {
  const found = SYNTHETIC_CBOR_PAYLOADS.find((p) => p.name === name);
  if (!found) throw new Error(`no synthetic payload named ${name}`);
  return bytes(found.hex);
}

describe("hand-authored synthetic payloads (RFC 8949)", () => {
  it.fails.each(SYNTHETIC_CBOR_PAYLOADS)(
    "decodes $name to its hand-decoded value (M1-02)",
    ({ hex: input, expected }) => {
      expect(decodeCbor(bytes(input))).toStrictEqual(expected);
    },
  );

  it.fails.each(SYNTHETIC_CBOR_PAYLOADS)(
    "round-trips $name: decode → encode → decode is structurally equal (M1-02)",
    ({ hex: input, expected }) => {
      expect(decodeCbor(encodeCbor(decodeCbor(bytes(input))))).toStrictEqual(expected);
    },
  );

  // Re-encoded bytes are hand-written in the payload file: strings as major 2,
  // numbers in preferred form, keys in input order, integer keys still major 0/1.
  it.fails.each(SYNTHETIC_CBOR_PAYLOADS)(
    "re-encodes $name to its hand-written bytes (M1-02)",
    ({ hex: input, reencoded }) => {
      expect(hex(encodeCbor(decodeCbor(bytes(input))))).toBe(hex(bytes(reencoded ?? input)));
    },
  );

  it.fails(
    "decodes gapless_versions_map's Versions {1, 2} as a Map with number keys (M1-02)",
    () => {
      const decoded = decodeCbor(payloadBytes("gapless_versions_map")) as Map<CborKey, CborValue>;
      const versions = decoded.get("Versions");
      expect(Array.isArray(versions)).toBe(false);
      expect(versions).toBeInstanceOf(Map);
      expect([...(versions as Map<CborKey, CborValue>).keys()]).toStrictEqual([1, 2]);
    },
  );

  it.fails("keeps loop_block's interleaved integer and string keys in wire order (M1-02)", () => {
    const decoded = decodeCbor(payloadBytes("loop_block")) as Map<CborKey, CborValue>;
    expect([...decoded.keys()]).toStrictEqual(["Type", 1, "StepFunction", 2, "Repeat"]);
  });
});

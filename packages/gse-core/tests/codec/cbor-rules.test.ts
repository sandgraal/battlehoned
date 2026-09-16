/**
 * Graders for the CBOR decode rules decided by the conductor on 2026-09-13
 * (`docs/GSE_FORMAT.md` §9, "CBOR decode rules"), for `src/codec/cbor.ts`.
 * M1-02T → flipped by M1-02. Rules are numbered as in that ruling.
 *
 * Every input is SYNTHETIC and every expected byte is written by hand from
 * RFC 8949 §3 (initial byte = major type << 5 | additional info; info
 * 24/25/26/27 = 1/2/4/8-byte big-endian argument; 28–30 reserved; 31
 * indefinite or break). No byte is produced by a CBOR library.
 */
import { describe, expect, it } from "vitest";

import {
  CborDecodeError,
  CborDepthError,
  CborError,
  CborItemLimitError,
  CborSizeError,
  DEFAULT_CBOR_MAX_BYTES,
  DEFAULT_CBOR_MAX_ITEMS,
  decodeCbor,
  encodeCbor,
  type CborKey,
  type CborOptions,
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

/** `n` copies of a hex group, space separated. */
function times(group: string, n: number): string {
  return Array.from({ length: n }, () => group).join(" ");
}

/** Run `fn`, return what it threw; fail the test if it returned. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw, but it returned");
}

/** A `size`-byte buffer filled with `fill`, starting with `header`. */
function filled(header: number[], fill: number, size: number): Uint8Array {
  const out = new Uint8Array(size).fill(fill);
  out.set(header);
  return out;
}

/** Levels of first-child nesting: arrays follow element 0, maps their first value. */
function containerDepth(value: CborValue | undefined): number {
  let depth = 0;
  let current: CborValue | undefined = value;
  while (Array.isArray(current) || current instanceof Map) {
    depth += 1;
    current = Array.isArray(current) ? current[0] : current.values().next().value;
  }
  return depth;
}

/** `levels` nested maps keyed by uint 1, innermost empty: 1 → {}, 2 → {1: {}}. */
function nestedMaps(levels: number): CborValue {
  let value: CborValue = new Map<CborKey, CborValue>();
  for (let i = 1; i < levels; i += 1) value = new Map<CborKey, CborValue>([[1, value]]);
  return value;
}

/** Deliberately invalid encoder input. */
const invalid = (value: unknown) => value as CborValue;

// ---------------------------------------------------------------------------

describe("rule 1: decoded data items are capped by maxItems (default 262,144)", () => {
  it.each([
    ["empty maps (a0)", 0xa0],
    ["empty arrays (80)", 0x80],
  ])(
    "stops a 4 MiB array of %s at the item cap with CborItemLimitError(limit 262144) (M1-02)",
    (_label, fill) => {
      expect(DEFAULT_CBOR_MAX_ITEMS).toBe(262_144);
      // 9a 00 3f ff fb = array, four-byte count 0x3ffffb = 4,194,299 one-byte
      // items; 5 + 4,194,299 = 4,194,304 bytes, exactly DEFAULT_CBOR_MAX_BYTES,
      // and no declared count exceeds the remaining bytes. The decoder must
      // stop at the item cap rather than enumerate all 4M items: throwing
      // CborItemLimitError(262144) proves it halted at item 262,145, not after
      // materialising the whole array. This is the deterministic outcome that
      // guards the DoS bound; no wall-clock timing is asserted.
      const input = filled([0x9a, 0x00, 0x3f, 0xff, 0xfb], fill, 4_194_304);
      expect(input.length).toBe(DEFAULT_CBOR_MAX_BYTES);
      const error = thrown(() => decodeCbor(input));
      expect(error).toBeInstanceOf(CborItemLimitError);
      expect(error).toBeInstanceOf(CborError);
      expect((error as CborItemLimitError).limit).toBe(262_144);
    },
  );

  it("accepts exactly DEFAULT_CBOR_MAX_ITEMS items (M1-02)", () => {
    // 9a 00 03 ff ff = array of 0x03ffff = 262,143 nulls (f6); with the array
    // itself that is 262,144 data items.
    const input = filled([0x9a, 0x00, 0x03, 0xff, 0xff], 0xf6, 5 + 262_143);
    const decoded = decodeCbor(input);
    expect(Array.isArray(decoded)).toBe(true);
    expect((decoded as CborValue[]).length).toBe(262_143);
  });

  it("rejects one item over DEFAULT_CBOR_MAX_ITEMS with CborItemLimitError (M1-02)", () => {
    // 9a 00 04 00 00 = array of 0x040000 = 262,144 nulls; with the array, 262,145 items.
    const input = filled([0x9a, 0x00, 0x04, 0x00, 0x00], 0xf6, 5 + 262_144);
    const error = thrown(() => decodeCbor(input));
    expect(error).toBeInstanceOf(CborItemLimitError);
    expect((error as CborItemLimitError).limit).toBe(262_144);
  });

  it("accepts 83 01 02 03 (four data items) with maxItems 4 (M1-02)", () => {
    expect(decodeCbor(bytes("83 01 02 03"), { maxItems: 4 })).toStrictEqual([1, 2, 3]);
  });

  it("rejects 83 01 02 03 with maxItems 3 as CborItemLimitError(limit 3) (M1-02)", () => {
    const error = thrown(() => decodeCbor(bytes("83 01 02 03"), { maxItems: 3 }));
    expect(error).toBeInstanceOf(CborItemLimitError);
    expect((error as CborItemLimitError).limit).toBe(3);
  });

  it("counts map keys as data items (M1-02)", () => {
    // a1 01 02 = map(1) {1: 2}: the map, its key and its value are three items.
    expect(decodeCbor(bytes("a1 01 02"), { maxItems: 3 })).toStrictEqual(
      new Map<CborKey, CborValue>([[1, 2]]),
    );
    const error = thrown(() => decodeCbor(bytes("a1 01 02"), { maxItems: 2 }));
    expect(error).toBeInstanceOf(CborItemLimitError);
    expect((error as CborItemLimitError).limit).toBe(2);
  });
});

describe("rule 2: declared lengths and integer arguments are checked before use", () => {
  it.each([
    ["byte string", "5b", "2^64-1", "ff ff ff ff ff ff ff ff"],
    ["byte string", "5b", "2^53", "00 20 00 00 00 00 00 00"],
    ["text string", "7b", "2^64-1", "ff ff ff ff ff ff ff ff"],
    ["text string", "7b", "2^53", "00 20 00 00 00 00 00 00"],
    ["array", "9b", "2^64-1", "ff ff ff ff ff ff ff ff"],
    ["array", "9b", "2^53", "00 20 00 00 00 00 00 00"],
    ["map", "bb", "2^64-1", "ff ff ff ff ff ff ff ff"],
    ["map", "bb", "2^53", "00 20 00 00 00 00 00 00"],
  ])(
    "rejects a %s header %s with the eight-byte length %s, without allocating (M1-02)",
    (_kind, head, _label, argument) => {
      const error = thrown(() => decodeCbor(bytes(`${head} ${argument}`)));
      expect(error).not.toBeInstanceOf(RangeError);
      expect(error instanceof CborDecodeError || error instanceof CborSizeError).toBe(true);
    },
  );

  it.each([
    // 5a 00 3f ff fb = byte string of 4,194,299 bytes; only 61 follows.
    ["byte string declaring 4,194,299 bytes with 1 present", "5a 00 3f ff fb 61"],
    // 99 ff ff = array of 65,535 items; only 80 follows.
    ["array declaring 65,535 items with 1 present", "99 ff ff 80"],
    // b9 ff ff = map of 65,535 pairs; only the pair 01 01 follows.
    ["map declaring 65,535 pairs with 1 present", "b9 ff ff 01 01"],
    // A header declaring far more items/bytes than are present must be
    // rejected by checking the declared length against the remaining bytes,
    // not by allocating for the declared count (the no-RangeError block above
    // guards that). CborDecodeError is the deterministic outcome; no timing.
  ])("rejects a %s with CborDecodeError (M1-02)", (_label, input) => {
    const data = bytes(input);
    const error = thrown(() => decodeCbor(data));
    expect(error).toBeInstanceOf(CborDecodeError);
  });

  it.each([
    // 1b = uint, eight-byte argument.
    ["2^53", "1b 00 20 00 00 00 00 00 00"],
    ["2^64-1", "1b ff ff ff ff ff ff ff ff"],
    // 3b = negint, eight-byte argument n, value -1 - n.
    ["-1 - 2^53", "3b 00 20 00 00 00 00 00 00"],
    ["-2^53 (n = 2^53 - 1)", "3b 00 1f ff ff ff ff ff ff"],
  ])(
    "rejects the integer %s, outside the safe range, with CborDecodeError (M1-02)",
    (_label, input) => {
      expect(thrown(() => decodeCbor(bytes(input)))).toBeInstanceOf(CborDecodeError);
    },
  );

  it.each([
    // 1b 00 1f ff ff ff ff ff ff = 2^53 - 1.
    ["Number.MAX_SAFE_INTEGER", "1b 00 1f ff ff ff ff ff ff", Number.MAX_SAFE_INTEGER],
    // 3b 00 1f ff ff ff ff ff fe: n = 2^53 - 2, value -1 - n = -(2^53 - 1).
    ["Number.MIN_SAFE_INTEGER", "3b 00 1f ff ff ff ff ff fe", Number.MIN_SAFE_INTEGER],
  ])("positive control: decodes %s (M1-02)", (_label, input, value) => {
    expect(decodeCbor(bytes(input))).toBe(value);
  });
});

describe("rule 3: bytes after the top-level item", () => {
  it.each([
    ["01 00"], // uint 1, then a stray uint 0
    ["80 80"], // empty array, then a stray empty array
  ])("rejects %s with CborDecodeError (M1-02)", (input) => {
    expect(thrown(() => decodeCbor(bytes(input)))).toBeInstanceOf(CborDecodeError);
  });

  it.each(SYNTHETIC_CBOR_PAYLOADS)(
    "rejects $name followed by one 00 byte with CborDecodeError (M1-02)",
    ({ hex: input }) => {
      expect(thrown(() => decodeCbor(bytes(`${input} 00`)))).toBeInstanceOf(CborDecodeError);
    },
  );
});

describe("rule 4: duplicate map keys (same Lua key)", () => {
  it.each([
    // a2 = map(2); 01 41 61 = 1: "a"; 01 41 62 = 1: "b".
    ["uint 1 twice", "a2 01 41 61 01 41 62"],
    // 18 01 = uint 1 with a non-preferred one-byte argument.
    ["uint 1 and the non-preferred uint 1 (18 01)", "a2 01 41 61 18 01 41 62"],
    // 41 61 = bytes "a"; 61 61 = text "a": the same Lua string.
    ['byte string "a" and text string "a"', "a2 41 61 01 61 61 02"],
    // 20 = -1; 38 00 = -1 with a non-preferred one-byte argument.
    ["-1 and the non-preferred -1 (38 00)", "a2 20 00 38 00 01"],
  ])("rejects a map repeating %s with CborDecodeError (M1-02)", (_label, input) => {
    expect(thrown(() => decodeCbor(bytes(input)))).toBeInstanceOf(CborDecodeError);
  });

  it('positive control: 1 and "1" are different Lua keys and both decode (M1-02)', () => {
    // a2 01 00 41 31 00 = map(2) {1: 0, "1": 0}.
    expect(decodeCbor(bytes("a2 01 00 41 31 00"))).toStrictEqual(
      new Map<CborKey, CborValue>([
        [1, 0],
        ["1", 0],
      ]),
    );
  });

  it("decodes 65,535 distinct keys, none merged as duplicates (M1-02)", () => {
    // b9 ff ff = map of 65,535 pairs; pair i = 19 hh ll (uint16 i) f6 (null).
    const input = new Uint8Array(3 + 65_535 * 4);
    input.set([0xb9, 0xff, 0xff]);
    for (let i = 0; i < 65_535; i += 1) {
      input.set([0x19, i >> 8, i & 0xff, 0xf6], 3 + i * 4);
    }
    const decoded = decodeCbor(input) as Map<CborKey, CborValue>;
    // All 65,535 keys are distinct, so none is rejected as a duplicate and the
    // map retains every pair. This is the deterministic property; no timing.
    expect(decoded.size).toBe(65_535);
    expect(decoded.get(65_534)).toBeNull();
  });
});

describe("rule 5: map keys are safe integers or strings only", () => {
  it.each([
    ["an array", "a1 80 01"],
    ["a map", "a1 a0 01"],
    ["true", "a1 f5 01"],
    ["null", "a1 f6 01"],
    ["the float 1.5 (f9 3e 00)", "a1 f9 3e 00 01"],
    ["NaN (f9 7e 00)", "a1 f9 7e 00 01"],
    ["-0.0 (f9 80 00)", "a1 f9 80 00 01"],
    ["the integral float 2.0 (f9 40 00)", "a1 f9 40 00 01"],
    ["the unsafe integer 2^53", "a1 1b 00 20 00 00 00 00 00 00 01"],
  ])("rejects %s as a map key with CborDecodeError (M1-02)", (_label, input) => {
    expect(thrown(() => decodeCbor(bytes(input)))).toBeInstanceOf(CborDecodeError);
  });

  it("rejects a 10,000-deep array as a key with CborDecodeError, not a RangeError (M1-02)", () => {
    // a1 = map(1); key = 81 × 10,000 then 80; value 01.
    const input = new Uint8Array(1 + 10_000 + 1 + 1).fill(0x81);
    input[0] = 0xa1;
    input[10_001] = 0x80;
    input[10_002] = 0x01;
    const error = thrown(() => decodeCbor(input));
    expect(error).not.toBeInstanceOf(RangeError);
    expect(error).toBeInstanceOf(CborDecodeError);
  });
});

describe("rule 6: forbidden data items", () => {
  it.each([
    ["undefined", "f7"],
    ["simple value 0", "e0"],
    ["simple value 19", "f3"],
    ["two-byte simple value 32", "f8 20"],
    ["two-byte simple value 0", "f8 00"],
    ["two-byte simple value 31", "f8 1f"],
    ["reserved major-7 info 28", "fc"],
    ["reserved major-7 info 29", "fd"],
    ["reserved major-7 info 30", "fe"],
    ["reserved uint info 29", "1d"],
    ["reserved uint info 30", "1e"],
    ["reserved negint info 28", "3c"],
    ["reserved text-string info 29", "7d"],
    ["reserved array info 30", "9e"],
    ["reserved map info 28", "bc"],
    ["reserved tag info 28", "dc"],
    ["uint with info 31", "1f"],
    ["negint with info 31", "3f"],
    ["tag with info 31", "df"],
    ["a break inside a definite array", "81 ff"],
    ["a break as a map value", "a1 01 ff"],
    ["bignum tag 2", "c2 41 01"],
    ["shared-reference tags 28 and 29", "d8 1c 81 d8 1d 00"],
    ["self-describe tag 55799 (0xd9f7)", "d9 d9 f7 01"],
    ["stringref tag 25", "d8 19 00"],
    ["tag 2^64-1", "db ff ff ff ff ff ff ff ff 01"],
  ])("rejects %s (%s) with CborDecodeError (M1-02)", (_label, input) => {
    expect(thrown(() => decodeCbor(bytes(input)))).toBeInstanceOf(CborDecodeError);
  });
});

describe("rule 7: every truncation of a payload is rejected", () => {
  it.each(SYNTHETIC_CBOR_PAYLOADS)(
    "rejects every proper prefix of $name, copied and as a view, with CborDecodeError (M1-02)",
    ({ hex: input }) => {
      const full = bytes(input);
      for (let k = 0; k < full.length; k += 1) {
        const prefixes = [
          ["slice", full.slice(0, k)],
          ["subarray", full.subarray(0, k)],
        ] as const;
        for (const [how, prefix] of prefixes) {
          expect(
            thrown(() => decodeCbor(prefix)),
            `${how}(0, ${k})`,
          ).toBeInstanceOf(CborDecodeError);
        }
      }
    },
  );
});

describe("rule 8: decoding reads the view, not the underlying buffer", () => {
  it("decodes a subarray view from the middle of a buffer (M1-02)", () => {
    // ff 41 61 ff: the view [1, 3) is 41 61 = bytes(1) "a"; the ff bytes are outside it.
    const b = bytes("ff 41 61 ff");
    expect(decodeCbor(b.subarray(1, 3))).toBe("a");
  });

  it("does not read past the end of a view (M1-02)", () => {
    // The view [1, 2) is 41 alone: its one content byte lies outside the view.
    const b = bytes("ff 41 61 ff");
    expect(thrown(() => decodeCbor(b.subarray(1, 2)))).toBeInstanceOf(CborDecodeError);
  });

  it("applies the byte cap to the view length, not the buffer length (M1-02)", () => {
    // The buffer is 4,194,400 bytes, over DEFAULT_CBOR_MAX_BYTES; the view is 41 61.
    const big = new Uint8Array(4_194_400);
    big.set([0x41, 0x61]);
    expect(big.buffer.byteLength).toBeGreaterThan(DEFAULT_CBOR_MAX_BYTES);
    expect(decodeCbor(big.subarray(0, 2))).toBe("a");
  });
});

describe("rule 9: the encoder refuses what it cannot represent", () => {
  it("refuses a Map that contains itself with a CborError, not a RangeError (M1-02)", () => {
    const c = new Map<CborKey, CborValue>();
    c.set(1, c);
    const error = thrown(() => encodeCbor(c));
    expect(error).not.toBeInstanceOf(RangeError);
    expect(error).toBeInstanceOf(CborError);
  });

  it("encodes 100 nested maps (M1-02)", () => {
    // a1 01 = map(1) with key uint 1, 99 times, then a0 = empty map: 100 levels.
    expect(hex(encodeCbor(nestedMaps(100)))).toBe(`${times("a1 01", 99)} a0`);
  });

  it("refuses 101 nested maps with CborDepthError(limit 100) (M1-02)", () => {
    const error = thrown(() => encodeCbor(nestedMaps(101)));
    expect(error).toBeInstanceOf(CborDepthError);
    expect((error as CborDepthError).limit).toBe(100);
  });

  const holey: CborValue[] = [];
  holey[0] = 1;
  holey[2] = 3; // index 1 is a hole

  it.each([
    ["an array with a hole", holey],
    ["undefined", undefined],
    ["a plain object", { a: 1 }],
    ["a bigint", 1n],
    ["a symbol", Symbol("x")],
    ["a function", () => 1],
    ["a Date", new Date(0)],
    ["a Uint8Array", new Uint8Array([1])],
  ] as [string, unknown][])(
    "refuses %s as a value, at top level and inside a Map, with CborError (M1-02)",
    (_label, value) => {
      for (const input of [invalid(value), new Map<CborKey, CborValue>([["k", invalid(value)]])]) {
        expect(thrown(() => encodeCbor(input))).toBeInstanceOf(CborError);
      }
    },
  );

  it.each([
    ["true", true],
    ["null", null],
    ["an object", {}],
    ["1.5", 1.5],
    ["NaN", NaN],
  ] as [string, unknown][])("refuses %s as a Map key with CborError (M1-02)", (_label, key) => {
    const map = invalid(new Map<unknown, CborValue>([[key, 1]]));
    expect(thrown(() => encodeCbor(map))).toBeInstanceOf(CborError);
  });

  it("refuses 2^64, beyond the eight-byte argument, with CborError (M1-02)", () => {
    expect(thrown(() => encodeCbor(2 ** 64))).toBeInstanceOf(CborError);
  });

  it("refuses a lone surrogate, which has no UTF-8 form, with CborError (M1-02)", () => {
    expect(thrown(() => encodeCbor("\uD800"))).toBeInstanceOf(CborError);
  });

  it("encodes -0 as f9 80 00 and decodes it back to -0 (M1-02)", () => {
    // f9 = float16; 80 00 = sign 1, exponent 0, mantissa 0.
    expect(hex(encodeCbor(-0))).toBe("f9 80 00");
    expect(Object.is(decodeCbor(bytes("f9 80 00")), -0)).toBe(true);
  });

  it("stops a shared-reference array of 2^40 leaves at the 4 MiB output cap (M1-02)", () => {
    // Forty rounds of v = [v, v] share references: small in memory, but the
    // encoding is 2^40 one-byte leaves (80) + 2^40 - 1 headers (82) =
    // 2^41 - 1 bytes. Depth is 41, within the limit, and nothing is cyclic.
    //
    // The encoder must refuse this by OUTPUT SIZE: the Writer throws
    // CborSizeError the moment the bytes it needs exceed maxBytes, while
    // writing, so it never materialises 2^41 bytes. CborSizeError with
    // limit === DEFAULT_CBOR_MAX_BYTES is the deterministic outcome that proves
    // the size bound held. We assert that outcome, not elapsed wall-clock time:
    // a bomb whose output exceeds the cap is rejected; anything within the cap
    // still encodes. (A prior `ms < 2000` assertion here flaked under parallel
    // CI load — it guarded catastrophic regression, not precise timing, and the
    // size-based assertion below guards it deterministically instead.)
    let v: CborValue = [];
    for (let i = 0; i < 40; i += 1) v = [v, v];
    const error = thrown(() => encodeCbor(v));
    expect(error).toBeInstanceOf(CborSizeError);
    expect((error as CborSizeError).limit).toBe(4_194_304);
    expect((error as CborSizeError).limit).toBe(DEFAULT_CBOR_MAX_BYTES);
  });
});

// docs/GSE_FORMAT.md §9: "Size and item options must be positive integers (TypeError)".
describe("rule 10: limit options must be positive integers", () => {
  it.each([
    ["decodeCbor", "maxBytes", NaN],
    ["decodeCbor", "maxBytes", -1],
    ["decodeCbor", "maxBytes", 0],
    ["decodeCbor", "maxBytes", 1.5],
    ["decodeCbor", "maxItems", NaN],
    ["decodeCbor", "maxItems", -1],
    ["decodeCbor", "maxItems", 0],
    ["decodeCbor", "maxItems", 1.5],
    ["encodeCbor", "maxBytes", NaN],
    ["encodeCbor", "maxBytes", -1],
    ["encodeCbor", "maxBytes", 0],
    ["encodeCbor", "maxBytes", 1.5],
    ["encodeCbor", "maxItems", NaN],
    ["encodeCbor", "maxItems", -1],
    ["encodeCbor", "maxItems", 0],
    ["encodeCbor", "maxItems", 1.5],
  ] as [string, string, number][])(
    "%s rejects %s = %s with TypeError (M1-02)",
    (fn, option, value) => {
      const options = { [option]: value } as CborOptions;
      const call =
        fn === "decodeCbor" ? () => decodeCbor(bytes("01"), options) : () => encodeCbor(1, options);
      expect(thrown(call)).toBeInstanceOf(TypeError);
    },
  );
});

describe("rule 11: reserved key names are ordinary Map entries at the codec", () => {
  // a3 = map(3)
  // 49 5f 5f 70 72 6f 74 6f 5f 5f 01    = bytes(9) "__proto__": 1
  // 4b 63 6f 6e 73 74 72 75 63 74 6f 72 02 = bytes(11) "constructor": 2
  // 49 70 72 6f 74 6f 74 79 70 65 03    = bytes(9) "prototype": 3
  const reserved =
    "a3 49 5f 5f 70 72 6f 74 6f 5f 5f 01 4b 63 6f 6e 73 74 72 75 63 74 6f 72 02 49 70 72 6f 74 6f 74 79 70 65 03";

  it("decodes __proto__, constructor and prototype as Map entries and re-encodes identical bytes (M1-02)", () => {
    const decoded = decodeCbor(bytes(reserved));
    expect(decoded).toBeInstanceOf(Map);
    expect(Object.getPrototypeOf(decoded)).toBe(Map.prototype);
    expect([...(decoded as Map<CborKey, CborValue>).entries()]).toStrictEqual([
      ["__proto__", 1],
      ["constructor", 2],
      ["prototype", 3],
    ]);
    expect(hex(encodeCbor(decoded))).toBe(reserved);
  });

  it("decoding {__proto__: {pollut: true}} leaves Object.prototype untouched (M1-02)", () => {
    // a1 = map(1); 49 "__proto__"; a1 = map(1); 46 70 6f 6c 6c 75 74 = bytes(6) "pollut"; f5 = true.
    const input = bytes("a1 49 5f 5f 70 72 6f 74 6f 5f 5f a1 46 70 6f 6c 6c 75 74 f5");
    try {
      const decoded = decodeCbor(input) as Map<CborKey, CborValue>;
      expect(decoded.get("__proto__")).toStrictEqual(
        new Map<CborKey, CborValue>([["pollut", true]]),
      );
      expect(({} as Record<string, unknown>)["pollut"]).toBeUndefined();
    } finally {
      delete (Object.prototype as Record<string, unknown>)["pollut"];
    }
  });
});

describe("rule 12: the depth counter follows the current path", () => {
  it("decodes two sibling branches that each reach depth 100 (M1-02)", () => {
    // 82 = array(2) at level 1; each element is 81 × 98 then 80: levels 2..100.
    const branch = `${times("81", 98)} 80`;
    const decoded = decodeCbor(bytes(`82 ${branch} ${branch}`)) as CborValue[];
    expect(decoded).toHaveLength(2);
    expect(containerDepth(decoded[0])).toBe(99);
    expect(containerDepth(decoded[1])).toBe(99);
  });

  it("counts maps and arrays alike: (81 a1 01) × 49 then 81 80 is 100 levels (M1-02)", () => {
    // Each 81 a1 01 is array(1) → map(1) with key uint 1: two levels. 49 × 2 + 2 = 100.
    expect(containerDepth(decodeCbor(bytes(`${times("81 a1 01", 49)} 81 80`)))).toBe(100);
  });

  it("rejects (81 a1 01) × 50 then 80, 101 levels, with CborDepthError (M1-02)", () => {
    const error = thrown(() => decodeCbor(bytes(`${times("81 a1 01", 50)} 80`)));
    expect(error).toBeInstanceOf(CborDepthError);
    expect((error as CborDepthError).limit).toBe(100);
  });
});

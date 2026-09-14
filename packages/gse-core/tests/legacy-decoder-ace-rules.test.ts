/**
 * Graders for the AceSerializer-3.0 layer's bounds and strictness rules —
 * M1-04T, review round 2. Source of every expectation: `docs/GSE_FORMAT.md` §9
 * "Legacy decode rules" (decided 2026-09-14), checked against AceSerializer-3.0
 * `88e0a173` under Lua 5.4 wherever the library can produce the value. Group
 * tags are security review finding ids: H2 depth and item caps, M2 `^S`
 * escapes, M3 numbers (with code finding 2, `^F`), M4 duplicate keys, M5
 * message length, L2 structural errors.
 *
 * The WoW client runs Lua 5.1, where every number is a double; the scratch
 * check ran Lua 5.4, where `tonumber` also yields integers. Rows where the two
 * differ, or where the library accepts what §9 refuses, are graded from §9 and
 * say so.
 *
 * Every input is **synthetic**. Every `it.fails` names M1-04.
 */
import { describe, expect, it } from "vitest";

import {
  AceSerializerError,
  decodeLegacy,
  deserializeAce,
  LegacyDecodeError,
  LegacyOutputCapError,
} from "../src/codec/legacy/index";
import {
  caught,
  emptyTablesText,
  hasParens,
  lzwParenFree,
  MAX_ACE_DEPTH,
  MAX_ACE_ITEMS,
  MAX_INPUT_CHARS,
  MAX_OUTPUT_BYTES,
  nestedTablesText,
  sixBit,
  storeText,
  thrown,
  timed,
} from "./helpers/legacy-inputs";

/** Tables in `^1 (^T^t)×n ^^` that make exactly 4,194,304 bytes: 4 + 4n = 4 MiB. */
const TABLES_AT_OUTPUT_CAP = 1_048_575;

let itemsTextCache: string | undefined;
/** Synthetic: LZW (paren-free) of `^1` + `^T^t` x 1,048,575 + `^^`, as 6-bit text. */
function itemsText(): string {
  itemsTextCache ??= sixBit(lzwParenFree(emptyTablesText(TABLES_AT_OUTPUT_CAP)));
  return itemsTextCache;
}

function depthOf(value: unknown): number {
  let depth = 0;
  let node = value;
  while (node instanceof Map) {
    depth += 1;
    node = node.get(1);
  }
  return depth;
}

describe("control (already satisfied): the synthetic builders", () => {
  it("nestedTablesText nests each table at key 1 of its parent", () => {
    expect(nestedTablesText(1)).toBe("^1^T^t^^");
    expect(nestedTablesText(3)).toBe("^1^T^N1^T^N1^T^t^t^t^^");
  });

  it("the item-cap stream inflates to exactly the output cap and its text avoids ( and )", () => {
    expect(emptyTablesText(TABLES_AT_OUTPUT_CAP)).toHaveLength(MAX_OUTPUT_BYTES);
    expect(hasParens(itemsText())).toBe(false);
    expect(itemsText().length).toBeLessThan(MAX_INPUT_CHARS);
  });

  it("the decodeLegacy structure texts avoid ( and )", () => {
    for (const ace of ["^1^SHello^^", "^1^Z^^", "^1^^", "^1^T^t^T^t^^"]) {
      expect(hasParens(storeText(ace))).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------

describe("H2: AceSerializer nesting is capped at 100 and input at 262,144 items", () => {
  // The review's `^T` x 100 + `^t` x 100 is not nesting: each inner `^T^t` is
  // read as a table key with no value, which the library itself refuses
  // ("Invalid AceSerializer control code '^t'") and M4 refuses as a table key.
  // Nesting puts each table at key 1 of its parent.
  it.fails("100 nested tables decode (M1-04)", () => {
    // AceSerializer-3.0 reads the same 100 levels.
    const values = deserializeAce(nestedTablesText(MAX_ACE_DEPTH));
    expect(values).toHaveLength(1);
    expect(depthOf(values[0])).toBe(100);
  });

  it.fails("101 nested tables throw AceSerializerError naming 100 (M1-04)", () => {
    // §9; the library reads 101.
    const error = caught(
      () => deserializeAce(nestedTablesText(MAX_ACE_DEPTH + 1)),
      AceSerializerError,
    );
    expect(error.message).toMatch(/\b100\b/);
  });

  it.fails("^1 + ^T x 500,000 + ^^ throws AceSerializerError, never RangeError (M1-04)", () => {
    // The library dies of a Lua stack overflow.
    const input = `^1${"^T".repeat(500_000)}^^`;
    const error = caught(() => deserializeAce(input), AceSerializerError);
    expect(error).not.toBeInstanceOf(RangeError);
  });

  it.fails("262,144 top-level values decode (M1-04)", () => {
    // §9 (every value is one item). The library dies of a Lua stack overflow.
    const values = deserializeAce(`^1${"^B".repeat(MAX_ACE_ITEMS)}^^`);
    expect(values).toHaveLength(262_144);
    expect(values.every((value) => value === true)).toBe(true);
  });

  it.fails("262,145 top-level values throw AceSerializerError naming 262144 (M1-04)", () => {
    const input = `^1${"^B".repeat(MAX_ACE_ITEMS + 1)}^^`;
    const error = caught(() => deserializeAce(input), AceSerializerError);
    expect(error.message).toMatch(/\b262144\b/);
  });

  it.fails(
    "262,145 empty tables (^1 + ^T^t x 262,145 + ^^) throw the item error in under 1 s (M1-04)",
    () => {
      const input = `^1${"^T^t".repeat(MAX_ACE_ITEMS + 1)}^^`;
      const { error, ms } = timed(() => deserializeAce(input));
      expect(error).toBeInstanceOf(AceSerializerError);
      expect((error as Error).message).toMatch(/\b262144\b/);
      expect(ms).toBeLessThan(1000);
    },
  );

  it.fails(
    "^T^t x 262,145 with no ^1 header throws AceSerializerError in under 1 s (M1-04)",
    () => {
      // The review's literal input. The library refuses it for the header.
      const input = "^T^t".repeat(MAX_ACE_ITEMS + 1);
      const { error, ms } = timed(() => deserializeAce(input));
      expect(error).toBeInstanceOf(AceSerializerError);
      expect((error as Error).message).toMatch(/\^1/);
      expect(ms).toBeLessThan(1000);
    },
  );

  it.fails(
    "decodeLegacy of LZW text inflating to ^1 + ^T^t x 1,048,575 + ^^ (exactly 4 MiB) throws the item error (M1-04)",
    () => {
      // LibCompress r83 inflates the stream to exactly these 4,194,304 bytes;
      // the library's Deserialize then dies of a Lua stack overflow.
      const error = caught(() => decodeLegacy(itemsText()), AceSerializerError);
      expect(error).not.toBeInstanceOf(LegacyOutputCapError);
      expect(error.message).toMatch(/\b262144\b/);
    },
  );
});

// ---------------------------------------------------------------------------

describe("M2: ^S escapes follow AceSerializer-3.0@88e0a173 exactly", () => {
  // DeserializeStringHelper (lines 136-149): `~` then a byte below `z` yields
  // byte - 64; `~z`, `~{`, `~|`, `~}` yield 30, 127, 126, 94; anything else is
  // an error. The library errors on every row here.
  it.fails.each<[string, string]>([
    ["~!", "~!"],
    ["~?", "~?"],
    ["~~", "~~"],
    ["~ followed by U+00DC", "~\u00dc"],
    ["~ followed by U+1F600", "~\u{1F600}"],
  ])("^Sa%sb throws AceSerializerError (M1-04)", (_label, escape) => {
    caught(() => deserializeAce(`^1^Sa${escape}b^^`), AceSerializerError);
  });

  it.fails.each<[string, string]>([
    ["~a", "!"],
    ["~y", "9"],
  ])(
    "the non-canonical escape %s yields what the reference yields, %s (M1-04)",
    (escape, character) => {
      expect(deserializeAce(`^1^Sa${escape}b^^`)).toEqual([`a${character}b`]);
    },
  );

  it.fails("an escaped caret (~}) never opens a token (M1-04)", () => {
    // The library splits tokens on `^` before it unescapes.
    expect(deserializeAce("^1^Sa~}T^^")).toEqual(["a^T"]);
    expect(deserializeAce("^1^Sa~}~}b^N1^^")).toEqual(["a^^b", 1]);
  });
});

// ---------------------------------------------------------------------------

describe("M3: ^N accepts only finite decimal numbers; ^F is supported and finite", () => {
  // §9. Under Lua 5.4 the library also accepts 1e309 and -1e309 (as infinities),
  // 9007199254740992 and 9007199254740993 (both as 2^53), 0x10 (16) and the
  // four infinity spellings; it refuses the rest.
  it.fails.each([
    "NaN",
    "nan",
    "Infinity",
    "1.#INF",
    "inf",
    "-1.#INF",
    "-inf",
    "0b11",
    "0o7",
    "1_0",
    "1e309",
    "-1e309",
    "9007199254740992",
    "-9007199254740992",
    "9007199254740993",
    "0x10",
  ])("^N%s throws AceSerializerError (M1-04)", (text) => {
    const error = caught(() => deserializeAce(`^1^N${text}^^`), AceSerializerError);
    expect(error.message).toMatch(/number/i);
  });

  it.fails.each<[string, number]>([
    ["9007199254740991", Number.MAX_SAFE_INTEGER],
    ["-9007199254740991", Number.MIN_SAFE_INTEGER],
    ["1.5e+3", 1500],
    ["2.5e-1", 0.25],
  ])("^N%s yields %s (M1-04)", (text, value) => {
    expect(deserializeAce(`^1^N${text}^^`)).toEqual([value]);
  });

  it.fails("^N-0 as a value keeps -0 (M1-04)", () => {
    // §9, and the client's Lua 5.1 double; Lua 5.4 would read integer 0.
    const [value] = deserializeAce("^1^N-0^^");
    expect(Object.is(value, -0)).toBe(true);
  });

  it.fails("^F1^f-1 yields 0.5 (M1-04)", () => {
    expect(deserializeAce("^1^F1^f-1^^")).toEqual([0.5]);
  });

  it.fails.each<[string, string]>([
    ["^F0^f99999 (0 x 2^99999 is NaN in the library)", "^1^F0^f99999^^"],
    ["^F1^f99999 (Infinity in the library)", "^1^F1^f99999^^"],
    ["^F1 with no ^f", "^1^F1^^"],
    ["a top-level ^f", "^1^f1^^"],
  ])("%s throws AceSerializerError (M1-04)", (_label, input) => {
    caught(() => deserializeAce(input), AceSerializerError);
  });
});

// ---------------------------------------------------------------------------

describe("M4: duplicate table keys and table keys are refused", () => {
  // §9. The library keeps the last value for every duplicate and accepts a
  // table as a key.
  it.fails.each<[string, string]>([
    ["A twice", "^1^T^SA^N1^SA^N2^t^^"],
    ["1 and 1.0", "^1^T^N1^SA^N1.0^SB^t^^"],
    ["0 and -0", "^1^T^N0^SA^N-0^SB^t^^"],
    ["1 and ^F1^f0", "^1^T^N1^SA^F1^f0^SB^t^^"],
  ])(
    "a table with the key %s throws AceSerializerError matching /duplicate/ (M1-04)",
    (_label, input) => {
      const error = caught(() => deserializeAce(input), AceSerializerError);
      expect(error.message).toMatch(/duplicate/i);
    },
  );

  it.fails("a table used as a key throws AceSerializerError (M1-04)", () => {
    caught(() => deserializeAce("^1^T^T^t^SA^t^^"), AceSerializerError);
  });
});

// ---------------------------------------------------------------------------

describe("M5: error messages stay under 200 characters", () => {
  // The library echoes the whole offending text (a 10,095-character message for the first row).
  it.fails("a 10,001-character bad ^N produces a short message naming a number (M1-04)", () => {
    const error = caught(() => deserializeAce(`^1^N${"9".repeat(10_000)}x^^`), AceSerializerError);
    expect(error.message).toMatch(/number/i);
  });

  it.fails("^X followed by 10,000 characters produces a short message naming ^X (M1-04)", () => {
    const error = caught(() => deserializeAce(`^1^X${"A".repeat(10_000)}^^`), AceSerializerError);
    expect(error.message).toMatch(/\^X/);
  });
});

// ---------------------------------------------------------------------------

describe("L2: structural errors", () => {
  // The library refuses every one of these.
  it.fails.each<[string, string]>([
    ["a top-level ^t", "^1^t^^"],
    ["a ^t after a value", "^1^SA^t^^"],
    ["a table key with no value", "^1^T^N1^t^^"],
    ["a table and no terminator", "^1^T^N1^SA"],
    ["tables cut off by ^^", "^1^T^T^T^^"],
  ])("deserializeAce refuses %s with AceSerializerError (M1-04)", (_label, input) => {
    caught(() => deserializeAce(input), AceSerializerError);
  });

  // The library deserializes each of these; §9 and the record shape
  // (`GSE.EncodeMessage({name, sequence})`) require one table.
  it.fails.each<[string, string]>([
    ["a lone string", "^1^SHello^^"],
    ["a lone nil", "^1^Z^^"],
    ["no value", "^1^^"],
    ["two tables", "^1^T^t^T^t^^"],
  ])(
    "decodeLegacy refuses a store payload holding %s with LegacyDecodeError (M1-04)",
    (_label, ace) => {
      const error = thrown(() => decodeLegacy(storeText(ace)));
      expect(error).toBeInstanceOf(LegacyDecodeError);
      expect((error as Error).message.length).toBeLessThan(200);
    },
  );
});

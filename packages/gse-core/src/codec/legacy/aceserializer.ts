/**
 * AceSerializer-3.0 parser — decode only.
 *
 * Source: `AceSerializer-3.0/AceSerializer-3.0.lua` at WoWUIDev/Ace3
 * `88e0a173` (Deserialize: lines 136-257; the grammar it inverts: 36-133).
 *
 * - Control characters and spaces anywhere in the input are ignored (line
 *   247, `[%c ]`; the client's C-locale `%c` is U+0000-U+001F and U+007F).
 * - The input is read as `^x` tokens, each a caret, one character and the
 *   text up to the next caret. The first token must be `^1`; `^^` ends the
 *   data and anything after it is ignored.
 * - `^S` string, with `~` escapes exactly as `DeserializeStringHelper`
 *   (lines 136-149) maps them; `^N` number; `^F<m>^f<e>` float (`m * 2^e`);
 *   `^T` … `^t` table of key/value pairs; `^B` true; `^b` false; `^Z` nil.
 *   The text after `^T`, `^t`, `^B`, `^b` and `^Z` is ignored.
 * - Table keys keep their Lua type: `^N1` is the number 1, `^S1` the string
 *   `"1"`. A nil key or value inside a table is an error.
 *
 * Stricter than the library on purpose (`docs/GSE_FORMAT.md` §9, "Legacy
 * decode rules"), each an `AceSerializerError` with a message under 200
 * characters:
 * - Nesting depth is capped at 100 tables and the input at 262,144 items
 *   (every key, value and table is one item), counted while parsing.
 * - `^N` accepts only finite decimal numbers (optional sign, digits, one
 *   decimal point, optional decimal exponent); an integer value must be inside
 *   the safe-integer range; `-0` stays `-0`. `^F` takes the same grammar for
 *   mantissa and exponent and its value must be finite, integers likewise safe.
 * - An escape outside the library's table, including a lone trailing `~`, is
 *   refused. An escaped `^` never opens a token.
 * - Duplicate table keys after numeric normalisation (`0` and `-0`, `1` and
 *   `1.0`) and tables used as keys are refused.
 * - The result is `Map`s, so `__proto__`, `constructor` and `prototype` are
 *   ordinary entries (ADR-0011 applies later, when a value becomes the model).
 */
import { AceSerializerError, excerpt } from "./errors";

/** A Lua value as AceSerializer carries it. Tables keep typed keys. */
export type AceValue = string | number | boolean | AceTable;

/** A Lua table. Key order is not significant. */
export type AceTable = Map<AceValue, AceValue>;

/** AceSerializer nesting cap, in tables (`docs/GSE_FORMAT.md` §9). */
export const MAX_ACE_DEPTH = 100;
/** AceSerializer item cap: every key, value and table is one item (§9). */
export const MAX_ACE_ITEMS = 262_144;

/** `true` for `[%c ]` in the client's C locale: U+0000-U+001F, U+007F and space. */
function isIgnored(code: number): boolean {
  return code <= 32 || code === 127;
}

/** `text` with every ignored character removed (line 247, `gsub(str, "[%c ]", "")`). */
function stripIgnored(text: string): string {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (isIgnored(text.charCodeAt(i))) {
      if (i > start) parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  if (start === 0) return text;
  parts.push(text.slice(start));
  return parts.join("");
}

/** Optional sign, decimal digits with at most one point, optional decimal exponent. */
const DECIMAL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

interface Token {
  /** The caret and the character after it, e.g. `^S`. */
  ctl: string;
  /** The text up to the next caret. */
  data: string;
}

/** Splits `text` into `^x` tokens, as `gmatch("(^.)([^^]*)")` does. */
class Tokens {
  private pos: number;

  constructor(private readonly text: string) {
    // Anything before the first caret is not a token; the library skips it.
    const first = text.indexOf("^");
    this.pos = first < 0 ? text.length : first;
  }

  /** The next token, or `undefined` when the input is exhausted. */
  next(): Token | undefined {
    const { text } = this;
    // `pos` always sits on a caret or at the end.
    if (this.pos + 1 >= text.length) {
      this.pos = text.length;
      return undefined;
    }
    const ctl = text.slice(this.pos, this.pos + 2);
    let end = text.indexOf("^", this.pos + 2);
    if (end < 0) end = text.length;
    const data = text.slice(this.pos + 2, end);
    this.pos = end;
    return { ctl, data };
  }
}

class Parser {
  private items = 0;

  constructor(private readonly tokens: Tokens) {}

  /** Every top-level value in order; a top-level `^Z` is `null`. */
  readAll(): (AceValue | null)[] {
    const values: (AceValue | null)[] = [];
    for (;;) {
      const token = this.tokens.next();
      if (token === undefined) {
        throw new AceSerializerError("Supplied data misses the AceSerializer terminator ('^^')");
      }
      if (token.ctl === "^^") return values;
      values.push(this.value(token, 0));
    }
  }

  private countItem(): void {
    this.items += 1;
    if (this.items > MAX_ACE_ITEMS) {
      throw new AceSerializerError(`AceSerializer data has more than ${MAX_ACE_ITEMS} items`);
    }
  }

  /**
   * One value from `token`. Returns `null` for `^Z`; the caller decides
   * whether nil is allowed there. `^^` is handled by the caller.
   */
  private value(token: Token, depth: number): AceValue | null {
    this.countItem();
    switch (token.ctl) {
      case "^S":
        return unescapeString(token.data);
      case "^N":
        return parseNumber(token.data);
      case "^F":
        return this.float(token.data);
      case "^B":
        return true;
      case "^b":
        return false;
      case "^Z":
        return null;
      case "^T":
        return this.table(depth + 1);
      default:
        throw new AceSerializerError(
          `Invalid AceSerializer control code '${excerpt(token.ctl, 8)}'`,
        );
    }
  }

  private float(mantissaText: string): number {
    const exponentToken = this.tokens.next();
    if (exponentToken === undefined || exponentToken.ctl !== "^f") {
      throw new AceSerializerError(
        "Invalid serialized floating-point number: '^F' is not followed by '^f'",
      );
    }
    const mantissa = parseNumber(mantissaText);
    const exponent = parseNumber(exponentToken.data);
    const value = mantissa * 2 ** exponent;
    if (!Number.isFinite(value)) {
      throw new AceSerializerError("Invalid serialized floating-point number: value is not finite");
    }
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
      throw new AceSerializerError(
        "Invalid serialized floating-point number: integer outside the safe range",
      );
    }
    return value;
  }

  private table(depth: number): AceTable {
    if (depth > MAX_ACE_DEPTH) {
      throw new AceSerializerError(`AceSerializer tables nest deeper than ${MAX_ACE_DEPTH} levels`);
    }
    const table: AceTable = new Map();
    for (;;) {
      const keyToken = this.tokens.next();
      if (keyToken === undefined) {
        throw new AceSerializerError("Supplied data misses the AceSerializer terminator ('^^')");
      }
      if (keyToken.ctl === "^t") return table;
      if (keyToken.ctl === "^^") {
        throw new AceSerializerError("Invalid AceSerializer table format (no table end marker)");
      }
      const key = this.value(keyToken, depth);
      if (key === null) {
        throw new AceSerializerError("Invalid AceSerializer table format (nil table key)");
      }
      if (key instanceof Map) {
        throw new AceSerializerError("Invalid AceSerializer table format (a table used as a key)");
      }
      if (table.has(key)) {
        throw new AceSerializerError(
          `Invalid AceSerializer table format (duplicate key ${excerpt(describeKey(key))})`,
        );
      }

      const valueToken = this.tokens.next();
      if (valueToken === undefined) {
        throw new AceSerializerError("Supplied data misses the AceSerializer terminator ('^^')");
      }
      if (valueToken.ctl === "^^" || valueToken.ctl === "^t") {
        throw new AceSerializerError("Invalid AceSerializer table format (key without a value)");
      }
      const value = this.value(valueToken, depth);
      if (value === null) {
        throw new AceSerializerError("Invalid AceSerializer table format (nil table value)");
      }
      table.set(key, value);
    }
  }
}

function describeKey(key: string | number | boolean): string {
  return typeof key === "string" ? JSON.stringify(key) : String(key);
}

/**
 * `^N` text → number. Finite decimal only; an integer must be safe.
 * The message says "number" and shows (an excerpt of) the text.
 */
function parseNumber(text: string): number {
  if (!DECIMAL_NUMBER.test(text)) {
    throw new AceSerializerError(`Invalid serialized number: '${excerpt(text)}'`);
  }
  const value = Number(text);
  if (!Number.isFinite(value)) {
    throw new AceSerializerError(`Invalid serialized number: '${excerpt(text)}' is not finite`);
  }
  if (Number.isInteger(value) && !Number.isSafeInteger(value)) {
    throw new AceSerializerError(
      `Invalid serialized number: '${excerpt(text)}' is an integer outside the safe range`,
    );
  }
  return value;
}

/**
 * `DeserializeStringHelper` (lines 136-149): `~` then a character from `@`
 * (64) to `y` (121) is that code minus 64; `~z`, `~{`, `~|`, `~}` are 30,
 * 127, 126 and 94. Anything else, including a lone trailing `~`, is refused.
 */
function unescapeString(data: string): string {
  let tilde = data.indexOf("~");
  if (tilde < 0) return data;
  const parts: string[] = [];
  let start = 0;
  while (tilde >= 0) {
    parts.push(data.slice(start, tilde));
    if (tilde + 1 >= data.length) {
      throw new AceSerializerError("Invalid AceSerializer string escape: lone '~' at the end");
    }
    const code = data.charCodeAt(tilde + 1);
    let mapped: number;
    if (code >= 64 && code <= 121) {
      mapped = code - 64;
    } else if (code === 122) {
      mapped = 30;
    } else if (code === 123) {
      mapped = 127;
    } else if (code === 124) {
      mapped = 126;
    } else if (code === 125) {
      mapped = 94;
    } else {
      throw new AceSerializerError(
        `Invalid AceSerializer string escape '~${excerpt(data.slice(tilde + 1, tilde + 2), 4)}'`,
      );
    }
    parts.push(String.fromCharCode(mapped));
    start = tilde + 2;
    tilde = data.indexOf("~", start);
  }
  parts.push(data.slice(start));
  return parts.join("");
}

/**
 * Every top-level value, in order. A top-level `^Z` is `null`.
 *
 * @throws AceSerializerError for a missing `^1` header or `^^` terminator, an
 *   unknown control code, a malformed number, float, string escape or table,
 *   a duplicate key, or the depth and item caps.
 */
export function deserializeAce(serialized: string): (AceValue | null)[] {
  const tokens = new Tokens(stripIgnored(serialized));
  const header = tokens.next();
  if (header === undefined || header.ctl !== "^1") {
    throw new AceSerializerError("Supplied data is not AceSerializer data (missing '^1' header)");
  }
  return new Parser(tokens).readAll();
}

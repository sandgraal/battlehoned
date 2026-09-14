/**
 * AceSerializer-3.0 parser — decode only.
 *
 * Source: `AceSerializer-3.0/AceSerializer-3.0.lua` at WoWUIDev/Ace3
 * `88e0a173` (Deserialize: lines 136-257; the grammar it inverts: 36-133).
 *
 * - Control characters and spaces anywhere in the input are ignored (line
 *   247, `[%c ]`; the client's C-locale `%c` is U+0000-U+001F and U+007F).
 * - `^1` opens the data; `^^` ends it; anything after `^^` is ignored.
 * - `^S` string, with `~` escapes exactly as `DeserializeStringHelper`
 *   (lines 136-149) maps them; `^N` number; `^F<m>^f<e>` float (`m * 2^e`);
 *   `^T` … `^t` table of key/value pairs; `^B` true; `^b` false; `^Z` nil.
 * - Table keys keep their Lua type: `^N1` is the number 1, `^S1` the string
 *   `"1"`. A nil key or value inside a table is an error.
 *
 * Stricter than the library on purpose (`docs/GSE_FORMAT.md` §9, "Legacy
 * decode rules"), each an `AceSerializerError` with a message under 200
 * characters:
 * - Nesting depth is capped at 100 tables and the input at 262,144 items
 *   (every key, value and table is one item).
 * - `^N` accepts only finite decimal numbers, integers inside the safe-integer
 *   range; `-0` stays `-0`. `^F` must be finite.
 * - An escape outside the library's table, or one producing a code outside
 *   0-127, is refused. An escaped `^` never opens a token.
 * - Duplicate table keys after numeric normalisation (`0` and `-0`, `1` and
 *   `1.0`) and tables used as keys are refused.
 * - The result is `Map`s, so `__proto__`, `constructor` and `prototype` are
 *   ordinary entries (ADR-0011 applies later, when a value becomes the model).
 */
import { NotImplementedError } from "../../errors";

/** A Lua value as AceSerializer carries it. Tables keep typed keys. */
export type AceValue = string | number | boolean | AceTable;

/** A Lua table. Key order is not significant. */
export type AceTable = Map<AceValue, AceValue>;

/**
 * Every top-level value, in order. A top-level `^Z` is `null`.
 *
 * @throws NotImplementedError until M1-04.
 */
export function deserializeAce(_serialized: string): (AceValue | null)[] {
  throw new NotImplementedError("M1-04", "deserializeAce()");
}

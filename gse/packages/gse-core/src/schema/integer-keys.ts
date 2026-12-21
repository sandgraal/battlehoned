import { z } from "zod";

/**
 * Integer-keyed GSE maps.
 *
 * `Versions`, Loop children and If branches are CBOR **unsigned-integer** map
 * keys (`docs/GSE_FORMAT.md` §2, §2.3). A string key there produces a table
 * GSE accepts and then silently renders empty, so the integer-ness is a hard
 * invariant of the wire format (AGENTS.md).
 *
 * In the in-memory model those maps are records keyed by the *canonical
 * decimal spelling* of the integer (`"1"`, `"2"`, `"10"`) rather than
 * `Map<number, …>`. The reasons, and the guard that makes it safe, are in
 * `packages/gse-core/README.md`. The short version: a Loop block is one CBOR
 * map that mixes integer children with string config, the model has to stay
 * structurally clonable and JSON-serialisable for IndexedDB (M2), Supabase
 * (M6) and AI proposals (M5), and the codec — not the schema — is what emits
 * CBOR major-type-0 keys, proven by the byte-level round-trip fixture test
 * (M1-03).
 *
 * Use {@link toIntegerKeyMap} at the codec boundary to get real integer keys
 * back, and {@link fromIntegerKeyMap} to go the other way.
 */

/** Canonical decimal spelling of a non-negative integer: no `+`, no leading zeros. */
export const INTEGER_KEY_PATTERN = /^(?:0|[1-9][0-9]*)$/;

/** A record key that round-trips to a CBOR unsigned integer without loss. */
export const IntegerKeySchema = z
  .string()
  .regex(INTEGER_KEY_PATTERN, "GSE integer-map keys must be canonical non-negative integers")
  .refine((key) => Number.isSafeInteger(Number(key)), {
    message: "GSE integer-map key exceeds the safe integer range",
  });

/** `Record<"1" | "2" | …, T>` — the model shape of a CBOR integer-keyed map. */
export function integerKeyedRecord<T extends z.ZodType>(value: T) {
  return z.record(IntegerKeySchema, value);
}

export type IntegerKeyedRecord<T> = Record<string, T>;

/** Model record → real integer keys, for the encoder. */
export function toIntegerKeyMap<T>(record: IntegerKeyedRecord<T>): Map<number, T> {
  const out = new Map<number, T>();
  for (const [key, value] of Object.entries(record)) {
    if (!INTEGER_KEY_PATTERN.test(key)) {
      throw new TypeError(`Not an integer GSE map key: ${JSON.stringify(key)}`);
    }
    out.set(Number(key), value);
  }
  return out;
}

/** Real integer keys → model record, for the decoder. */
export function fromIntegerKeyMap<T>(map: Map<number, T>): IntegerKeyedRecord<T> {
  const out: IntegerKeyedRecord<T> = {};
  for (const [key, value] of map) {
    if (!Number.isSafeInteger(key) || key < 0) {
      throw new TypeError(`Not a non-negative safe integer GSE map key: ${String(key)}`);
    }
    out[String(key)] = value;
  }
  return out;
}

/** The integer keys of a model record, ascending. Sparse maps are legal. */
export function integerKeys(record: IntegerKeyedRecord<unknown>): number[] {
  return Object.keys(record)
    .filter((key) => INTEGER_KEY_PATTERN.test(key))
    .map(Number)
    .sort((a, b) => a - b);
}

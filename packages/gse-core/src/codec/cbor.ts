/**
 * `codec/cbor.ts` — the RFC 8949 subset GSE's `C_EncodingUtil.SerializeCBOR` /
 * `DeserializeCBOR` speak (`docs/GSE_FORMAT.md` §1.1, §8, §9).
 *
 * Seam stub written by test-writer for M1-02T. Every function throws
 * `NotImplementedError("M1-02")`; the graders in `tests/codec/cbor.test.ts`
 * and `tests/codec/cbor-rules.test.ts` fix the contract. The constants and
 * error classes are part of that contract and are real.
 *
 * Value domain (what the graders assume):
 * - `number` — integers encode as major 0 / 1 in preferred (shortest) form;
 *   non-integers, `-0`, `NaN` and `±Infinity` as major 7 floats in preferred
 *   form. Only safe integers are representable.
 * - `string` — always encoded as a major-2 byte string (UTF-8); the decoder
 *   accepts major 2 and major 3 and returns a `string` for both.
 * - `boolean`, `null` — major 7 simple values.
 * - `CborValue[]` — major 4 array (a gapless Lua sequence such as `Actions`).
 * - `Map<CborKey, CborValue>` — major 5 map, keys emitted in insertion order,
 *   `number` keys as major 0 / 1 and `string` keys as major 2. A `Map` is
 *   never collapsed into an array, even when its integer keys are gapless
 *   (`Versions` is always emitted as a map). The decoder returns every CBOR
 *   map as a `Map`, integer keys as `number`, in wire order.
 *
 * Decode rules (conductor, 2026-09-13; `docs/GSE_FORMAT.md` §9): at most
 * `maxItems` data items (map keys included); declared lengths are checked
 * against the remaining bytes before use; integers outside the safe range,
 * trailing bytes, duplicate keys (same Lua key: any integer width, byte string
 * = text string), non-integer/non-string keys, tags, indefinite lengths,
 * `undefined`, other simple values and reserved additional info are all
 * `CborDecodeError`. The encoder refuses anything outside the value domain
 * with a `CborError`. Limit options must be positive integers
 * (`TypeError` otherwise).
 */
import { NotImplementedError } from "../errors";

export type CborKey = number | string;

export type CborValue = number | string | boolean | null | CborValue[] | Map<CborKey, CborValue>;

/** Default byte cap for `encodeCbor` output and `decodeCbor` input: 4 MiB. */
export const DEFAULT_CBOR_MAX_BYTES = 4 * 1024 * 1024;

/** Default cap on decoded data items, every item including map keys: 262,144. */
export const DEFAULT_CBOR_MAX_ITEMS = 262_144;

export interface CborOptions {
  /**
   * Byte cap on the encoded output (encode) or the input view (decode).
   * Defaults to {@link DEFAULT_CBOR_MAX_BYTES}. A positive integer.
   */
  maxBytes?: number;
  /**
   * Cap on decoded data items, map keys included.
   * Defaults to {@link DEFAULT_CBOR_MAX_ITEMS}. A positive integer.
   */
  maxItems?: number;
}

/** Base class for every error this module raises on bad input or limits. */
export class CborError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CborError";
  }
}

/** Malformed or unsupported CBOR: truncation, tags, indefinite lengths, reserved values. */
export class CborDecodeError extends CborError {
  constructor(message: string) {
    super(message);
    this.name = "CborDecodeError";
  }
}

/** Nesting deeper than the limit (100, `Constants.EncodingLimits.EncodingStackSizeLimit`). */
export class CborDepthError extends CborError {
  readonly limit: number;

  constructor(limit: number, message?: string) {
    super(message ?? `CBOR nesting exceeds ${limit} levels`);
    this.name = "CborDepthError";
    this.limit = limit;
  }
}

/** Input or output larger than the byte cap. */
export class CborSizeError extends CborError {
  readonly limit: number;

  constructor(limit: number, message?: string) {
    super(message ?? `CBOR data exceeds ${limit} bytes`);
    this.name = "CborSizeError";
    this.limit = limit;
  }
}

/** More decoded data items than the item cap. */
export class CborItemLimitError extends CborError {
  readonly limit: number;

  constructor(limit: number, message?: string) {
    super(message ?? `CBOR data exceeds ${limit} data items`);
    this.name = "CborItemLimitError";
    this.limit = limit;
  }
}

/**
 * @throws NotImplementedError until M1-02.
 */
export function encodeCbor(_value: CborValue, _options?: CborOptions): Uint8Array {
  throw new NotImplementedError("M1-02", "encodeCbor()");
}

/**
 * @throws NotImplementedError until M1-02.
 */
export function decodeCbor(_bytes: Uint8Array, _options?: CborOptions): CborValue {
  throw new NotImplementedError("M1-02", "decodeCbor()");
}

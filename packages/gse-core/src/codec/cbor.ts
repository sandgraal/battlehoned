/**
 * `codec/cbor.ts` — the RFC 8949 subset GSE's `C_EncodingUtil.SerializeCBOR` /
 * `DeserializeCBOR` speak (`docs/GSE_FORMAT.md` §1.1, §8, §9).
 *
 * Contract fixed by the M1-02T graders (`tests/codec/cbor.test.ts`,
 * `tests/codec/cbor-rules.test.ts`); implemented by M1-02. Pure TypeScript:
 * UTF-8 is coded by hand so nothing here needs `TextEncoder` or Node.
 *
 * Value domain:
 * - `number` — integers encode as major 0 / 1 in preferred (shortest) form;
 *   non-integers, `-0`, `NaN` and `±Infinity` as major 7 floats in preferred
 *   form (the shortest of float16 / float32 / float64 that is exact). Only
 *   safe integers are representable; anything else is a `CborError`.
 * - `string` — always encoded as a major-2 byte string (UTF-8); the decoder
 *   accepts major 2 and major 3 and returns a `string` for both. A lone
 *   surrogate has no UTF-8 form and is refused on encode.
 * - `boolean`, `null` — major 7 simple values.
 * - `CborValue[]` — major 4 array (a gapless Lua sequence such as `Actions`).
 * - `Map<CborKey, CborValue>` — major 5 map, keys emitted in insertion order,
 *   `number` keys as major 0 / 1 and `string` keys as major 2. A `Map` is
 *   never collapsed into an array, even when its integer keys are gapless
 *   (`Versions` is always emitted as a map). The decoder returns every CBOR
 *   map as a `Map`, integer keys as `number`, in wire order.
 *
 * The decoder's output is a *wire* value, not a model: `Map`s must be
 * converted to ordinary objects (`schema/integer-keys.ts` `fromIntegerKeyMap`
 * for integer-keyed maps) by the `!GSE3!` codec (M1-03) before anything
 * reaches the schema. Nothing here hands values to zod.
 *
 * Decode rules (`docs/GSE_FORMAT.md` §9): at most `maxItems` data items
 * (map keys and containers included); a declared length or count is checked
 * against the remaining bytes and then against the item budget before
 * anything is allocated; integers outside the safe range, trailing bytes,
 * duplicate keys (same Lua key: any integer width, byte string = text
 * string), non-integer/non-string keys, tags, indefinite lengths,
 * `undefined`, other simple values and reserved additional info are all
 * `CborDecodeError`. Nesting deeper than 100 containers is `CborDepthError`.
 * The encoder refuses anything outside the value domain with a `CborError`,
 * enforces `maxBytes` while writing and `maxItems` once the write is
 * complete, so it never returns bytes the decoder would refuse. Limit
 * options must be positive integers (`TypeError` otherwise).
 */

export type CborKey = number | string;

export type CborValue = number | string | boolean | null | CborValue[] | Map<CborKey, CborValue>;

/** Default byte cap for `encodeCbor` output and `decodeCbor` input: 4 MiB. */
export const DEFAULT_CBOR_MAX_BYTES = 4 * 1024 * 1024;

/** Default cap on decoded data items, every item including map keys: 262,144. */
export const DEFAULT_CBOR_MAX_ITEMS = 262_144;

/**
 * Nesting cap, `Constants.EncodingLimits.EncodingStackSizeLimit` on the
 * client: 100 nested containers decode, 101 are refused.
 */
export const CBOR_MAX_DEPTH = 100;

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

// ---------------------------------------------------------------------------
// Options

function limitOption(value: number | undefined, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new TypeError(`CborOptions.${name} must be a positive integer`);
  }
  return value;
}

interface Limits {
  maxBytes: number;
  maxItems: number;
}

function readLimits(options: CborOptions | undefined): Limits {
  return {
    maxBytes: limitOption(options?.maxBytes, "maxBytes", DEFAULT_CBOR_MAX_BYTES),
    maxItems: limitOption(options?.maxItems, "maxItems", DEFAULT_CBOR_MAX_ITEMS),
  };
}

// ---------------------------------------------------------------------------
// UTF-8, by hand (no TextEncoder / TextDecoder dependency)

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** UTF-8 byte length of `text`; refuses a lone surrogate, which has no encoding. */
function utf8Length(text: string): number {
  let length = 0;
  for (let i = 0; i < text.length; i += 1) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) length += 1;
    else if (unit < 0x800) length += 2;
    else if (unit >= 0xd800 && unit <= 0xdfff) {
      // A surrogate pair is one 4-byte scalar; validity is checked once below.
      length += 2;
    } else length += 3;
  }
  if (LONE_SURROGATE.test(text)) {
    throw new CborError("cannot encode a lone surrogate: it has no UTF-8 form");
  }
  return length;
}

/** Writes `text` as UTF-8 at `offset`; `out` has room (see {@link utf8Length}). */
function utf8Write(text: string, out: Uint8Array, offset: number): number {
  let o = offset;
  for (let i = 0; i < text.length; i += 1) {
    let point = text.charCodeAt(i);
    if (point < 0x80) {
      out[o] = point;
      o += 1;
    } else if (point < 0x800) {
      out[o] = 0xc0 | (point >> 6);
      out[o + 1] = 0x80 | (point & 0x3f);
      o += 2;
    } else if (point >= 0xd800 && point <= 0xdbff) {
      // High surrogate; utf8Length guaranteed a low surrogate follows.
      i += 1;
      point = 0x10000 + ((point - 0xd800) << 10) + (text.charCodeAt(i) - 0xdc00);
      out[o] = 0xf0 | (point >> 18);
      out[o + 1] = 0x80 | ((point >> 12) & 0x3f);
      out[o + 2] = 0x80 | ((point >> 6) & 0x3f);
      out[o + 3] = 0x80 | (point & 0x3f);
      o += 4;
    } else {
      out[o] = 0xe0 | (point >> 12);
      out[o + 1] = 0x80 | ((point >> 6) & 0x3f);
      out[o + 2] = 0x80 | (point & 0x3f);
      o += 3;
    }
  }
  return o;
}

const STRING_CHUNK = 8192;

/**
 * Decodes `length` bytes at `offset` as UTF-8. Lenient like `DeserializeCBOR`
 * (`docs/GSE_FORMAT.md` §8): an invalid sequence becomes U+FFFD and decoding
 * continues, so a string the game produced is never refused here.
 */
function utf8Read(bytes: Uint8Array, offset: number, length: number): string {
  const end = offset + length;
  const units: number[] = [];
  const parts: string[] = [];
  let i = offset;
  while (i < end) {
    const b0 = bytes[i] as number;
    let point = 0xfffd;
    let width = 1;
    if (b0 < 0x80) {
      point = b0;
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      const b1 = i + 1 < end ? (bytes[i + 1] as number) : 0;
      if ((b1 & 0xc0) === 0x80) {
        point = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
        width = 2;
      }
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      const b1 = i + 1 < end ? (bytes[i + 1] as number) : 0;
      const b2 = i + 2 < end ? (bytes[i + 2] as number) : 0;
      const lower = b0 === 0xe0 ? 0xa0 : 0x80;
      const upper = b0 === 0xed ? 0x9f : 0xbf;
      if (b1 >= lower && b1 <= upper && (b2 & 0xc0) === 0x80) {
        point = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
        width = 3;
      } else if (b1 >= lower && b1 <= upper) {
        width = 2;
      }
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      const b1 = i + 1 < end ? (bytes[i + 1] as number) : 0;
      const b2 = i + 2 < end ? (bytes[i + 2] as number) : 0;
      const b3 = i + 3 < end ? (bytes[i + 3] as number) : 0;
      const lower = b0 === 0xf0 ? 0x90 : 0x80;
      const upper = b0 === 0xf4 ? 0x8f : 0xbf;
      if (b1 >= lower && b1 <= upper) {
        if ((b2 & 0xc0) === 0x80 && (b3 & 0xc0) === 0x80) {
          point = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
          width = 4;
        } else if ((b2 & 0xc0) === 0x80) {
          width = 3;
        } else {
          width = 2;
        }
      }
    }
    i += width;
    if (point >= 0x10000) {
      const offsetPoint = point - 0x10000;
      units.push(0xd800 + (offsetPoint >> 10), 0xdc00 + (offsetPoint & 0x3ff));
    } else {
      units.push(point);
    }
    if (units.length >= STRING_CHUNK) {
      parts.push(String.fromCharCode(...units));
      units.length = 0;
    }
  }
  if (units.length > 0) parts.push(String.fromCharCode(...units));
  return parts.length === 1 ? (parts[0] as string) : parts.join("");
}

// ---------------------------------------------------------------------------
// Floats

/** IEEE 754 binary16 bits for `value` when the encoding is exact, else `undefined`. */
function halfBits(value: number): number | undefined {
  if (Number.isNaN(value)) return 0x7e00;
  if (value === Infinity) return 0x7c00;
  if (value === -Infinity) return 0xfc00;
  if (value === 0) return Object.is(value, -0) ? 0x8000 : 0x0000;
  const sign = value < 0 ? 0x8000 : 0;
  const magnitude = Math.abs(value);
  if (magnitude < 2 ** -14) {
    // Subnormal: mantissa × 2^-24, mantissa in 1..1023.
    const mantissa = magnitude * 2 ** 24;
    return Number.isInteger(mantissa) ? sign | mantissa : undefined;
  }
  if (magnitude > 65504) return undefined;
  let exponent = Math.floor(Math.log2(magnitude));
  if (2 ** exponent > magnitude) exponent -= 1;
  else if (2 ** (exponent + 1) <= magnitude) exponent += 1;
  // Scaling by a power of two is exact, so a non-integer here means the
  // value needs more than ten mantissa bits.
  const mantissa = (magnitude / 2 ** exponent - 1) * 1024;
  if (!Number.isInteger(mantissa)) return undefined;
  return sign | ((exponent + 15) << 10) | mantissa;
}

function halfValue(bits: number): number {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 0x1f;
  const mantissa = bits & 0x3ff;
  if (exponent === 0) return sign * mantissa * 2 ** -24;
  if (exponent === 31) return mantissa === 0 ? sign * Infinity : NaN;
  return sign * (mantissa + 1024) * 2 ** (exponent - 25);
}

// ---------------------------------------------------------------------------
// Encoder

const TWO_32 = 0x1_0000_0000;

class Writer {
  private buffer: Uint8Array;
  private used = 0;
  private readonly maxBytes: number;

  constructor(maxBytes: number) {
    this.maxBytes = maxBytes;
    this.buffer = new Uint8Array(Math.min(maxBytes, 4096));
  }

  /** Reserves `n` bytes and returns the offset to write them at; refuses past the cap. */
  reserve(n: number): number {
    const needed = this.used + n;
    if (needed > this.maxBytes) throw new CborSizeError(this.maxBytes);
    if (needed > this.buffer.length) {
      const grown = new Uint8Array(
        Math.min(this.maxBytes, Math.max(needed, this.buffer.length * 2)),
      );
      grown.set(this.buffer.subarray(0, this.used));
      this.buffer = grown;
    }
    const offset = this.used;
    this.used = needed;
    return offset;
  }

  byte(value: number): void {
    const at = this.reserve(1);
    this.buffer[at] = value;
  }

  /** Initial byte for `major` with `argument` (a safe non-negative integer) in preferred form. */
  head(major: number, argument: number): void {
    const initial = major << 5;
    if (argument < 24) {
      this.byte(initial | argument);
    } else if (argument < 0x100) {
      const at = this.reserve(2);
      this.buffer[at] = initial | 24;
      this.buffer[at + 1] = argument;
    } else if (argument < 0x1_0000) {
      const at = this.reserve(3);
      this.buffer[at] = initial | 25;
      this.buffer[at + 1] = argument >> 8;
      this.buffer[at + 2] = argument & 0xff;
    } else if (argument < TWO_32) {
      const at = this.reserve(5);
      this.buffer[at] = initial | 26;
      this.uint32(at + 1, argument);
    } else {
      const at = this.reserve(9);
      this.buffer[at] = initial | 27;
      this.uint32(at + 1, Math.floor(argument / TWO_32));
      this.uint32(at + 5, argument % TWO_32);
    }
  }

  private uint32(at: number, value: number): void {
    this.buffer[at] = (value >>> 24) & 0xff;
    this.buffer[at + 1] = (value >>> 16) & 0xff;
    this.buffer[at + 2] = (value >>> 8) & 0xff;
    this.buffer[at + 3] = value & 0xff;
  }

  string(text: string): void {
    const length = utf8Length(text);
    this.head(2, length);
    const at = this.reserve(length);
    utf8Write(text, this.buffer, at);
  }

  float(value: number): void {
    const half = halfBits(value);
    if (half !== undefined) {
      const at = this.reserve(3);
      this.buffer[at] = 0xf9;
      this.buffer[at + 1] = half >> 8;
      this.buffer[at + 2] = half & 0xff;
      return;
    }
    if (Math.fround(value) === value) {
      const at = this.reserve(5);
      this.buffer[at] = 0xfa;
      new DataView(this.buffer.buffer, this.buffer.byteOffset + at + 1, 4).setFloat32(0, value);
      return;
    }
    const at = this.reserve(9);
    this.buffer[at] = 0xfb;
    new DataView(this.buffer.buffer, this.buffer.byteOffset + at + 1, 8).setFloat64(0, value);
  }

  result(): Uint8Array {
    return this.buffer.slice(0, this.used);
  }
}

class Encoder {
  private readonly writer: Writer;
  private readonly maxItems: number;
  private items = 0;
  /** Containers on the current path, for cycle detection. */
  private readonly ancestors = new Set<object>();

  constructor(limits: Limits) {
    this.writer = new Writer(limits.maxBytes);
    this.maxItems = limits.maxItems;
  }

  encode(value: CborValue): Uint8Array {
    this.item(value, 0);
    if (this.items > this.maxItems) throw new CborItemLimitError(this.maxItems);
    return this.writer.result();
  }

  private item(value: unknown, depth: number): void {
    this.items += 1;
    switch (typeof value) {
      case "number":
        this.number(value);
        return;
      case "string":
        this.writer.string(value);
        return;
      case "boolean":
        this.writer.byte(value ? 0xf5 : 0xf4);
        return;
      case "object":
        if (value === null) {
          this.writer.byte(0xf6);
          return;
        }
        if (Array.isArray(value)) {
          this.array(value, depth);
          return;
        }
        if (value instanceof Map) {
          this.map(value, depth);
          return;
        }
        throw new CborError(`cannot encode a ${describe(value)}: not a CBOR value`);
      default:
        throw new CborError(`cannot encode a ${typeof value}: not a CBOR value`);
    }
  }

  private number(value: number): void {
    if (Number.isInteger(value) && !Object.is(value, -0)) {
      if (!Number.isSafeInteger(value)) {
        throw new CborError(`cannot encode ${value}: integer outside the safe range`);
      }
      if (value >= 0) this.writer.head(0, value);
      else this.writer.head(1, -1 - value);
      return;
    }
    this.writer.float(value);
  }

  private enter(container: object, depth: number): number {
    if (this.ancestors.has(container)) {
      throw new CborError("cannot encode a value that contains itself");
    }
    const level = depth + 1;
    if (level > CBOR_MAX_DEPTH) throw new CborDepthError(CBOR_MAX_DEPTH);
    this.ancestors.add(container);
    return level;
  }

  private array(value: unknown[], depth: number): void {
    const level = this.enter(value, depth);
    this.writer.head(4, value.length);
    for (let i = 0; i < value.length; i += 1) {
      if (!(i in value)) throw new CborError(`cannot encode an array with a hole at index ${i}`);
      this.item(value[i], level);
    }
    this.ancestors.delete(value);
  }

  private map(value: Map<unknown, unknown>, depth: number): void {
    const level = this.enter(value, depth);
    this.writer.head(5, value.size);
    for (const [key, entry] of value) {
      if (typeof key === "number") {
        if (!Number.isSafeInteger(key)) {
          throw new CborError(`cannot encode map key ${key}: not a safe integer`);
        }
      } else if (typeof key !== "string") {
        throw new CborError(`cannot encode a ${describe(key)} as a map key`);
      }
      this.item(key, level);
      this.item(entry, level);
    }
    this.ancestors.delete(value);
  }
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (typeof value !== "object") return typeof value;
  const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
  return typeof name === "string" && name !== "" ? name : "object";
}

/**
 * Encode a wire value. Integer map keys are emitted as major 0 / 1, strings
 * as major 2, `Map`s as maps and arrays as arrays. Throws `CborError` for a
 * value outside the domain (see the module header), `CborDepthError` past
 * 100 levels or on a cycle, `CborSizeError` past `maxBytes`,
 * `CborItemLimitError` past `maxItems`, `TypeError` for a bad option.
 */
export function encodeCbor(value: CborValue, options?: CborOptions): Uint8Array {
  return new Encoder(readLimits(options)).encode(value);
}

// ---------------------------------------------------------------------------
// Decoder

class Decoder {
  private readonly bytes: Uint8Array;
  private readonly view: DataView;
  private readonly maxItems: number;
  private offset = 0;
  private items = 0;

  constructor(bytes: Uint8Array, maxItems: number) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.maxItems = maxItems;
  }

  decode(): CborValue {
    const value = this.item(0);
    if (this.offset !== this.bytes.length) {
      throw new CborDecodeError(
        `${this.bytes.length - this.offset} trailing byte(s) after the top-level item`,
      );
    }
    return value;
  }

  private remaining(): number {
    return this.bytes.length - this.offset;
  }

  private need(n: number, what: string): void {
    if (n > this.remaining()) {
      throw new CborDecodeError(
        `truncated: ${what} needs ${n} more byte(s) at offset ${this.offset}`,
      );
    }
  }

  private countItem(): void {
    this.items += 1;
    if (this.items > this.maxItems) throw new CborItemLimitError(this.maxItems);
  }

  /**
   * The argument for additional info `info`. Values that do not fit a safe
   * integer come back as a number ≥ 2^53, exact enough to fail every
   * comparison a caller makes (safe-integer check, remaining bytes).
   */
  private argument(info: number, major: number): number {
    if (info < 24) return info;
    switch (info) {
      case 24: {
        this.need(1, "argument");
        const v = this.view.getUint8(this.offset);
        this.offset += 1;
        return v;
      }
      case 25: {
        this.need(2, "argument");
        const v = this.view.getUint16(this.offset);
        this.offset += 2;
        return v;
      }
      case 26: {
        this.need(4, "argument");
        const v = this.view.getUint32(this.offset);
        this.offset += 4;
        return v;
      }
      case 27: {
        this.need(8, "argument");
        const hi = this.view.getUint32(this.offset);
        const lo = this.view.getUint32(this.offset + 4);
        this.offset += 8;
        return hi * TWO_32 + lo;
      }
      case 31:
        throw new CborDecodeError(
          major === 7
            ? `unexpected break (0xff) at offset ${this.offset - 1}`
            : `indefinite-length item at offset ${this.offset - 1} is not supported`,
        );
      default:
        throw new CborDecodeError(
          `reserved additional information ${info} at offset ${this.offset - 1}`,
        );
    }
  }

  /** One data item; `depth` is the number of containers enclosing it. */
  private item(depth: number): CborValue {
    this.countItem();
    this.need(1, "initial byte");
    const initial = this.view.getUint8(this.offset);
    this.offset += 1;
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0: {
        const n = this.argument(info, major);
        if (!Number.isSafeInteger(n)) {
          throw new CborDecodeError("unsigned integer outside the safe integer range");
        }
        return n;
      }
      case 1: {
        const n = this.argument(info, major);
        if (n > Number.MAX_SAFE_INTEGER - 1) {
          throw new CborDecodeError("negative integer outside the safe integer range");
        }
        return -1 - n;
      }
      case 2:
      case 3: {
        const length = this.argument(info, major);
        this.need(length, "string");
        const text = utf8Read(this.bytes, this.offset, length);
        this.offset += length;
        return text;
      }
      case 4:
        return this.array(this.argument(info, major), depth);
      case 5:
        return this.map(this.argument(info, major), depth);
      case 6:
        throw new CborDecodeError(`tag at offset ${this.offset - 1}: GSE CBOR carries no tags`);
      default:
        return this.simple(info);
    }
  }

  private enter(depth: number): number {
    const level = depth + 1;
    if (level > CBOR_MAX_DEPTH) throw new CborDepthError(CBOR_MAX_DEPTH);
    return level;
  }

  /** Declared-count checks: bytes remaining first, then the item budget. */
  private declared(count: number, what: string): void {
    // Every item is at least one byte, so a count past the remaining bytes is
    // a truncation, whatever else it may be.
    this.need(count, what);
    if (this.items + count > this.maxItems) throw new CborItemLimitError(this.maxItems);
  }

  private array(count: number, depth: number): CborValue[] {
    this.declared(count, "array");
    const level = this.enter(depth);
    const out: CborValue[] = [];
    for (let i = 0; i < count; i += 1) out.push(this.item(level));
    return out;
  }

  private map(pairs: number, depth: number): Map<CborKey, CborValue> {
    this.declared(pairs * 2, "map");
    const level = this.enter(depth);
    const out = new Map<CborKey, CborValue>();
    for (let i = 0; i < pairs; i += 1) {
      const key = this.key(level);
      if (out.has(key)) {
        throw new CborDecodeError(`duplicate map key ${JSON.stringify(key)}`);
      }
      out.set(key, this.item(level));
    }
    return out;
  }

  /** A map key: only an integer (major 0 / 1) or a string (major 2 / 3). */
  private key(level: number): CborKey {
    this.need(1, "map key");
    const major = this.view.getUint8(this.offset) >> 5;
    if (major > 3) {
      throw new CborDecodeError(
        `map key at offset ${this.offset} is not an integer or a string (major type ${major})`,
      );
    }
    return this.item(level) as CborKey;
  }

  private simple(info: number): CborValue {
    switch (info) {
      case 20:
        return false;
      case 21:
        return true;
      case 22:
        return null;
      case 25: {
        this.need(2, "float16");
        const v = halfValue(this.view.getUint16(this.offset));
        this.offset += 2;
        return v;
      }
      case 26: {
        this.need(4, "float32");
        const v = this.view.getFloat32(this.offset);
        this.offset += 4;
        return v;
      }
      case 27: {
        this.need(8, "float64");
        const v = this.view.getFloat64(this.offset);
        this.offset += 8;
        return v;
      }
      case 23:
        throw new CborDecodeError(
          `undefined (0xf7) at offset ${this.offset - 1} is not a GSE value`,
        );
      case 24:
        throw new CborDecodeError(
          `two-byte simple value at offset ${this.offset - 1} is not supported`,
        );
      case 31:
        throw new CborDecodeError(`unexpected break (0xff) at offset ${this.offset - 1}`);
      default:
        throw new CborDecodeError(
          info < 20
            ? `simple value ${info} at offset ${this.offset - 1} is not supported`
            : `reserved additional information ${info} at offset ${this.offset - 1}`,
        );
    }
  }
}

/**
 * Decode exactly one CBOR item from the view `bytes` (only the view is read,
 * never the rest of its buffer). Throws `CborSizeError` when the view is
 * longer than `maxBytes`, `CborItemLimitError` past `maxItems`,
 * `CborDepthError` past 100 levels, `CborDecodeError` for anything malformed
 * or outside the GSE subset, `TypeError` for a bad option.
 */
export function decodeCbor(bytes: Uint8Array, options?: CborOptions): CborValue {
  const limits = readLimits(options);
  if (!(bytes instanceof Uint8Array)) throw new TypeError("decodeCbor expects a Uint8Array");
  if (bytes.length > limits.maxBytes) throw new CborSizeError(limits.maxBytes);
  return new Decoder(bytes, limits.maxItems).decode();
}

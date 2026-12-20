/**
 * `contentHash` — the immutable identity of a Revision (M1-07).
 *
 * A Revision is content-addressed: two models with the same meaning hash the
 * same, whatever order their keys were written in. The hash is the SHA-256 of
 * a *canonical* CBOR encoding of the model:
 *
 * - map keys are emitted in bytewise-lexicographic order of their own
 *   deterministic encoding (RFC 8949 §4.2.1), so insertion order never changes
 *   the bytes;
 * - a key that is a canonical non-negative integer spelling (`"1"`, `"10"`) is
 *   encoded as a CBOR unsigned integer, the same way the wire codec keeps
 *   `Versions`, Loop and If children integer-keyed (AGENTS.md, "Integer keys
 *   stay integers"); every other key is a text string;
 * - integers use their shortest head; other numbers are float64.
 *
 * This is an *internal* identity form, distinct from the `!GSE3!` wire encoder
 * (M1-03), whose GSE-compatible CBOR is deliberately key-order-preserving. The
 * SHA-256 is a dependency-free implementation so the package stays pure
 * TypeScript with no Node-only or async crypto (`.claude/rules/gse-core.md`).
 */
import { INTEGER_KEY_PATTERN } from "./schema/integer-keys";

// --- canonical CBOR --------------------------------------------------------

/**
 * UTF-8 bytes of a string, without depending on `TextEncoder` (not in this
 * package's TS lib). Lone surrogates encode as U+FFFD, matching `TextEncoder`.
 */
function utf8Bytes(text: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    let code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        code = 0xfffd;
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      code = 0xfffd;
    }
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code < 0x10000) {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    } else {
      out.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    }
  }
  return out;
}

/** Append the major-type head for `argument` (a non-negative safe integer). */
function pushHead(out: number[], major: number, argument: number): void {
  const base = major << 5;
  if (argument < 24) {
    out.push(base | argument);
  } else if (argument < 0x100) {
    out.push(base | 24, argument);
  } else if (argument < 0x10000) {
    out.push(base | 25, (argument >>> 8) & 0xff, argument & 0xff);
  } else if (argument < 0x100000000) {
    out.push(
      base | 26,
      (argument >>> 24) & 0xff,
      (argument >>> 16) & 0xff,
      (argument >>> 8) & 0xff,
      argument & 0xff,
    );
  } else {
    // 64-bit argument for lengths/ints beyond 2^32; split into two 32-bit halves.
    const high = Math.floor(argument / 0x100000000);
    const low = argument % 0x100000000;
    out.push(
      base | 27,
      (high >>> 24) & 0xff,
      (high >>> 16) & 0xff,
      (high >>> 8) & 0xff,
      high & 0xff,
      (low >>> 24) & 0xff,
      (low >>> 16) & 0xff,
      (low >>> 8) & 0xff,
      low & 0xff,
    );
  }
}

function pushInteger(out: number[], value: number): void {
  if (value >= 0) {
    pushHead(out, 0, value);
  } else {
    pushHead(out, 1, -1 - value);
  }
}

function pushFloat64(out: number[], value: number): void {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setFloat64(0, value, false);
  const bytes = new Uint8Array(buffer);
  out.push(0xe0 | 27);
  for (const byte of bytes) out.push(byte);
}

function pushString(out: number[], value: string): void {
  const bytes = utf8Bytes(value);
  pushHead(out, 3, bytes.length);
  for (const byte of bytes) out.push(byte);
}

/** A key is CBOR-integer when it is a canonical non-negative safe integer spelling. */
function isIntegerKey(key: string): boolean {
  return INTEGER_KEY_PATTERN.test(key) && Number.isSafeInteger(Number(key));
}

function encodeKey(key: string): number[] {
  const out: number[] = [];
  if (isIntegerKey(key)) {
    pushHead(out, 0, Number(key));
  } else {
    pushString(out, key);
  }
  return out;
}

/** Bytewise-lexicographic comparison of two byte arrays (RFC 8949 §4.2.1). */
function compareBytes(a: number[], b: number[]): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return a.length - b.length;
}

function encodeValue(out: number[], value: unknown): void {
  if (value === null) {
    out.push(0xf6);
    return;
  }
  if (typeof value === "boolean") {
    out.push(value ? 0xf5 : 0xf4);
    return;
  }
  if (typeof value === "number") {
    if (Number.isInteger(value) && Number.isSafeInteger(value)) {
      pushInteger(out, value);
    } else {
      pushFloat64(out, value);
    }
    return;
  }
  if (typeof value === "string") {
    pushString(out, value);
    return;
  }
  if (Array.isArray(value)) {
    pushHead(out, 4, value.length);
    for (const item of value) encodeValue(out, item);
    return;
  }
  if (typeof value === "object") {
    // Own enumerable keys with a defined value; `undefined` is "no value".
    const entries: { key: number[]; value: unknown }[] = [];
    for (const key of Object.keys(value as Record<string, unknown>)) {
      const entryValue = (value as Record<string, unknown>)[key];
      if (entryValue === undefined) continue;
      entries.push({ key: encodeKey(key), value: entryValue });
    }
    entries.sort((a, b) => compareBytes(a.key, b.key));
    pushHead(out, 5, entries.length);
    for (const entry of entries) {
      for (const byte of entry.key) out.push(byte);
      encodeValue(out, entry.value);
    }
    return;
  }
  throw new TypeError(`contentHash cannot encode a ${typeof value} value`);
}

/** The canonical CBOR encoding of a model value, as bytes. */
export function encodeCanonicalCbor(value: unknown): Uint8Array {
  const out: number[] = [];
  encodeValue(out, value);
  return Uint8Array.from(out);
}

// --- SHA-256 (dependency-free, synchronous) --------------------------------

const K = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** Lowercase hex SHA-256 digest of `bytes`. */
export function sha256Hex(bytes: Uint8Array): string {
  // Eight running state words, kept as scalars so no `noUncheckedIndexedAccess`
  // read stands between the algorithm and the maths.
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLength = bytes.length * 8;
  // Message + 0x80 + zero padding to 56 mod 64 + 64-bit big-endian length.
  const paddedLength = (((bytes.length + 8) >> 6) << 6) + 64;
  const message = new Uint8Array(paddedLength);
  message.set(bytes);
  message[bytes.length] = 0x80;
  const view = new DataView(message.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
  view.setUint32(paddedLength - 4, bitLength >>> 0, false);

  // TypedArray reads are `number | undefined` under this package's
  // `noUncheckedIndexedAccess`; every index below is in range, so `?? 0` only
  // satisfies the checker and never changes a digest.
  const at = (array: Uint32Array, index: number): number => array[index] ?? 0;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLength; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const w15 = at(w, i - 15);
      const w2 = at(w, i - 2);
      const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
      const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
      w[i] = (at(w, i - 16) + s0 + at(w, i - 7) + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let hh = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + S1 + ch + at(K, i) + at(w, i)) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + hh) >>> 0;
  }

  const toHex = (value: number): string => (value >>> 0).toString(16).padStart(8, "0");
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(toHex).join("");
}

/** SHA-256 of the canonical CBOR encoding of `model`. */
export function contentHash(model: unknown): string {
  return sha256Hex(encodeCanonicalCbor(model));
}

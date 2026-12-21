/**
 * LibCompress decompression — decode only, with an output cap.
 *
 * Source: `LibCompress.lua` (GPL-2.0) at WoWAddonMirrors/LibCompress
 * `ebe8f389` (wowace svn trunk r83), the library GSE ≤ 3.2.27 loaded
 * (`.pkgmeta` externals at GSE `f336a08d`). Read for the wire format and
 * reimplemented; nothing is copied.
 *
 * The first byte selects the method (`LibCompress.lua:17-21`, `780-814`):
 * - `\001` store: the rest of the payload verbatim (`770-778`).
 * - `\002` LZW: dictionary codes, variable-length byte encoding (`97-137`,
 *   `194-233`). A code 1-249 is one byte; otherwise `256 - d` then `d`
 *   base-255 digits, low first, each + 1.
 * - `\003` Huffman: a five-byte header (method, symbol count - 1, 24-bit
 *   little-endian original size), a symbol/code map, then the bitstream
 *   (`616-758`). Bits are packed little-endian. Each map entry is the symbol
 *   (8 bits) then its code, escaped so a `0` bit is `0`, a `1` bit is `1 0`,
 *   and `1 1` ends the code; the data stream then follows immediately, not
 *   byte-aligned, and is matched code by code until the declared size.
 *
 * Anything else is `UnknownCompressionMethodError`.
 *
 * Stricter than LibCompress on purpose (`docs/GSE_FORMAT.md` §9, "Legacy
 * decode rules"):
 * - Every method enforces the output cap while decoding, never after
 *   allocation: `maxOutputBytes`, default 4,194,304, inclusive. A Huffman
 *   header that declares more is refused before any output.
 * - The first LZW code must be a literal byte. Later codes must already be in
 *   the dictionary or equal the next index (the KwKwK case); any other code
 *   (LibCompress silently treats it as the next index) or a truncated code is a
 *   `LegacyDecodeError`.
 * - A truncated Huffman header, map or bitstream, a zero-length Huffman code,
 *   a code longer than 32 bits, or a map that is not a prefix code is a
 *   `LegacyDecodeError`.
 */
import { LegacyDecodeError, LegacyOutputCapError, UnknownCompressionMethodError } from "./errors";

/** The three LibCompress methods GSE could have produced. */
export type LibCompressMethod = "store" | "lzw" | "huffman";

/** Default decompressed output cap, in bytes (`docs/GSE_FORMAT.md` §9). */
export const MAX_LEGACY_OUTPUT_BYTES = 4_194_304;

export interface LegacyDecompressOptions {
  /**
   * Largest permitted output, in bytes; defaults to 4,194,304. Output of exactly
   * this length is allowed; anything that would exceed it throws
   * `LegacyOutputCapError`. Must be a positive integer: `0`, negative,
   * fractional, `NaN` and `Infinity` throw `TypeError`.
   */
  maxOutputBytes?: number;
}

/**
 * The output cap an options object asks for, or the default.
 *
 * @throws TypeError when `maxOutputBytes` is present and not a positive integer.
 */
export function resolveOutputCap(options?: LegacyDecompressOptions): number {
  const cap = options?.maxOutputBytes;
  if (cap === undefined) return MAX_LEGACY_OUTPUT_BYTES;
  if (typeof cap !== "number" || !Number.isSafeInteger(cap) || cap < 1) {
    throw new TypeError(`maxOutputBytes must be a positive integer, got ${String(cap)}`);
  }
  return cap;
}

/**
 * Decompress a LibCompress payload (method byte first).
 *
 * @throws TypeError when `maxOutputBytes` is not a positive integer.
 * @throws UnknownCompressionMethodError for an empty payload or a method byte
 *   other than 1, 2 or 3.
 * @throws LegacyOutputCapError when the output would exceed the cap.
 * @throws LegacyDecodeError for a malformed LZW or Huffman stream.
 */
export function decompressLibCompress(
  data: Uint8Array,
  options?: LegacyDecompressOptions,
): Uint8Array {
  const cap = resolveOutputCap(options);
  const method = data[0];
  switch (method) {
    case 1:
      return decompressStore(data, cap);
    case 2:
      return decompressLzw(data, cap);
    case 3:
      return decompressHuffman(data, cap);
    default:
      throw new UnknownCompressionMethodError(method);
  }
}

// ---------------------------------------------------------------------------
// \001 store

function decompressStore(data: Uint8Array, cap: number): Uint8Array {
  const length = data.length - 1;
  if (length > cap) throw new LegacyOutputCapError("store", cap);
  return data.slice(1);
}

// ---------------------------------------------------------------------------
// \002 LZW

/** Largest digit count LibCompress `encode` can write: lead byte 250 = 256 - 6. */
const LZW_MAX_DIGITS = 6;

/**
 * Read one LZW code at `pos`. Returns the code and the byte length of its
 * encoding. A lead byte below 250 is the code itself; otherwise `256 - lead`
 * base-255 digits follow, low first, each stored + 1.
 */
function readLzwCode(data: Uint8Array, pos: number): { code: number; length: number } {
  const lead = data[pos];
  if (lead === undefined) throw new LegacyDecodeError("LZW stream is truncated inside a code");
  if (lead < 250) return { code: lead, length: 1 };
  const digits = 256 - lead;
  if (digits > LZW_MAX_DIGITS || pos + digits >= data.length) {
    throw new LegacyDecodeError(`LZW stream is truncated inside a ${digits}-digit code`);
  }
  let code = 0;
  let scale = 1;
  for (let i = 1; i <= digits; i += 1) {
    code += ((data[pos + i] ?? 0) - 1) * scale;
    scale *= 255;
  }
  return { code, length: digits + 1 };
}

/** A growable byte buffer whose capacity never exceeds `cap`. */
class CappedOutput {
  private buffer: Uint8Array;
  length = 0;

  constructor(
    private readonly cap: number,
    private readonly method: LibCompressMethod,
    initial: number,
  ) {
    this.buffer = new Uint8Array(Math.min(cap, Math.max(initial, 1024)));
  }

  /** Make room for `count` more bytes, or throw the cap error before allocating. */
  reserve(count: number): Uint8Array {
    const needed = this.length + count;
    if (needed > this.cap) throw new LegacyOutputCapError(this.method, this.cap);
    if (needed > this.buffer.length) {
      const grown = new Uint8Array(Math.min(this.cap, Math.max(needed, this.buffer.length * 2)));
      grown.set(this.buffer.subarray(0, this.length));
      this.buffer = grown;
    }
    return this.buffer;
  }

  result(): Uint8Array {
    return this.buffer.length === this.length ? this.buffer : this.buffer.slice(0, this.length);
  }
}

function decompressLzw(data: Uint8Array, cap: number): Uint8Array {
  // Dictionary entry `c >= 256` is `prefix[c] .. suffix[c]`; entries below 256
  // are the literal byte. `first` is the entry's first byte, `size` its length.
  const prefix: number[] = [];
  const suffix: number[] = [];
  const first: number[] = [];
  const size: number[] = [];
  for (let byte = 0; byte < 256; byte += 1) {
    prefix.push(-1);
    suffix.push(byte);
    first.push(byte);
    size.push(1);
  }

  const out = new CappedOutput(cap, "lzw", data.length * 4);
  let pos = 1;

  const firstCode = readLzwCode(data, pos);
  if (firstCode.code < 0 || firstCode.code > 255) {
    throw new LegacyDecodeError(`First LZW code must be a literal byte, got ${firstCode.code}`);
  }
  pos += firstCode.length;
  out.reserve(1)[0] = firstCode.code;
  out.length = 1;
  let previous = firstCode.code;

  while (pos < data.length) {
    const { code, length } = readLzwCode(data, pos);
    pos += length;
    const next = size.length;
    let entry: number;
    if (code >= 0 && code < next) {
      entry = code;
      prefix.push(previous);
      suffix.push(first[code] as number);
      first.push(first[previous] as number);
      size.push((size[previous] as number) + 1);
    } else if (code === next) {
      // KwKwK: the code being defined right now, `previous .. previous[0]`.
      prefix.push(previous);
      suffix.push(first[previous] as number);
      first.push(first[previous] as number);
      size.push((size[previous] as number) + 1);
      entry = next;
    } else {
      throw new LegacyDecodeError(`LZW code ${code} is not in the dictionary (next index ${next})`);
    }

    const entrySize = size[entry] as number;
    const buffer = out.reserve(entrySize);
    let at = out.length + entrySize - 1;
    let c = entry;
    while (c >= 256) {
      buffer[at] = suffix[c] as number;
      at -= 1;
      c = prefix[c] as number;
    }
    buffer[at] = c;
    out.length += entrySize;
    previous = entry;
  }
  return out.result();
}

// ---------------------------------------------------------------------------
// \003 Huffman

const HUFFMAN_HEADER_BYTES = 5;
const HUFFMAN_MAX_CODE_BITS = 32;

/** Little-endian bit reader over `data` from `start`. */
class BitReader {
  private bytePos: number;
  private bitPos = 0;

  constructor(
    private readonly data: Uint8Array,
    start: number,
  ) {
    this.bytePos = start;
  }

  /** The next bit, or -1 when the input is exhausted. */
  bit(): number {
    const byte = this.data[this.bytePos];
    if (byte === undefined) return -1;
    const value = (byte >> this.bitPos) & 1;
    this.bitPos += 1;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.bytePos += 1;
    }
    return value;
  }

  /** The next `count` bits as a little-endian integer, or -1 when exhausted. */
  bits(count: number): number {
    let value = 0;
    for (let i = 0; i < count; i += 1) {
      const bit = this.bit();
      if (bit < 0) return -1;
      value |= bit << i;
    }
    return value;
  }
}

/** A binary trie of Huffman codes: `child[node][bit]`, `symbol[node]` (-1 inside). */
interface CodeTrie {
  zero: number[];
  one: number[];
  symbol: number[];
}

function trieNode(trie: CodeTrie): number {
  trie.zero.push(-1);
  trie.one.push(-1);
  trie.symbol.push(-1);
  return trie.symbol.length - 1;
}

function decompressHuffman(data: Uint8Array, cap: number): Uint8Array {
  if (data.length < HUFFMAN_HEADER_BYTES) {
    throw new LegacyDecodeError("Huffman stream is shorter than its five-byte header");
  }
  const symbolCount = (data[1] as number) + 1;
  const declaredSize =
    (data[2] as number) | ((data[3] as number) << 8) | ((data[4] as number) << 16);
  if (declaredSize > cap) throw new LegacyOutputCapError("huffman", cap);

  const reader = new BitReader(data, HUFFMAN_HEADER_BYTES);
  const trie: CodeTrie = { zero: [], one: [], symbol: [] };
  const root = trieNode(trie);

  for (let i = 0; i < symbolCount; i += 1) {
    const symbol = reader.bits(8);
    if (symbol < 0) throw new LegacyDecodeError("Cannot decode Huffman map: input ended");
    let node = root;
    let codeLength = 0;
    for (;;) {
      const lead = reader.bit();
      if (lead < 0) throw new LegacyDecodeError("Cannot decode Huffman map: input ended");
      let bit: number;
      if (lead === 0) {
        bit = 0;
      } else {
        const second = reader.bit();
        if (second < 0) throw new LegacyDecodeError("Cannot decode Huffman map: input ended");
        if (second === 1) break;
        bit = 1;
      }
      codeLength += 1;
      if (codeLength > HUFFMAN_MAX_CODE_BITS) {
        throw new LegacyDecodeError(`Unsupported Huffman code length (${codeLength})`);
      }
      if ((trie.symbol[node] as number) >= 0) {
        throw new LegacyDecodeError("Huffman map is not a prefix code");
      }
      const children = bit === 0 ? trie.zero : trie.one;
      let child = children[node] as number;
      if (child < 0) {
        child = trieNode(trie);
        children[node] = child;
      }
      node = child;
    }
    if (codeLength === 0) throw new LegacyDecodeError("Huffman map has a zero-length code");
    if (
      (trie.symbol[node] as number) >= 0 ||
      (trie.zero[node] as number) >= 0 ||
      (trie.one[node] as number) >= 0
    ) {
      throw new LegacyDecodeError("Huffman map is not a prefix code");
    }
    trie.symbol[node] = symbol;
  }

  const out = new Uint8Array(declaredSize);
  for (let produced = 0; produced < declaredSize; produced += 1) {
    let node = root;
    for (;;) {
      const bit = reader.bit();
      if (bit < 0) throw new LegacyDecodeError("Huffman stream ended before its declared size");
      node = (bit === 0 ? trie.zero[node] : trie.one[node]) as number;
      if (node < 0)
        throw new LegacyDecodeError("Huffman stream holds a code that is not in its map");
      const symbol = trie.symbol[node] as number;
      if (symbol >= 0) {
        out[produced] = symbol;
        break;
      }
    }
  }
  return out;
}

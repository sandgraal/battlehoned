/**
 * LibCompress decompression — decode only, with an output cap.
 *
 * Source: `LibCompress.lua` (GPL-2.0) at WoWAddonMirrors/LibCompress
 * `ebe8f389` (wowace svn trunk r83), the library GSE ≤ 3.2.27 loaded
 * (`.pkgmeta` externals at GSE `f336a08d`).
 *
 * The first byte selects the method (`LibCompress.lua:17-21`, `780-814`):
 * - `\001` store: the rest of the payload verbatim (`770-778`).
 * - `\002` LZW: dictionary codes, variable-length byte encoding (`97-137`,
 *   `194-233`).
 * - `\003` Huffman: a five-byte header (method, symbol count - 1, 24-bit
 *   little-endian original size), a symbol/code map, then the bitstream
 *   (`616-758`).
 * Anything else is `UnknownCompressionMethodError`.
 *
 * Stricter than LibCompress on purpose (`docs/GSE_FORMAT.md` §9, "Legacy
 * decode rules"):
 * - Every method enforces the output cap while decoding, never after
 *   allocation: `maxOutputBytes`, default 4,194,304, inclusive. A Huffman
 *   header that declares more is refused before any output.
 * - LZW accepts only a code already in the dictionary or equal to the next
 *   index; any other code (LibCompress silently treats it as the next index)
 *   or a truncated code is a `LegacyDecodeError`.
 * - A truncated Huffman header or map, a zero-length Huffman code, or a code
 *   longer than 32 bits is a `LegacyDecodeError`.
 */
import { NotImplementedError } from "../../errors";

/** The three LibCompress methods GSE could have produced. */
export type LibCompressMethod = "store" | "lzw" | "huffman";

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
 * @throws NotImplementedError until M1-04.
 */
export function decompressLibCompress(
  _data: Uint8Array,
  _options?: LegacyDecompressOptions,
): Uint8Array {
  throw new NotImplementedError("M1-04", "decompressLibCompress()");
}

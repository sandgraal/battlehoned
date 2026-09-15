/**
 * GSE's legacy 6-bit text encoding — decode only.
 *
 * Source: `GSE/API/Serialisation.lua:8-198` at `f336a08d` (the parent of
 * `dc4fffd8`, where it was deleted) in TimothyLuke/GSE-Advanced-Macro-Compiler;
 * identical in `GSE_2.4.10` (`Serialisation.lua:36-87`). Read, not copied: that
 * repository is All Rights Reserved (`docs/DATA_SOURCES.md`).
 *
 * - Alphabet `a-z`, `A-Z`, `0-9`, then `(` and `)`; index 0 is `a`
 *   (`bytetoB64`, lines 8-73).
 * - Little-endian bit packing (`decodeB64`, lines 174-198): each character
 *   contributes its six bits above the bits already buffered; a byte is taken
 *   from the low eight bits whenever eight are buffered.
 * - No padding and no prefix. A string of `n` characters yields
 *   `floor(6n / 8)` bytes.
 *
 * Stricter than GSE on purpose (`docs/GSE_FORMAT.md` §9, "Legacy decode
 * rules"); GSE reads an unknown character as 0 and ignores leftover bits:
 * - Raw input over 1,048,576 characters is `LegacyInputSizeError`, checked on
 *   the string as given, before anything else.
 * - Leading and trailing ASCII whitespace is trimmed and internal space, tab,
 *   CR and LF are removed. Any other character outside the alphabet (`!`, `-`,
 *   `+`, `/`, `=`, U+00A0, U+200B, non-ASCII letters) is a `LegacyDecodeError`.
 * - A length of 1 mod 4, or non-zero bits left over after the last whole byte,
 *   is a `LegacyDecodeError`.
 *
 * The positions of `(` and `)` (62 and 63) are **verify** in
 * `docs/GSE_FORMAT.md` §8 until a real pre-3.2.28 capture lands (M0-04).
 */
import { excerpt, LegacyDecodeError, LegacyInputSizeError } from "./errors";

/** Raw legacy input cap, in characters (`docs/GSE_FORMAT.md` §9). */
export const MAX_LEGACY_INPUT_CHARS = 1_048_576;

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";

/** Character code → alphabet index, or -1. Built once; ASCII only. */
const INDEX_OF_CODE: Int8Array = (() => {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < ALPHABET.length; i += 1) {
    table[ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

/** ASCII whitespace GSE players paste around and inside a wrapped string. */
const EDGE_WHITESPACE = /^[ \t\r\n\f\v]+|[ \t\r\n\f\v]+$/g;
const INNER_WHITESPACE = /[ \t\r\n]/g;

/**
 * Refuse input over the raw character cap. Counted on the string as given,
 * before any normalisation, so a wrapped paste is measured as pasted.
 */
export function assertLegacyInputSize(encoded: string): void {
  if (encoded.length > MAX_LEGACY_INPUT_CHARS) {
    throw new LegacyInputSizeError(MAX_LEGACY_INPUT_CHARS);
  }
}

/**
 * Trim ASCII whitespace at both ends and remove space, tab, CR and LF inside
 * the body (§9 pasted-string normalisation). Nothing else is touched.
 */
export function normaliseLegacyText(encoded: string): string {
  return encoded.replace(EDGE_WHITESPACE, "").replace(INNER_WHITESPACE, "");
}

/**
 * Decode GSE 6-bit text to bytes.
 *
 * @throws LegacyInputSizeError for raw input over 1,048,576 characters.
 * @throws LegacyDecodeError for a character outside the alphabet, a length of
 *   1 mod 4, or non-zero leftover bits.
 */
export function decodeLegacyBase64(encoded: string): Uint8Array {
  assertLegacyInputSize(encoded);
  const text = normaliseLegacyText(encoded);
  const length = text.length;
  if (length % 4 === 1) {
    throw new LegacyDecodeError(
      `Legacy 6-bit text has ${length} characters; a length of 1 mod 4 cannot come from whole bytes`,
    );
  }

  const out = new Uint8Array(Math.floor((6 * length) / 8));
  let produced = 0;
  let bitfield = 0;
  let bitCount = 0;
  for (let i = 0; i < length; i += 1) {
    const code = text.charCodeAt(i);
    const index = code < 128 ? INDEX_OF_CODE[code] : -1;
    if (index === undefined || index < 0) {
      throw new LegacyDecodeError(
        `Legacy 6-bit text has a character outside its alphabet at position ${i}: ${excerpt(
          JSON.stringify(text.charAt(i)),
        )}`,
      );
    }
    bitfield |= index << bitCount;
    bitCount += 6;
    if (bitCount >= 8) {
      out[produced] = bitfield & 0xff;
      produced += 1;
      bitfield >>>= 8;
      bitCount -= 8;
    }
  }
  if (bitfield !== 0) {
    throw new LegacyDecodeError(
      `Legacy 6-bit text ends with ${bitCount} leftover bits that are not zero`,
    );
  }
  return out;
}

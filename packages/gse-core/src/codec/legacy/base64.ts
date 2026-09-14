/**
 * GSE's legacy 6-bit text encoding — decode only.
 *
 * Source: `GSE/API/Serialisation.lua:8-198` at `f336a08d` (the parent of
 * `dc4fffd8`, where it was deleted) in TimothyLuke/GSE-Advanced-Macro-Compiler;
 * identical in `GSE_2.4.10` (`Serialisation.lua:36-87`). Read, not copied: that
 * repository is All Rights Reserved (`docs/DATA_SOURCES.md`).
 *
 * - Alphabet `a-z`, `A-Z`, `0-9`, then `(` and `)`; index 0 is `a`.
 * - Little-endian bit packing: each character contributes its six bits above
 *   the bits already buffered; a byte is taken from the low eight bits.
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
 *
 * @throws NotImplementedError until M1-04.
 */
import { NotImplementedError } from "../../errors";

export function decodeLegacyBase64(_encoded: string): Uint8Array {
  throw new NotImplementedError("M1-04", "decodeLegacyBase64()");
}

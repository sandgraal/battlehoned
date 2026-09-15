/**
 * Strict UTF-8 → string, for the decompressed AceSerializer text.
 *
 * WoW strings are UTF-8, so a legacy payload's bytes are UTF-8 text with the
 * AceSerializer control characters in ASCII. This decoder is deliberately
 * environment-free (the package's `lib` is ES2023 only, no `TextDecoder`
 * typing) and strict: an overlong form, a surrogate code point, a code point
 * above U+10FFFF or a truncated sequence is a `LegacyDecodeError`, never a
 * silent U+FFFD, so a corrupted paste fails loudly rather than importing
 * mangled macro text. A leading BOM is kept, not stripped.
 */
import { LegacyDecodeError } from "./errors";

/** Code units are flushed to a string in chunks of this size. */
const CHUNK = 8192;

function malformed(offset: number): LegacyDecodeError {
  return new LegacyDecodeError(`Legacy payload is not valid UTF-8 at byte ${offset}`);
}

export function decodeUtf8(bytes: Uint8Array): string {
  const parts: string[] = [];
  let units: number[] = [];
  const flush = (): void => {
    parts.push(String.fromCharCode(...units));
    units = [];
  };

  const length = bytes.length;
  let i = 0;
  while (i < length) {
    const b0 = bytes[i] as number;
    let codePoint: number;
    if (b0 < 0x80) {
      codePoint = b0;
      i += 1;
    } else {
      let need: number;
      let min: number;
      if (b0 >= 0xc2 && b0 <= 0xdf) {
        need = 1;
        min = 0x80;
        codePoint = b0 & 0x1f;
      } else if (b0 >= 0xe0 && b0 <= 0xef) {
        need = 2;
        min = 0x800;
        codePoint = b0 & 0x0f;
      } else if (b0 >= 0xf0 && b0 <= 0xf4) {
        need = 3;
        min = 0x10000;
        codePoint = b0 & 0x07;
      } else {
        throw malformed(i);
      }
      if (i + need >= length) throw malformed(i);
      for (let k = 1; k <= need; k += 1) {
        const b = bytes[i + k] as number;
        if ((b & 0xc0) !== 0x80) throw malformed(i + k);
        codePoint = (codePoint << 6) | (b & 0x3f);
      }
      if (codePoint < min || codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
        throw malformed(i);
      }
      i += need + 1;
    }

    if (codePoint >= 0x10000) {
      const offset = codePoint - 0x10000;
      units.push(0xd800 | (offset >> 10), 0xdc00 | (offset & 0x3ff));
    } else {
      units.push(codePoint);
    }
    if (units.length >= CHUNK) flush();
  }
  if (units.length > 0) flush();
  return parts.join("");
}

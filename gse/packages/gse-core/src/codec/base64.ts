/**
 * `codec/base64.ts` — RFC 4648 §4 standard Base64 with `=` padding, the
 * alphabet `C_EncodingUtil.EncodeBase64` / `DecodeBase64` use
 * (`docs/GSE_FORMAT.md` §1.1).
 *
 * Hand-rolled because this package compiles against `lib: ["ES2023"]` with no
 * DOM (`atob`) and no Node (`Buffer`). The decoder is deliberately stricter
 * than the game's (§9 "Base64"): the caller has already removed the ASCII
 * whitespace a pasted string may carry, so here any character outside the
 * alphabet, a length that is not a multiple of four, missing or misplaced
 * padding, anything after the padding, and non-zero padding bits (RFC 4648
 * §3.5) are all `MalformedExportError`. GSE's own decoder skips non-alphabet
 * bytes; we fail loudly so a corrupted paste is never silently repaired.
 */
import { MalformedExportError } from "./errors";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Sextet for each char code, or -1 outside the alphabet (`=` included). */
const SEXTETS = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) SEXTETS[ALPHABET.charCodeAt(i)] = i;

const PAD = 0x3d; // "="

/** Standard, padded Base64 of `bytes`. */
export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let chunk = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const triple =
      ((bytes[i] as number) << 16) | ((bytes[i + 1] as number) << 8) | (bytes[i + 2] as number);
    chunk +=
      ALPHABET[(triple >> 18) & 63]! +
      ALPHABET[(triple >> 12) & 63]! +
      ALPHABET[(triple >> 6) & 63]! +
      ALPHABET[triple & 63]!;
    if (chunk.length >= 8192) {
      parts.push(chunk);
      chunk = "";
    }
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const b0 = bytes[i] as number;
    chunk += ALPHABET[b0 >> 2]! + ALPHABET[(b0 & 3) << 4]! + "==";
  } else if (rest === 2) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1] as number;
    chunk +=
      ALPHABET[b0 >> 2]! + ALPHABET[((b0 & 3) << 4) | (b1 >> 4)]! + ALPHABET[(b1 & 15) << 2]! + "=";
  }
  parts.push(chunk);
  return parts.length === 1 ? chunk : parts.join("");
}

/**
 * Strict decode of `text` (already stripped of whitespace by the caller).
 *
 * @throws MalformedExportError as the module header describes.
 */
export function decodeBase64(text: string): Uint8Array {
  const length = text.length;
  if (length === 0) throw new MalformedExportError("Base64 body is empty");
  if (length % 4 !== 0) {
    throw new MalformedExportError(
      `Base64 body length ${length} is not a multiple of four (missing padding?)`,
    );
  }
  let pads = 0;
  if (text.charCodeAt(length - 1) === PAD) {
    pads = text.charCodeAt(length - 2) === PAD ? 2 : 1;
  }
  const dataChars = length - pads;
  const out = new Uint8Array((length / 4) * 3 - pads);
  let o = 0;
  let i = 0;
  // Full quanta, then the possibly padded last one.
  const fullEnd = pads === 0 ? dataChars : dataChars - (4 - pads);
  for (; i < fullEnd; i += 4) {
    const s0 = sextetAt(text, i);
    const s1 = sextetAt(text, i + 1);
    const s2 = sextetAt(text, i + 2);
    const s3 = sextetAt(text, i + 3);
    const triple = (s0 << 18) | (s1 << 12) | (s2 << 6) | s3;
    out[o] = triple >> 16;
    out[o + 1] = (triple >> 8) & 0xff;
    out[o + 2] = triple & 0xff;
    o += 3;
  }
  if (pads === 1) {
    const s0 = sextetAt(text, i);
    const s1 = sextetAt(text, i + 1);
    const s2 = sextetAt(text, i + 2);
    if ((s2 & 0b11) !== 0) {
      throw new MalformedExportError("Base64 padding bits are not zero (RFC 4648 §3.5)");
    }
    out[o] = (s0 << 2) | (s1 >> 4);
    out[o + 1] = ((s1 & 15) << 4) | (s2 >> 2);
  } else if (pads === 2) {
    const s0 = sextetAt(text, i);
    const s1 = sextetAt(text, i + 1);
    if ((s1 & 0b1111) !== 0) {
      throw new MalformedExportError("Base64 padding bits are not zero (RFC 4648 §3.5)");
    }
    out[o] = (s0 << 2) | (s1 >> 4);
  }
  return out;
}

/** The sextet at `index`; `=` and every non-alphabet character are malformed here. */
function sextetAt(text: string, index: number): number {
  const code = text.charCodeAt(index);
  const sextet = code < 128 ? (SEXTETS[code] as number) : -1;
  if (sextet < 0) {
    throw new MalformedExportError(
      code === PAD
        ? `Base64 padding at character ${index} is not at the end of the body`
        : `Base64 body has a character outside the standard alphabet at position ${index}`,
    );
  }
  return sextet;
}

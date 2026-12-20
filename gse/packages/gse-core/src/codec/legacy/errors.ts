/**
 * Typed errors for the legacy (pre-3.2.28) decoder.
 *
 * There is exactly one `LegacyDecodeError`: the M1-03T seam introduced it
 * (`decode()` routes a string with no `!GSE…!` prefix to `codec/legacy/`),
 * `src/index.ts` exports it, and every legacy failure is an instance of this
 * class or one of the subclasses below.
 *
 * Every message stays under 200 characters, so attacker text is never echoed
 * at length (`docs/GSE_FORMAT.md` §9, "Legacy decode rules"): anything taken
 * from the input goes through {@link excerpt} first.
 */
import type { LibCompressMethod } from "./libcompress";

/** Longest slice of input text an error message may echo. */
const EXCERPT_CHARS = 32;

/**
 * `text` cut to at most {@link EXCERPT_CHARS} characters, with an ellipsis
 * when it was longer. Use for every message that repeats input.
 */
export function excerpt(text: string, max = EXCERPT_CHARS): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** A no-prefix string that the legacy pipeline could not decode. */
export class LegacyDecodeError extends Error {
  override name = "LegacyDecodeError";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

/**
 * The raw input is longer than the legacy path accepts: 1,048,576 characters,
 * counted on the string as given, before whitespace normalisation, 6-bit
 * decoding or decompression (`docs/GSE_FORMAT.md` §9).
 *
 * `limit` is the cap in characters (1048576).
 */
export class LegacyInputSizeError extends LegacyDecodeError {
  override name = "LegacyInputSizeError";
  readonly limit: number;

  constructor(limit: number) {
    super(`Legacy export string is longer than the ${limit}-character limit`);
    this.limit = limit;
  }
}

/**
 * The first byte of a LibCompress payload is not a method GSE could have
 * produced (`\001` store, `\002` LZW, `\003` Huffman). LibCompress itself
 * answers `"Unknown compression method (<n>)"` (`LibCompress.lua:807-814`).
 *
 * `methodByte` is the byte (`undefined` for empty input); the message names
 * the byte in decimal.
 */
export class UnknownCompressionMethodError extends LegacyDecodeError {
  override name = "UnknownCompressionMethodError";
  readonly methodByte: number | undefined;

  constructor(methodByte: number | undefined) {
    super(
      methodByte === undefined
        ? "Unknown LibCompress compression method (empty payload)"
        : `Unknown LibCompress compression method (${methodByte})`,
    );
    this.methodByte = methodByte;
  }
}

/**
 * Decompression would produce more than the output cap: `maxOutputBytes`, or
 * 4,194,304 bytes when it is not given. Output of exactly the cap is allowed;
 * one byte more is not. Store, LZW and Huffman enforce it while decoding, never
 * after allocation; a Huffman header that declares more than the cap is
 * refused before any output.
 *
 * `method` is the LibCompress method that hit the cap; `limit` is the cap in
 * bytes; the message names the method and the limit in decimal.
 */
export class LegacyOutputCapError extends LegacyDecodeError {
  override name = "LegacyOutputCapError";
  readonly method: LibCompressMethod;
  readonly limit: number;

  constructor(method: LibCompressMethod, limit: number) {
    super(`LibCompress ${METHOD_LABEL[method]} output would exceed the ${limit}-byte limit`);
    this.method = method;
    this.limit = limit;
  }
}

const METHOD_LABEL: Record<LibCompressMethod, string> = {
  store: "store",
  lzw: "LZW",
  huffman: "Huffman",
};

/**
 * The AceSerializer-3.0 layer is malformed or over a bound
 * (`AceSerializer-3.0.lua:136-257`, tightened by `docs/GSE_FORMAT.md` §9).
 *
 * The message says what is wrong: `^1` for a missing header, `^^` for a
 * missing terminator, the control code itself (e.g. `^X`), the word "number"
 * plus the offending text for a bad `^N`, the word "table" for a malformed
 * table, "duplicate" for a duplicate table key, and the limit in decimal
 * (`100`, `262144`) for the depth and item caps.
 */
export class AceSerializerError extends LegacyDecodeError {
  override name = "AceSerializerError";

  constructor(message: string) {
    super(message);
  }
}

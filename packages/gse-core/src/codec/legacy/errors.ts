/**
 * Typed errors for the legacy (pre-3.2.28) decoder.
 *
 * `LegacyDecodeError` is real. The M1-03T seam introduced it (`decode()` routes
 * a string with no `!GSE…!` prefix to `codec/legacy/`), `src/index.ts` exports
 * it, and there is exactly one: every legacy failure is an instance of this
 * class.
 *
 * The subclasses are stubs until M1-04: the seam the graders in
 * `tests/legacy-decoder.test.ts` assert against. Each documents the fields and
 * the message content the graders check. Every message stays under 200
 * characters, so attacker text is never echoed at length (`docs/GSE_FORMAT.md`
 * §9, "Legacy decode rules").
 */
import { NotImplementedError } from "../../errors";
import type { LibCompressMethod } from "./libcompress";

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
 * Contract: `name === "LegacyInputSizeError"`; `limit` is the cap in
 * characters (1048576).
 *
 * @throws NotImplementedError until M1-04.
 */
export class LegacyInputSizeError extends LegacyDecodeError {
  declare readonly limit: number;

  constructor(_limit: number) {
    super("LegacyInputSizeError");
    throw new NotImplementedError("M1-04", "LegacyInputSizeError");
  }
}

/**
 * The first byte of a LibCompress payload is not a method GSE could have
 * produced (`\001` store, `\002` LZW, `\003` Huffman). LibCompress itself
 * answers `"Unknown compression method (<n>)"` (`LibCompress.lua:807-814`).
 *
 * Contract: `name === "UnknownCompressionMethodError"`; `methodByte` is the
 * byte (`undefined` for empty input); the message names the byte in decimal.
 *
 * @throws NotImplementedError until M1-04.
 */
export class UnknownCompressionMethodError extends LegacyDecodeError {
  declare readonly methodByte: number | undefined;

  constructor(_methodByte: number | undefined) {
    super("UnknownCompressionMethodError");
    throw new NotImplementedError("M1-04", "UnknownCompressionMethodError");
  }
}

/**
 * Decompression would produce more than the output cap: `maxOutputBytes`, or
 * 4,194,304 bytes when it is not given. Output of exactly the cap is allowed;
 * one byte more is not. Store, LZW and Huffman enforce it while decoding, never
 * after allocation; a Huffman header that declares more than the cap is
 * refused before any output.
 *
 * Contract: `name === "LegacyOutputCapError"`; `method` is the LibCompress
 * method that hit the cap; `limit` is the cap in bytes; the message names the
 * method (`LZW`, `Huffman`, case-insensitive) and the limit in decimal.
 *
 * @throws NotImplementedError until M1-04.
 */
export class LegacyOutputCapError extends LegacyDecodeError {
  declare readonly method: LibCompressMethod;
  declare readonly limit: number;

  constructor(_method: LibCompressMethod, _limit: number) {
    super("LegacyOutputCapError");
    throw new NotImplementedError("M1-04", "LegacyOutputCapError");
  }
}

/**
 * The AceSerializer-3.0 layer is malformed or over a bound
 * (`AceSerializer-3.0.lua:136-257`, tightened by `docs/GSE_FORMAT.md` §9).
 *
 * Contract: `name === "AceSerializerError"`; the message says what is wrong:
 * `^1` for a missing header, `^^` for a missing terminator, the control code
 * itself (e.g. `^X`), the word "number" plus the offending text for a bad
 * `^N`, the word "table" for a malformed table, "duplicate" for a duplicate
 * table key, and the limit in decimal (`100`, `262144`) for the depth and item
 * caps.
 *
 * @throws NotImplementedError until M1-04.
 */
export class AceSerializerError extends LegacyDecodeError {
  constructor(_message: string) {
    super("AceSerializerError");
    throw new NotImplementedError("M1-04", "AceSerializerError");
  }
}

/**
 * `codec/legacy/` — the pre-3.2.28 pipeline (`docs/GSE_FORMAT.md` §1.6):
 * AceSerializer + LibCompress + GSE's 6-bit Base64, no prefix. Decode only,
 * never emitted (ADR-0004):
 *
 *   6-bit text → LibCompress → UTF-8 text → AceSerializer-3.0 → Lua value
 *
 * `decode()` routes a string with no `!GSE…!` prefix here (M1-03T seam). Until
 * M1-04 lands that route throws `NotImplementedError("M1-04")`; afterwards, any
 * failure to decode a legacy string is a `LegacyDecodeError` (one class,
 * defined in `./errors`).
 *
 * GSE 2.x exported `{sequenceName, sequence}` through this same pipeline
 * (`GSE/API/Storage.lua:538` at `GSE_2.4.10`), with the versions under
 * `MacroVersions`. GSE 3.0 converted such records on import
 * (`GSE.ConvertGSE2`, `Storage.lua:67-81, 1257-1350` at `3.0.65`); current GSE
 * refuses them. This module reports that shape as `legacy-gse2` with a
 * conversion hint and leaves the value exactly as decoded — it does not
 * promote it to the GSE3 model.
 *
 * Bounds (`docs/GSE_FORMAT.md` §9, "Legacy decode rules"): raw input up to
 * 1,048,576 characters; decompressed output up to 4,194,304 bytes by default;
 * AceSerializer depth 100 and 262,144 items; input beginning with `!` is
 * refused here, never guessed at.
 */
import { NotImplementedError } from "../../errors";
import type { SchemaFinding } from "../../schema/findings";
import type { AceTable } from "./aceserializer";
import type { LegacyDecompressOptions } from "./libcompress";

export { deserializeAce, type AceTable, type AceValue } from "./aceserializer";
export { decodeLegacyBase64 } from "./base64";
export {
  AceSerializerError,
  LegacyDecodeError,
  LegacyInputSizeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
} from "./errors";
export {
  decompressLibCompress,
  type LegacyDecompressOptions,
  type LibCompressMethod,
} from "./libcompress";

/**
 * What a legacy string turned out to be. `legacy-gse2`: the sequence table
 * carries `MacroVersions`. `legacy-gse3`: a pre-3.2.28 GSE3 record.
 */
export type LegacyFormat = "legacy-gse2" | "legacy-gse3";

export type LegacyDecodeOptions = LegacyDecompressOptions;

/** A legacy GSE3 sequence as the plain-object GSE model (ordinary objects, arrays). */
export type LegacyGseModel = Record<string, unknown>;

export interface LegacyDecodeResult {
  format: LegacyFormat;
  /**
   * `legacy-gse2`: the single top-level value, verbatim, as the Ace layer's
   * `Map`, with every key it carried.
   *
   * `legacy-gse3`: the sequence converted to the plain-object GSE model without
   * bracket assignment, ADR-0011 applied: `__proto__` dropped and reported in
   * `findings`; `constructor` and `prototype` kept as own data.
   */
  value: AceTable | LegacyGseModel;
  /** Present for `legacy-gse2`: what the player has to do to bring it forward. */
  conversionHint?: string;
  /**
   * Decode-time findings, e.g. `W_PROTO_KEY_DROPPED` with its `path`
   * (`docs/GSE_FORMAT.md` §9 "Finding paths"). Never dropped silently.
   */
  findings: SchemaFinding[];
}

/**
 * Decode a legacy (no-prefix) export string.
 *
 * @throws LegacyInputSizeError for raw input over 1,048,576 characters.
 * @throws TypeError when `maxOutputBytes` is not a positive integer.
 * @throws ReservedNameError (`src/schema/findings.ts`) for a record named `__proto__`.
 * @throws LegacyDecodeError (or a subclass) for anything else it cannot decode.
 * @throws NotImplementedError until M1-04.
 */
export function decodeLegacy(_encoded: string, _options?: LegacyDecodeOptions): LegacyDecodeResult {
  throw new NotImplementedError("M1-04", "decodeLegacy()");
}

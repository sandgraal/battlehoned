/**
 * `codec/legacy/` — the pre-3.2.28 pipeline (`docs/GSE_FORMAT.md` §1.6):
 * AceSerializer + LibCompress + GSE's 6-bit Base64, no prefix. Decode only,
 * never emitted (ADR-0004):
 *
 *   6-bit text → LibCompress → UTF-8 text → AceSerializer-3.0 → Lua value
 *
 * `GSE.DecodeMessage` (`GSE/API/Serialisation.lua:212-231` at `f336a08d`)
 * ran exactly these stages. `decode()` routes a string with no `!GSE…!`
 * prefix here (M1-03T seam); any failure to decode a legacy string is a
 * `LegacyDecodeError` (one class, defined in `./errors`).
 *
 * What the pipeline carried was a `{sequenceName, sequence}` record
 * (`GSE.EncodeMessage({sequenceName, sequence})`, `Storage.lua:538` at
 * `GSE_2.4.10`; `GSE_Utils/Utils.lua:20,144` at `3.2.27`):
 *
 * - GSE 2.x: the sequence keeps its versions under `MacroVersions`. GSE 3.0
 *   converted such records on import (`GSE.ConvertGSE2`); current GSE refuses
 *   them. Reported as `legacy-gse2` with a conversion hint; the value is left
 *   exactly as decoded, never promoted to the GSE3 model.
 * - GSE 3.0 to 3.2.27: `{ MetaData, Macros }` (`GSE_Utils/Utils.lua:32` at
 *   `3.2.27`). Reported as `legacy-gse3` and converted to the plain-object GSE
 *   model, `Macros` renamed to `Versions` as GSE's own retired upgrade did
 *   (`./convert`).
 *
 * The same pipeline also carried `{type = "COLLECTION", payload}` and
 * `{objectType = "MACRO" | "VARIABLE"}` records (`Utils.lua:279-345` at
 * `3.2.27`). Those are refused with a typed error naming the shape; they are
 * not sequences and no fixture exists for them.
 *
 * Bounds (`docs/GSE_FORMAT.md` §9, "Legacy decode rules"): raw input up to
 * 1,048,576 characters; decompressed output up to 4,194,304 bytes by default;
 * AceSerializer depth 100 and 262,144 items; input beginning with `!` is
 * refused here, never guessed at.
 */
import { ReservedNameError, type SchemaFinding } from "../../schema/findings";
import { PROTO_KEY } from "../../schema/proto-key";
import { type AceTable, deserializeAce } from "./aceserializer";
import { assertLegacyInputSize, decodeLegacyBase64, normaliseLegacyText } from "./base64";
import { convertLegacySequence, type LegacyGseModel } from "./convert";
import { LegacyDecodeError } from "./errors";
import {
  decompressLibCompress,
  type LegacyDecompressOptions,
  resolveOutputCap,
} from "./libcompress";
import { decodeUtf8 } from "./utf8";

export {
  deserializeAce,
  MAX_ACE_DEPTH,
  MAX_ACE_ITEMS,
  type AceTable,
  type AceValue,
} from "./aceserializer";
export { decodeLegacyBase64, MAX_LEGACY_INPUT_CHARS } from "./base64";
export { type LegacyGseModel } from "./convert";
export {
  AceSerializerError,
  LegacyDecodeError,
  LegacyInputSizeError,
  LegacyOutputCapError,
  UnknownCompressionMethodError,
} from "./errors";
export {
  decompressLibCompress,
  MAX_LEGACY_OUTPUT_BYTES,
  type LegacyDecompressOptions,
  type LibCompressMethod,
} from "./libcompress";

/**
 * What a legacy string turned out to be. `legacy-gse2`: the sequence table
 * carries `MacroVersions`. `legacy-gse3`: a pre-3.2.28 GSE3 record.
 */
export type LegacyFormat = "legacy-gse2" | "legacy-gse3";

export type LegacyDecodeOptions = LegacyDecompressOptions;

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
  /**
   * The record's sequence name, `actiontable[1]` — the key GSE stored the
   * sequence under. For `legacy-gse3` it also fills `MetaData.Name` when that
   * is absent (`MetaData.Name` is authoritative when present).
   */
  name: string;
  /** Present for `legacy-gse2`: what the player has to do to bring it forward. */
  conversionHint?: string;
  /**
   * Decode-time findings, e.g. `W_PROTO_KEY_DROPPED` with its `path`
   * (`docs/GSE_FORMAT.md` §9 "Finding paths"). Never dropped silently.
   */
  findings: SchemaFinding[];
}

/** Under 200 characters (§9); the record name is deliberately not echoed. */
const GSE2_CONVERSION_HINT =
  "This is a GSE 2 sequence (MacroVersions). Current GSE cannot import it: rebuild it as a GSE 3 " +
  "sequence, one Version per MacroVersions entry, each numbered line as an Action block.";

/**
 * Decode a legacy (no-prefix) export string.
 *
 * @throws TypeError when `maxOutputBytes` is not a positive integer.
 * @throws LegacyInputSizeError for raw input over 1,048,576 characters.
 * @throws ReservedNameError (`src/schema/findings.ts`) for a record named `__proto__`.
 * @throws LegacyDecodeError (or a subclass) for anything else it cannot decode.
 */
export function decodeLegacy(encoded: string, options?: LegacyDecodeOptions): LegacyDecodeResult {
  const maxOutputBytes = resolveOutputCap(options);
  assertLegacyInputSize(encoded);
  const text = normaliseLegacyText(encoded);
  if (text.startsWith("!")) {
    throw new LegacyDecodeError(
      "Input begins with '!': that is a prefixed !GSE… export, not a legacy string",
    );
  }

  const packed = decodeLegacyBase64(text);
  const serialized = decodeUtf8(decompressLibCompress(packed, { maxOutputBytes }));
  const values = deserializeAce(serialized);

  const [record] = values;
  if (values.length !== 1 || !(record instanceof Map)) {
    throw new LegacyDecodeError(
      `Legacy payload must hold exactly one table, got ${values.length} value(s)`,
    );
  }
  return classify(record);
}

function classify(record: AceTable): LegacyDecodeResult {
  if (record.get("type") === "COLLECTION") {
    throw new LegacyDecodeError("Legacy COLLECTION export strings are not supported");
  }
  const objectType = record.get("objectType");
  if (objectType === "MACRO" || objectType === "VARIABLE") {
    throw new LegacyDecodeError(`Legacy ${objectType} export strings are not supported`);
  }

  const name = record.get(1);
  const sequence = record.get(2);
  if (record.size !== 2 || typeof name !== "string" || !(sequence instanceof Map)) {
    throw new LegacyDecodeError("Legacy payload is not a {sequenceName, sequence} record");
  }
  if (name === PROTO_KEY) {
    throw new ReservedNameError(
      "1",
      `E_RESERVED_NAME: a legacy record cannot be named "${PROTO_KEY}"`,
    );
  }

  if (sequence.has("MetaData")) {
    if (!(sequence.get("MetaData") instanceof Map)) {
      throw new LegacyDecodeError("Legacy GSE3 record: MetaData is not a table");
    }
    if (!sequence.has("Versions") && !sequence.has("Macros")) {
      // What GSE 3.2.27 itself refused: `GSE_Utils/Utils.lua:32`.
      throw new LegacyDecodeError("Legacy GSE3 record has neither a Macros nor a Versions table");
    }
    const { value, findings } = convertLegacySequence(sequence, name);
    return { format: "legacy-gse3", value, name, findings };
  }

  if (sequence.has("MacroVersions")) {
    return {
      format: "legacy-gse2",
      value: record,
      name,
      conversionHint: GSE2_CONVERSION_HINT,
      findings: [],
    };
  }

  throw new LegacyDecodeError(
    "Legacy record is neither a GSE 2 (MacroVersions) nor a GSE 3 (MetaData) sequence",
  );
}

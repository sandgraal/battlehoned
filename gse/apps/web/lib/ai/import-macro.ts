import {
  decode,
  type DecodedGseObject,
  type Finding,
  ProtectedContentError,
  type Sequence,
  SizeLimitError,
  UnknownPrefixError,
} from "@gse/core";

import { RouteError } from "./pipeline";

/**
 * The decode front door for "import and critique your own macro library"
 * (M5-06). The player pastes a GSE export string they already run — their own,
 * or a third-party macro they have the right to analyse privately
 * (ADR-0012/0013). It is untrusted input, so every layer of the decode is a
 * chance to refuse honestly rather than trust it:
 *
 * - **Protected content is never decoded-and-stored.** `@gse/core`'s `decode()`
 *   throws {@link ProtectedContentError} for a `!GSE3!+` (packed / DRM)
 *   envelope, at the top or nested; a `!GSE3!` string whose model carries a
 *   Lua-truthy `noExport` is refused here after decode, before it reaches the
 *   model or any accept path. Neither is critiqued, sent to the AI or saved.
 * - **A malformed or hostile string is rejected as data.** A bad Base64,
 *   DEFLATE, CBOR or model layer, a `__proto__` collection member, a legacy
 *   GSE2 record — every one is a typed `@gse/core` error the codec raises
 *   without ever building an object from the attacker's bytes; this maps each
 *   to a value-free {@link RouteError} the route returns as `400`/`413`.
 * - **Only a sequence is critiqued.** A Collection, Variable or Macro object
 *   decodes fine but is not what the critique + revise gate operates on; the
 *   player is told, honestly, to import a single sequence.
 *
 * Nothing here executes, fetches or writes; `decode()` builds a plain data
 * model and this module reads it.
 */

/** Lua truthiness (`codec/wire.ts` `isLuaTruthy`): anything but `nil`/`false`. */
function isLuaTruthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

/**
 * `MetaData.noExport` marks a sequence its author chose not to share. GSE's
 * own encoder refuses to re-export it (`docs/GSE_FORMAT.md` §9); we refuse to
 * critique or store it, mirroring that rule on the decoded model.
 */
export function isNoExportSequence(sequence: Sequence): boolean {
  const meta = sequence.MetaData as Record<string, unknown>;
  return isLuaTruthy(meta["noExport"]);
}

/** A decoded, critique-ready sequence and the decode-time findings that travel with it. */
export interface ImportedMacro {
  readonly sequence: Sequence;
  /** Decode + schema findings (ADR-0011), re-reported by the validator as import findings. */
  readonly findings: readonly Finding[];
}

/**
 * Decode a pasted GSE export into a critique-ready sequence, or throw a
 * {@link RouteError} the route returns unchanged. Protected content
 * (`!GSE3!+` or a Lua-truthy `noExport`) is a `422 protected_content`; a
 * string too large is `413 import_too_large`; anything else that does not
 * decode as a single `!GSE3!` sequence is a `400` with a machine tag and a
 * value-free message. The offending bytes are never echoed.
 */
export function decodeImportedMacro(encoded: string): ImportedMacro {
  let decoded: DecodedGseObject;
  try {
    decoded = decode(encoded);
  } catch (error) {
    if (error instanceof ProtectedContentError) {
      throw new RouteError(
        422,
        "protected_content",
        "This is protected (packed / noExport) GSE content: it is never decoded, stored or critiqued. Import a macro you have the right to analyse.",
      );
    }
    if (error instanceof SizeLimitError) {
      throw new RouteError(
        413,
        "import_too_large",
        "The import string is larger than this tool decodes.",
      );
    }
    if (error instanceof UnknownPrefixError) {
      throw new RouteError(
        400,
        "unknown_prefix",
        "This is not a !GSE3! export string. Paste the string GSE's export gives you.",
      );
    }
    // MalformedExportError, the CBOR depth/item caps, a reserved collection
    // member name, a legacy GSE2 record: reject as data, no value echoed.
    throw new RouteError(
      400,
      "malformed_import",
      "This could not be decoded as a GSE macro. Paste the whole !GSE3! export string.",
    );
  }

  if (decoded.kind !== "sequence") {
    throw new RouteError(
      422,
      "not_a_sequence",
      `This is a GSE ${decoded.kind}, not a single sequence. Import one sequence macro to critique it.`,
    );
  }

  const sequence = decoded.value as Sequence;
  if (isNoExportSequence(sequence)) {
    throw new RouteError(
      422,
      "protected_content",
      "This sequence is marked noExport (protected content): it is never critiqued or stored. Import a macro you have the right to analyse.",
    );
  }

  return { sequence, findings: decoded.findings };
}

/**
 * `codec/gse3.ts` — the `!GSE3!` envelope (`docs/GSE_FORMAT.md` §1).
 *
 * SEAM STUBS written by the M1-03T grader session so the graders in
 * `tests/codec-gse3.test.ts` can import these names. The implementer of M1-03
 * owns every body here: replace each constructor, keep the class names and the
 * declared fields (the graders read them).
 *
 * `decode()` / `encode()` themselves live in `src/index.ts` and still throw
 * `NotImplementedError("M1-03")`.
 */
import { NotImplementedError } from "../errors";

/** An input starting with an unrecognised `!GSE…!` prefix. A stop-and-ask, never a guess. */
export class UnknownPrefixError extends Error {
  /** The prefix exactly as it appeared in the input, e.g. `"!GSE9!"`. */
  declare readonly prefix: string;

  constructor(_prefix: string) {
    super("UnknownPrefixError");
    throw new NotImplementedError("M1-03", "UnknownPrefixError");
  }
}

/**
 * `!GSE3!+` (packed / protected, §1.5) on decode, or `MetaData.noExport` /
 * a `!GSE3!+` collection member on encode. Never decoded, never re-emitted.
 */
export class ProtectedContentError extends Error {
  constructor(_message?: string) {
    super("ProtectedContentError");
    throw new NotImplementedError("M1-03", "ProtectedContentError");
  }
}

/** An input string, or its inflated CBOR, larger than the codec accepts. */
export class SizeLimitError extends Error {
  /** `"encoded"`: the input string length. `"inflated"`: bytes out of DEFLATE. */
  declare readonly limit: "encoded" | "inflated";
  /** The cap that was exceeded. */
  declare readonly max: number;

  constructor(_limit: "encoded" | "inflated", _max: number) {
    super("SizeLimitError");
    throw new NotImplementedError("M1-03", "SizeLimitError");
  }
}

/** A `!GSE3!` string whose Base64, DEFLATE or CBOR layer is not well formed. */
export class MalformedExportError extends Error {
  constructor(_message?: string) {
    super("MalformedExportError");
    throw new NotImplementedError("M1-03", "MalformedExportError");
  }
}

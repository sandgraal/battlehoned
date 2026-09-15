/**
 * Typed errors of the `!GSE3!` codec (`docs/GSE_FORMAT.md` §1, §9).
 *
 * Defined here rather than in `gse3.ts` so the Base64 and DEFLATE layers can
 * raise them without importing the envelope module they are part of; `gse3.ts`
 * and `src/index.ts` re-export them. Every message stays under 200 characters
 * and never echoes the input at length: a hostile paste is described, not
 * quoted.
 */

/** An input starting with an unrecognised `!GSE…!` prefix. A stop-and-ask, never a guess. */
export class UnknownPrefixError extends Error {
  /** The prefix exactly as it appeared in the input, e.g. `"!GSE9!"`; at most 8 characters. */
  readonly prefix: string;

  constructor(prefix: string) {
    super(`Unknown GSE export prefix ${prefix}: only !GSE3! exports are supported`);
    this.name = "UnknownPrefixError";
    this.prefix = prefix;
  }
}

/**
 * `!GSE3!+` (packed / protected, §1.5) on decode, or `MetaData.noExport` /
 * a `!GSE3!+` collection member on encode. Never decoded, never re-emitted.
 */
export class ProtectedContentError extends Error {
  constructor(message?: string) {
    super(
      message ??
        "Protected GSE content (!GSE3!+ or noExport) is never decoded, stored or re-exported",
    );
    this.name = "ProtectedContentError";
  }
}

/** An input string, or its inflated CBOR, larger than the codec accepts. */
export class SizeLimitError extends Error {
  /** `"encoded"`: the input string length. `"inflated"`: bytes out of DEFLATE. */
  readonly limit: "encoded" | "inflated";
  /** The cap that was exceeded. */
  readonly max: number;

  constructor(limit: "encoded" | "inflated", max: number, message?: string) {
    super(
      message ??
        (limit === "encoded"
          ? `Export string exceeds ${max} characters`
          : `Export inflates to more than ${max} bytes`),
    );
    this.name = "SizeLimitError";
    this.limit = limit;
    this.max = max;
  }
}

/** A `!GSE3!` string whose Base64, DEFLATE or CBOR layer is not well formed. */
export class MalformedExportError extends Error {
  constructor(message?: string, options?: ErrorOptions) {
    super(message ?? "Malformed GSE export string", options);
    this.name = "MalformedExportError";
  }
}

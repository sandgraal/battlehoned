/**
 * `codec/legacy/` — the pre-3.2.28 pipeline (`docs/GSE_FORMAT.md` §1.6):
 * AceSerializer + LibCompress + GSE's 6-bit Base64, no prefix. Decode only.
 *
 * SEAM written by the M1-03T grader session. `decode()` routes a string with
 * no `!GSE…!` prefix here. Until M1-04 lands that route throws
 * `NotImplementedError("M1-04")`; afterwards, any failure to decode a legacy
 * string is a `LegacyDecodeError`. M1-04 owns the decoder and its graders
 * (M1-04T) own real legacy inputs.
 */

/** A no-prefix string that the legacy pipeline could not decode. */
export class LegacyDecodeError extends Error {
  override name = "LegacyDecodeError";

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

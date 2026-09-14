import { NotImplementedError } from "../errors";

/**
 * An `Embed` block names a sequence the caller's lookup cannot resolve.
 *
 * GSE itself compiles nothing for an unresolvable Embed and says nothing
 * (`Storage.lua` `GSE.processAction`, Embed branch). The simulator refuses
 * instead, so a player is never shown a step list that is silently missing a
 * whole sequence.
 *
 * Seam stubbed by the M1-05T graders (`tests/compiler.test.ts`), which check
 * the class, `sequence` and `blockPath`. M1-05 fills it in.
 */
export class EmbedNotFoundError extends Error {
  /** The unresolved block's `Sequence` value, verbatim. */
  declare readonly sequence: string;
  /** Dotted path of the Embed block, e.g. `"2"` or `"3.1"`. */
  declare readonly blockPath: string;

  constructor(_sequence: string, _blockPath: string) {
    super();
    throw new NotImplementedError("M1-05", "EmbedNotFoundError");
  }
}

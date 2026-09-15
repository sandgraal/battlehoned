/**
 * Typed errors of the compiler simulator (M1-05).
 *
 * Each one is a hard stop: the caller must not show a step list, because the
 * list would be missing a whole sequence or would never finish building.
 */

/**
 * An `Embed` block names a sequence the caller's lookup cannot resolve.
 *
 * GSE itself compiles nothing for an unresolvable Embed and says nothing
 * (`Storage.lua` `GSE.processAction`, Embed branch). The simulator refuses
 * instead, so a player is never shown a step list that is silently missing a
 * whole sequence.
 */
export class EmbedNotFoundError extends Error {
  /** The unresolved block's `Sequence` value, verbatim. */
  readonly sequence: string;
  /** Dotted path of the Embed block, e.g. `"2"` or `"3.1"`. */
  readonly blockPath: string;

  constructor(sequence: string, blockPath: string) {
    super(
      `Embed block ${blockPath} names the sequence ${JSON.stringify(sequence)}, which the lookup could not resolve`,
    );
    this.name = "EmbedNotFoundError";
    this.sequence = sequence;
    this.blockPath = blockPath;
  }
}

/**
 * An `Embed` block names a sequence that is already being compiled: the
 * sequence embeds itself, directly or through another sequence. GSE would
 * recurse until Lua runs out of stack; the simulator stops at the first
 * repeat.
 */
export class EmbedCycleError extends Error {
  /** The `Sequence` value that closed the cycle, verbatim. */
  readonly sequence: string;
  /** Dotted path of the Embed block that closed the cycle. */
  readonly blockPath: string;
  /** The embed chain from the outermost sequence to the repeated one. */
  readonly chain: readonly string[];

  constructor(sequence: string, blockPath: string, chain: readonly string[]) {
    super(
      `Embed block ${blockPath} names ${JSON.stringify(sequence)}, which is already being compiled (${[...chain, sequence].join(" -> ")})`,
    );
    this.name = "EmbedCycleError";
    this.sequence = sequence;
    this.blockPath = blockPath;
    this.chain = chain;
  }
}

/**
 * Compilation would take more than `limit` units of work (compiled steps plus
 * walk iterations). GSE allows 255 steps, so a version this size cannot be
 * used anyway; refusing keeps a hostile or runaway model (`Repeat = "1e9"`,
 * `Clicks = 1e12`, thousands of Priority children) from exhausting memory or
 * hanging the caller. The model is untrusted input — it may come from an
 * import or from AI output.
 */
export class CompileBudgetError extends Error {
  readonly limit: number;
  /** Dotted path of the block being expanded when the budget ran out. */
  readonly blockPath: string;

  constructor(limit: number, blockPath: string) {
    super(
      `compiling block ${blockPath} exceeded the simulator's budget of ${limit} steps; GSE allows 255`,
    );
    this.name = "CompileBudgetError";
    this.limit = limit;
    this.blockPath = blockPath;
  }
}

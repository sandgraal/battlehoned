/**
 * `compiler/` — the compiler simulator (M1-05).
 *
 * Mirrors GSE's `Storage.lua` `GSE.processAction` and `GSE.CompileTemplate`:
 * the implicit outer `Loop{Repeat=1}`, the four step functions, Repeat
 * injection into children, Pause expansion, Embed resolution through a
 * caller-supplied lookup, and If blocks reported with both branches. GSE
 * compiles out of combat and the resulting list is fixed until the next
 * compile; GSE cannot read combat state and nothing here models it.
 *
 * Everything below is a seam stubbed by the M1-05T graders
 * (`tests/compiler.test.ts`). M1-05 fills it in.
 */
import { NotImplementedError } from "../errors";
import type { CompiledStep, CompileOptions, Finding } from "../index";
import type { Version } from "../schema";

export { EmbedNotFoundError } from "./errors";

/** How one Pause block expands, per occurrence. */
export interface PauseExpansion {
  /** Dotted path of the Pause block. */
  blockPath: string;
  /**
   * Click steps the simulator emits per occurrence. The raw count is `Clicks`,
   * `ceil(MS / clickRateMs)` for a numeric `MS`, or `GCD · 1000 / clickRateMs`
   * for `MS = "GCD"` / `"~~GCD~~"`. As GSE does (`clicks > 1`, then
   * `for loop = 1, clicks`), the unfloored raw count is tested first: 1 or less
   * emits 0 and raises `W_PAUSE_NOOP`, and anything above 1 emits
   * `floor(count)`, so 1.5 emits 1.
   */
  clicks: number;
  /**
   * Click steps GSE itself emits for this block today. Differs from `clicks`
   * for a numeric `MS`, which upstream treats as 1000 ms (`Storage.lua` Pause
   * branch); the UI shows both, and `W_PAUSE_MS` offers the conversion to
   * `Clicks`. Also 0 when upstream's count is 1 or less.
   */
  upstreamClicks: number;
}

/** An If block, reported with both branches because the simulator cannot run its `Variable`. */
export interface IfBlockReport {
  /** Dotted path of the If block. */
  blockPath: string;
  /** The block's `Variable`, verbatim. */
  variable: string | undefined;
  /** Steps branch `[1]` compiles to (child paths `<blockPath>.1.<n>`). */
  whenTrue: CompiledStep[];
  /** Steps branch `[2]` compiles to (child paths `<blockPath>.2.<n>`); empty when there is no `[2]`. */
  whenFalse: CompiledStep[];
}

export interface CompileResult {
  /** The compiled steps in click order — exactly what `compile()` returns. */
  steps: CompiledStep[];
  /** `steps.length`. `E_STEPS_255` is reported above 255. */
  stepCount: number;
  /** Compiled macro text length of each Action and Repeat block, keyed by dotted block path. */
  blockLengths: Record<string, number>;
  /**
   * What the compiler can see: `E_STEPS_255`, `W_PAUSE_MS`, `W_PAUSE_NOOP`,
   * `W_RANDOM_REPEAT`, `W_VERSION_STEPFUNCTION_IGNORED`,
   * `W_UNKNOWN_BLOCK_TYPE`, `W_UNKNOWN_STEP_FUNCTION`
   * (`docs/MACRO_CONVENTIONS.md` §4). Version-level findings carry
   * `blockPath: String(options.versionKey)` when a key is given, and no
   * `blockPath` otherwise.
   */
  findings: Finding[];
  /** Every Pause block in the version. */
  pauses: PauseExpansion[];
  /** Every If block in the version. */
  ifBlocks: IfBlockReport[];
}

/**
 * Compile one Version and report what the compiler saw.
 * `compile(version, options)` returns `compileVersion(version, options).steps`.
 *
 * Mirrors current GSE, quirks included, so the step count shown equals the
 * game's: a version-level `StepFunction` is ignored, `Random` with `Repeat > 1`
 * emits one shuffle, a one-click Pause keeps its slot in a walk but emits
 * nothing, and a `Disabled` block gets neither a step nor a slot. The one
 * exception is a
 * numeric Pause `MS` (see `PauseExpansion`).
 *
 * @throws EmbedNotFoundError when an Embed block's `Sequence` does not resolve.
 * @throws NotImplementedError until M1-05.
 */
export function compileVersion(_version: Version, _options?: CompileOptions): CompileResult {
  throw new NotImplementedError("M1-05", "compileVersion()");
}

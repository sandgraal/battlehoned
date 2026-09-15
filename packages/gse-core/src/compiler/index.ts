/**
 * `compiler/` — the compiler simulator (M1-05).
 *
 * Mirrors GSE's `Storage.lua` `GSE.processAction`, `processRepeats` and
 * `GSE.CompileTemplate` at 942d137 (`GSE/API/Storage.lua:2451-2712`): the
 * implicit outer `Loop{Repeat=1}`, the four step functions, Repeat injection
 * into children, Pause expansion, Embed resolution through a caller-supplied
 * lookup, and If blocks reported with both branches. GSE compiles out of
 * combat and the resulting list is fixed until the next compile; GSE cannot
 * read combat state and nothing here models it.
 *
 * Where the simulator knowingly departs from upstream:
 *
 * - A numeric Pause `MS` expands to `ceil(MS / clickRateMs)` (the documented
 *   intent, `docs/GSE_FORMAT.md` §2.4); upstream's 1000 ms reading is reported
 *   alongside in `CompileResult.pauses` with `W_PAUSE_MS`.
 * - An unresolvable Embed raises `EmbedNotFoundError`; upstream compiles
 *   nothing and says nothing.
 * - A runaway model raises `CompileBudgetError` instead of exhausting memory.
 * - The model is never mutated. Upstream rewrites `type`, `macro` and
 *   `Interval` in place.
 *
 * Block paths are the dotted, 1-based paths upstream attaches: top-level
 * Actions are `"1"`, `"2"`, …; a Loop child appends `.n`; an If branch
 * appends `.1` or `.2`, then `.n`; the steps of an embedded sequence are
 * prefixed with the Embed block's path (upstream restarts them at `"1"`).
 */
import type { CompiledStep, CompileOptions, Finding } from "../index";
import type { Version } from "../schema";
import { isKnownStepFunction, type KnownStepFunction } from "../schema/statics";
import { CompileBudgetError, EmbedCycleError, EmbedNotFoundError } from "./errors";
import { compileMacroText, isMacroTextBody, splitLines } from "./macro-text";

export { CompileBudgetError, EmbedCycleError, EmbedNotFoundError } from "./errors";

/** `GSEOptions.msClickRate` when unset (`CharacterFunctions.lua` `GSE.GetClickRate`). */
export const DEFAULT_CLICK_RATE_MS = 250;

/** Compiled steps GSE accepts before Lua fails with "function or expression too complex". */
export const GSE_STEP_LIMIT = 255;

/**
 * Units of work (steps materialised plus walk iterations) after which
 * compilation stops with `CompileBudgetError`. Far above anything GSE can use
 * (255 steps), far below anything that hurts the caller.
 */
export const COMPILE_BUDGET = 100_000;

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
  /**
   * Compiled macro text length of each Action and Repeat block, keyed by
   * dotted block path. A block that compiles to no macro text (a `spell`,
   * `item`, `pet` or `toy` block, or a `macro` block naming an in-game macro)
   * measures 0: WoW's 255-character limit applies to macro text only. Spell
   * ids are measured as written, not translated to names. Blocks of an
   * embedded sequence are not listed; that sequence is measured on its own.
   */
  blockLengths: Record<string, number>;
  /**
   * What the compiler can see: `E_STEPS_255`, `W_PAUSE_MS`, `W_PAUSE_NOOP`,
   * `W_RANDOM_REPEAT`, `W_VERSION_STEPFUNCTION_IGNORED`,
   * `W_UNKNOWN_BLOCK_TYPE`, `W_UNKNOWN_STEP_FUNCTION`
   * (`docs/MACRO_CONVENTIONS.md` §4). Version-level findings carry
   * `blockPath: String(options.versionKey)` when a key is given, and no
   * `blockPath` otherwise. Findings inside an embedded sequence belong to that
   * sequence and are not repeated here.
   */
  findings: Finding[];
  /** Every Pause block in the version, in document order. */
  pauses: PauseExpansion[];
  /** Every If block in the version, in document order (a parent before the Ifs inside its branches). */
  ifBlocks: IfBlockReport[];
}

// ---------------------------------------------------------------------------
// The node tree `processAction` builds before flattening
// ---------------------------------------------------------------------------

/**
 * One compiled step. Upstream's `buildAction` result (`type` set) or a Pause
 * click (`{type="click"}`, no lines, its one source the Pause block).
 */
interface Leaf {
  readonly kind: "leaf";
  readonly lines: readonly string[];
  readonly sources: readonly string[];
}

/** Upstream's `{Action, Interval}` entry, consumed by `processRepeats`. */
interface RepeatEntry {
  readonly kind: "repeat";
  readonly action: Leaf;
  /** `tonumber(Interval)`, before the `+ 1` `processRepeats` adds. */
  readonly interval: number;
}

/** A Loop's, If branch's, Pause's or Embed's result: one element of its parent's list. */
interface NodeList {
  readonly kind: "list";
  readonly items: readonly Node[];
  /** Leaves and Repeat entries below this node — the budget weight. */
  readonly size: number;
}

type Node = Leaf | RepeatEntry | NodeList;

function sizeOf(node: Node): number {
  return node.kind === "list" ? node.size : 1;
}

function list(items: readonly Node[]): NodeList {
  let size = 0;
  for (const item of items) size += sizeOf(item);
  return { kind: "list", items, size };
}

/** Everything the compiler reports besides the steps. */
interface Sink {
  findings: Finding[];
  pauses: PauseExpansion[];
  ifBlocks: IfBlockReport[];
  blockLengths: Record<string, number>;
}

interface Context {
  clickRateMs: number;
  hastePercent: number;
  random: () => number;
  resolveEmbed: CompileOptions["resolveEmbed"];
  ifBranches: Readonly<Record<string, boolean>>;
  sink: Sink;
  /** Sequence names being compiled through Embed blocks, outermost first. */
  embedStack: readonly string[];
  /** Shared across embedded sequences. */
  budget: { used: number };
}

function emptySink(): Sink {
  return { findings: [], pauses: [], ifBlocks: [], blockLengths: {} };
}

function charge(ctx: Context, amount: number, path: string): void {
  ctx.budget.used += amount;
  if (!(ctx.budget.used <= COMPILE_BUDGET)) throw new CompileBudgetError(COMPILE_BUDGET, path);
}

// ---------------------------------------------------------------------------
// Lua semantics the mirror depends on
// ---------------------------------------------------------------------------

type Rec = Record<string, unknown>;

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null;
}

/** `GSE.isEmpty`: nil, `""`, or a table with nothing in it. */
function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (isRecord(value)) return Object.keys(value).length === 0;
  return false;
}

/** Lua truthiness: only `nil` and `false` are false. `Disabled = 0` disables. */
function isLuaTruthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

/** `tonumber`: a number, or a numeric string; anything else is `nil` (NaN here). */
function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return Number.NaN;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return Number.NaN;
}

function warn(
  ctx: Context,
  ruleId: string,
  blockPath: string,
  message: string,
  fix?: string,
): void {
  ctx.sink.findings.push(
    fix === undefined
      ? { ruleId, severity: "warning", blockPath, message }
      : { ruleId, severity: "warning", blockPath, message, fix },
  );
}

// ---------------------------------------------------------------------------
// processAction
// ---------------------------------------------------------------------------

/** `GSE.processAction(action, …, path)`: `undefined` is upstream's `nil` — no step, no slot. */
function processBlock(block: unknown, path: string, ctx: Context): Node | undefined {
  if (!isRecord(block)) {
    warn(
      ctx,
      "W_UNKNOWN_BLOCK_TYPE",
      path,
      `Block ${path} is not a block object; GSE compiles nothing for it.`,
    );
    return undefined;
  }
  if (isLuaTruthy(block["Disabled"])) return undefined;
  switch (block["Type"]) {
    case "Loop":
      return processLoop(block, path, ctx);
    case "Pause":
      return processPause(block, path, ctx);
    case "If":
      return processIf(block, path, ctx);
    case "Action":
      return buildAction(block, path, ctx);
    case "Repeat":
      return processRepeat(block, path, ctx);
    case "Embed":
      return processEmbed(block, path, ctx);
    default: {
      const type = block["Type"];
      warn(
        ctx,
        "W_UNKNOWN_BLOCK_TYPE",
        path,
        `Block ${path} has ${type === undefined ? "no Type" : `the unknown Type ${JSON.stringify(type)}`}; GSE compiles nothing for it and it takes no slot in its Loop. It is kept verbatim.`,
      );
      return undefined;
    }
  }
}

/** The compiled children of a Loop or an If branch, `nil` results left out (`Storage.lua:2489-2492`). */
function compileChildren(
  children: Iterable<[index: number, block: unknown]>,
  prefix: string | undefined,
  ctx: Context,
): Node[] {
  const items: Node[] = [];
  for (const [index, child] of children) {
    const childPath = prefix === undefined ? String(index) : `${prefix}.${index}`;
    const built = processBlock(child, childPath, ctx);
    if (built !== undefined) items.push(built);
  }
  return items;
}

/** `ipairs(action)` over a Loop's integer keys: `1, 2, …` up to the first gap. */
function* loopChildren(block: Rec): Generator<[number, unknown]> {
  for (let index = 1; ; index += 1) {
    const key = String(index);
    if (!Object.hasOwn(block, key)) return;
    const child = block[key];
    if (child === undefined || child === null) return;
    yield [index, child];
  }
}

function* arrayChildren(blocks: readonly unknown[]): Generator<[number, unknown]> {
  for (let index = 0; index < blocks.length; index += 1) {
    const child = blocks[index];
    if (child === undefined || child === null) return;
    yield [index + 1, child];
  }
}

/** `loop = tonumber(action.Repeat)`; nil or `< 1` becomes 1 (`Storage.lua:2495-2498`). */
function repeatCount(value: unknown): number {
  const count = toNumber(value);
  return Number.isNaN(count) || count < 1 ? 1 : count;
}

function stepFunctionOf(block: Rec, path: string, ctx: Context): KnownStepFunction {
  const value = block["StepFunction"];
  if (isKnownStepFunction(value)) return value;
  if (!isEmpty(value)) {
    warn(
      ctx,
      "W_UNKNOWN_STEP_FUNCTION",
      path,
      `Loop ${path} has the unknown StepFunction ${JSON.stringify(value)}; GSE runs it as Sequential. It is kept verbatim.`,
      "Use Sequential, Priority, ReversePriority or Random.",
    );
  }
  return "Sequential";
}

/**
 * The Loop branch (`Storage.lua:2486-2547`): compile the children, walk them
 * `Repeat` times with the step function, flatten, then inject this Loop's
 * Repeat blocks. `path` is `undefined` for the implicit outer Loop.
 */
function processLoop(block: Rec, path: string | undefined, ctx: Context): NodeList {
  const items = compileChildren(loopChildren(block), path, ctx);
  return runLoop(
    items,
    repeatCount(block["Repeat"]),
    stepFunctionOf(block, path ?? "", ctx),
    path ?? "",
    ctx,
  );
}

function runLoop(
  items: readonly Node[],
  repeat: number,
  stepFunction: KnownStepFunction,
  path: string,
  ctx: Context,
): NodeList {
  const walked: Node[] = [];
  const push = (node: Node | undefined): void => {
    if (node === undefined) return;
    charge(ctx, sizeOf(node) + 1, path);
    walked.push(node);
  };
  const n = items.length;
  // Random draws from one list built before the Repeat loop and empties it in
  // the first repetition (`Storage.lua:2534-2539`), so later repetitions emit nothing.
  const pool = [...items];
  if (stepFunction === "Random" && repeat > 1) {
    warn(
      ctx,
      "W_RANDOM_REPEAT",
      path,
      `Loop ${path} is Random with Repeat ${repeat}: GSE empties its child list during the first repetition, so the other ${repeat - 1} emit nothing.`,
      "Set Repeat to 1, or nest this Random Loop inside a Sequential Loop that repeats.",
    );
  }
  for (let repetition = 1; repetition <= repeat && n > 0; repetition += 1) {
    // Every repetition costs one unit even when it emits nothing, so a huge
    // Repeat cannot spin unbudgeted; a Random walk whose pool is already empty
    // can emit nothing more and stops here (review probe on PR #57).
    charge(ctx, 1, path);
    if (stepFunction === "Random" && pool.length === 0) break;
    switch (stepFunction) {
      case "Priority": {
        let limit = 1;
        let step = 1;
        const loopLimit = (n * (n + 1)) / 2;
        for (let i = 0; i < loopLimit; i += 1) {
          push(items[step - 1]);
          if (step === limit) {
            limit = (limit % n) + 1;
            step = 1;
          } else {
            step += 1;
          }
        }
        break;
      }
      case "ReversePriority": {
        let limit = 1;
        let step = 1;
        const loopLimit = (n * (n + 1)) / 2;
        for (let i = 0; i < loopLimit; i += 1) {
          push(items[step - 1]);
          if (step === 1) {
            limit = (limit % n) + 1;
            step = limit;
          } else {
            step -= 1;
          }
        }
        break;
      }
      case "Random": {
        const draws = pool.length;
        for (let i = 0; i < draws; i += 1) {
          let index = Math.floor(ctx.random() * pool.length);
          if (!(index >= 0)) index = 0;
          if (index >= pool.length) index = pool.length - 1;
          push(pool[index]);
          pool.splice(index, 1);
        }
        break;
      }
      case "Sequential": {
        for (const item of items) push(item);
        break;
      }
    }
  }
  return list(processRepeats(flatten(walked), ctx, path));
}

/** `GSE.FlattenTable` (`StringFunctions.lua:655`): leaves and Repeat entries, in order. */
function flatten(nodes: readonly Node[]): (Leaf | RepeatEntry)[] {
  const out: (Leaf | RepeatEntry)[] = [];
  const visit = (node: Node): void => {
    if (node.kind === "list") {
      for (const item of node.items) visit(item);
    } else {
      out.push(node);
    }
  };
  for (const node of nodes) visit(node);
  return out;
}

/**
 * `processRepeats` (`Storage.lua:2451-2480`). Each Repeat entry is removed,
 * then re-inserted at its own index and every `Interval + 1` positions after
 * it, `insertcount` times:
 *
 *     iv = Interval + 1  (1 counts as 2 for the count)
 *     count = ceil((#list - Start) / iv);  count = ceil((#list + count - Start) / iv)
 *     insert at Start, then at Start + i·iv for i = 1..count
 *
 * A position past the end of the list is dropped: Lua 5.1's `table.insert`
 * would leave a hole there that `ipairs` never reaches.
 */
function processRepeats(flat: readonly (Leaf | RepeatEntry)[], ctx: Context, path: string): Leaf[] {
  const inserts: { action: Leaf; interval: number; start: number }[] = [];
  const kept: Leaf[] = [];
  flat.forEach((node, index) => {
    if (node.kind === "repeat") {
      inserts.push({ action: node.action, interval: node.interval + 1, start: index + 1 });
    } else {
      kept.push(node);
    }
  });
  for (const { action, interval, start } of inserts) {
    const startInterval = interval === 1 ? 2 : interval;
    let count = Math.ceil((kept.length - start) / startInterval);
    count = Math.ceil((kept.length + count - start) / startInterval);
    charge(ctx, 1 + Math.max(0, count), path);
    kept.splice(Math.min(start, kept.length + 1) - 1, 0, action);
    for (let i = 1; i <= count; i += 1) {
      const position = Math.floor(start + i * interval);
      if (position > kept.length + 1) break;
      kept.splice(position - 1, 0, action);
    }
  }
  return kept;
}

// ---------------------------------------------------------------------------
// Pause
// ---------------------------------------------------------------------------

/** `GSE.GetGCD() * 1000 / GSE.GetClickRate()` with GCD = 1.5 / (1 + haste / 100), in one exact division. */
function gcdClicks(ctx: Context): number {
  return 150_000 / ((100 + ctx.hastePercent) * ctx.clickRateMs);
}

/** `clicks > 1`, then `for loop = 1, clicks` (`Storage.lua:2559-2560`): 0, or `floor(count)`. */
function emitted(count: number): number {
  return count > 1 ? Math.floor(count) : 0;
}

/** The Pause branch (`Storage.lua:2548-2567`); the result is a list, so it keeps its slot even when empty. */
function processPause(block: Rec, path: string, ctx: Context): NodeList {
  const rate = ctx.clickRateMs;
  const clicksField = block["Clicks"];
  const base =
    typeof clicksField === "number"
      ? clicksField
      : isEmpty(clicksField)
        ? 0
        : toNumber(clicksField) || 0;
  let count = base;
  let upstreamCount = base;
  let fix: string | undefined;
  const ms = block["MS"];
  if (!isEmpty(ms)) {
    if (ms === "GCD" || ms === "~~GCD~~") {
      count = gcdClicks(ctx);
      upstreamCount = count;
    } else {
      // Upstream: `clicks = action.MS and action.MS and 1000`, i.e. 1000 for every MS.
      const requested = toNumber(ms);
      const effectiveMs = Number.isNaN(requested) ? 1000 : requested;
      count = Math.ceil(effectiveMs / rate);
      upstreamCount = Math.ceil(1000 / rate);
      fix = `Replace MS ${JSON.stringify(ms)} with Clicks ${Math.max(0, count)}: ceil(${effectiveMs} / ${rate} ms) = ${count} clicks at this click rate.`;
    }
  }
  const clicks = emitted(count);
  const upstreamClicks = emitted(upstreamCount);
  if (fix !== undefined) {
    warn(
      ctx,
      "W_PAUSE_MS",
      path,
      `Pause ${path} is expressed in MS. GSE currently reads any numeric MS as 1000 ms (Storage.lua Pause branch), so the game emits ${upstreamClicks} click steps where ${clicks} are intended at ${rate} ms per click.`,
      fix,
    );
  }
  if (clicks === 0) {
    warn(
      ctx,
      "W_PAUSE_NOOP",
      path,
      `Pause ${path} expands to ${count > 0 ? count : 0} click${count === 1 ? "" : "s"}; GSE inserts click steps only above 1, so this Pause emits nothing.`,
      "Set Clicks to 2 or more, or remove the Pause.",
    );
  }
  ctx.sink.pauses.push({ blockPath: path, clicks, upstreamClicks });
  charge(ctx, clicks, path);
  const click: Leaf = { kind: "leaf", lines: [], sources: [path] };
  return list(Array.from({ length: clicks }, () => click));
}

// ---------------------------------------------------------------------------
// If, Embed, Action, Repeat
// ---------------------------------------------------------------------------

/**
 * The If branch (`Storage.lua:2569-2622`). Upstream runs `Variable` at compile
 * time; the simulator follows `ifBranches[path]` (`true` takes `[1]`, anything
 * else takes `[2]` when it exists, as a variable that fails to evaluate does)
 * and reports both branches. A branch result is a list, so a taken branch keeps
 * its slot even when empty; an If with no `[2]` that is not taken has no slot.
 */
function processIf(block: Rec, path: string, ctx: Context): NodeList | undefined {
  const variable = block["Variable"];
  const report: IfBlockReport = {
    blockPath: path,
    variable: typeof variable === "string" ? variable : undefined,
    whenTrue: [],
    whenFalse: [],
  };
  ctx.sink.ifBlocks.push(report);
  const trueBranch = block["1"];
  const falseBranch = block["2"];
  const trueItems = compileChildren(
    arrayChildren(Array.isArray(trueBranch) ? trueBranch : []),
    `${path}.1`,
    ctx,
  );
  report.whenTrue = toSteps(processRepeats(flatten(trueItems), ctx, path));
  const falseItems = Array.isArray(falseBranch)
    ? compileChildren(arrayChildren(falseBranch), `${path}.2`, ctx)
    : undefined;
  if (falseItems !== undefined)
    report.whenFalse = toSteps(processRepeats(flatten(falseItems), ctx, path));
  // "If Blocks Require a variable." — upstream compiles nothing for it.
  if (isEmpty(variable)) return undefined;
  if (Object.hasOwn(ctx.ifBranches, path) && ctx.ifBranches[path] === true) return list(trueItems);
  if (falseItems !== undefined) return list(falseItems);
  return undefined;
}

/**
 * The Embed branch (`Storage.lua:2642-2651`): the named sequence's version,
 * compiled through its own `CompileTemplate`, as one child. Its findings,
 * pauses, If reports and block lengths belong to that sequence and stay out
 * of this result; its steps count, and their paths are prefixed with the Embed
 * block's path.
 */
function processEmbed(block: Rec, path: string, ctx: Context): NodeList | undefined {
  const name = block["Sequence"];
  if (isEmpty(name)) return undefined;
  const sequence = String(name);
  if (ctx.embedStack.includes(sequence)) throw new EmbedCycleError(sequence, path, ctx.embedStack);
  const resolved = ctx.resolveEmbed?.(sequence);
  if (resolved === undefined) throw new EmbedNotFoundError(sequence, path);
  const nested: Context = { ...ctx, sink: emptySink(), embedStack: [...ctx.embedStack, sequence] };
  return compileTemplate(resolved, path, nested);
}

/** `[@unit] ` for the display form of a spell or item block. */
function unitPrefix(block: Rec): string {
  const unit = block["unit"];
  return typeof unit === "string" && unit !== "" ? `[@${unit}] ` : "";
}

/**
 * `buildAction` (`Storage.lua:2373-2449`) for an Action or Repeat block. A
 * `macro` body starting with `/` is compiled line by line
 * (`GSE.CompileMacroText`); anything else is what the secure button fires,
 * written in its closest macro form for display: `/cast` for a spell,
 * `/use` for an item or toy, `/click PetActionButton<n>` for a pet action, and
 * the bare name of an in-game macro. A `=`-prefixed value is a GSE variable
 * the simulator cannot run and is kept verbatim.
 */
function buildAction(block: Rec, path: string, ctx: Context): Leaf {
  let type = block["type"];
  let macro = block["macro"];
  const macrotext = block["macrotext"];
  const spell = block["spell"];
  const item = block["item"];
  const action = block["action"];
  const toy = block["toy"];
  if (type === "spell" && isEmpty(spell)) {
    type = "macro";
    if (macro === undefined || macro === null) macro = "";
  }
  if (isEmpty(type)) {
    if (!isEmpty(macro)) type = "macro";
    else if (!isEmpty(item)) type = "item";
    else if (!isEmpty(action)) type = "pet";
    else if (!isEmpty(toy)) type = "toy";
    else if (!isEmpty(spell)) type = "spell";
    else {
      type = "macro";
      macro = "";
    }
  } else if (
    type === "macro" &&
    (macro === undefined || macro === null) &&
    (macrotext === undefined || macrotext === null)
  ) {
    macro = "";
  }

  let lines: string[];
  let length = 0;
  if (typeof macro === "string" && isMacroTextBody(macro)) {
    lines = compileMacroText(macro);
    length = lines.join("\n").length;
  } else if (typeof macrotext === "string") {
    lines = splitLines(macrotext).filter((line) => line !== "");
    length = macrotext.length;
  } else if (type === "macro") {
    lines = isEmpty(macro) ? [] : [String(macro)];
  } else if (type === "spell") {
    lines = [`/cast ${unitPrefix(block)}${String(spell)}`];
  } else if (type === "item") {
    lines = [`/use ${unitPrefix(block)}${String(item)}`];
  } else if (type === "toy") {
    lines = [`/use ${String(toy)}`];
  } else if (type === "pet") {
    lines = [`/click PetActionButton${String(action)}`];
  } else {
    lines = [];
  }
  ctx.sink.blockLengths[path] = length;
  charge(ctx, 1, path);
  return { kind: "leaf", lines, sources: lines.map(() => path) };
}

/**
 * The Repeat branch (`Storage.lua:2626-2641`): `Interval` defaults to 2, and a
 * legacy `Repeat` key on the block stands in for it. A non-numeric Interval,
 * which would crash upstream's `processRepeats`, is read as 2; a negative one,
 * which would loop forever there, is clamped to 0.
 */
function processRepeat(block: Rec, path: string, ctx: Context): RepeatEntry {
  let interval = block["Interval"];
  if (isEmpty(interval)) interval = isEmpty(block["Repeat"]) ? 2 : block["Repeat"];
  const parsed = toNumber(interval);
  return {
    kind: "repeat",
    action: buildAction(block, path, ctx),
    interval: Number.isNaN(parsed) ? 2 : Math.max(0, parsed),
  };
}

// ---------------------------------------------------------------------------
// CompileTemplate
// ---------------------------------------------------------------------------

/**
 * `GSE.CompileTemplate` (`Storage.lua:2655-2712`): nothing for an empty
 * `Actions`, otherwise the Actions wrapped in `{Type="Loop", Repeat="1"}`
 * with no StepFunction — one Sequential pass — flattened and repeat-processed.
 * `prefix` is the Embed block's path for an embedded sequence.
 */
function compileTemplate(version: Version, prefix: string | undefined, ctx: Context): NodeList {
  const actions = version.Actions;
  if (!Array.isArray(actions) || actions.length < 1) return list([]);
  const items = compileChildren(arrayChildren(actions), prefix, ctx);
  return runLoop(items, 1, "Sequential", prefix ?? "", ctx);
}

/** Fresh `CompiledStep`s, 1-based, from the flattened leaves. Every array is new: leaves are shared. */
function toSteps(leaves: readonly Leaf[]): CompiledStep[] {
  return leaves.map((leaf, index) => ({
    index: index + 1,
    lines: [...leaf.lines],
    sources: [...leaf.sources],
  }));
}

function leavesOf(node: NodeList): Leaf[] {
  return flatten(node.items).filter((item): item is Leaf => item.kind === "leaf");
}

function versionFinding(
  ruleId: string,
  severity: Finding["severity"],
  message: string,
  fix: string | undefined,
  versionKey: number | undefined,
): Finding {
  const finding: Finding = { ruleId, severity, message };
  if (versionKey !== undefined) finding.blockPath = String(versionKey);
  if (fix !== undefined) finding.fix = fix;
  return finding;
}

function contextFrom(options: CompileOptions): Context {
  const clickRateMs = options.clickRateMs ?? DEFAULT_CLICK_RATE_MS;
  if (!(Number.isFinite(clickRateMs) && clickRateMs > 0)) {
    throw new RangeError(
      `clickRateMs must be a positive number of milliseconds, got ${String(clickRateMs)}`,
    );
  }
  const hastePercent = options.hastePercent ?? 0;
  if (!(Number.isFinite(hastePercent) && hastePercent > -100)) {
    throw new RangeError(
      `hastePercent must be a finite percentage above -100, got ${String(hastePercent)}`,
    );
  }
  return {
    clickRateMs,
    hastePercent,
    random: options.random ?? Math.random,
    resolveEmbed: options.resolveEmbed,
    ifBranches: options.ifBranches ?? {},
    sink: emptySink(),
    embedStack: [],
    budget: { used: 0 },
  };
}

/**
 * Compile one Version and report what the compiler saw.
 * `compile(version, options)` returns `compileVersion(version, options).steps`.
 *
 * Mirrors current GSE, quirks included, so the step count shown equals the
 * game's: a version-level `StepFunction` is ignored, `Random` with `Repeat > 1`
 * emits one shuffle, a one-click Pause keeps its slot in a walk but emits
 * nothing, and a `Disabled` block gets neither a step nor a slot. The one
 * exception is a numeric Pause `MS` (see `PauseExpansion`). The version is
 * never mutated.
 *
 * @throws EmbedNotFoundError when an Embed block's `Sequence` does not resolve.
 * @throws EmbedCycleError when a sequence embeds itself, directly or indirectly.
 * @throws CompileBudgetError when the model would expand past `COMPILE_BUDGET`.
 * @throws RangeError for a non-positive `clickRateMs` or a `hastePercent` at or below -100.
 */
export function compileVersion(version: Version, options: CompileOptions = {}): CompileResult {
  const ctx = contextFrom(options);
  const versionKey = options.versionKey;
  const stepFunction = version.StepFunction;
  if (!isEmpty(stepFunction)) {
    ctx.sink.findings.push(
      versionFinding(
        "W_VERSION_STEPFUNCTION_IGNORED",
        "warning",
        `The version-level StepFunction ${JSON.stringify(stepFunction)} is ignored: GSE wraps Actions in a Loop with Repeat 1 and no StepFunction (Storage.lua CompileTemplate), so the top level always runs Sequentially once.`,
        "Put the Actions inside a Loop block and set its StepFunction instead.",
        versionKey,
      ),
    );
  }
  const compiled = compileTemplate(version, undefined, ctx);
  const steps = toSteps(leavesOf(compiled));
  if (steps.length > GSE_STEP_LIMIT) {
    ctx.sink.findings.push(
      versionFinding(
        "E_STEPS_255",
        "error",
        `${steps.length} compiled steps; GSE allows ${GSE_STEP_LIMIT}. Beyond that the game fails with a Lua "function or expression too complex" error.`,
        "Shorten Priority loops (n children compile to n(n+1)/2 steps), lower Repeat counts, or move Pause blocks out of Priority loops.",
        versionKey,
      ),
    );
  }
  return {
    steps,
    stepCount: steps.length,
    blockLengths: ctx.sink.blockLengths,
    findings: ctx.sink.findings,
    pauses: ctx.sink.pauses,
    ifBlocks: ctx.sink.ifBlocks,
  };
}

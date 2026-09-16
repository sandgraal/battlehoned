/**
 * `simulate()` — the per-click analysis (`docs/IMPLEMENTATION_PLAN.md` §6
 * `analysis/`): walk a compiled step list click by click exactly as GSE's
 * secure button does, report every line the button attempts on each click,
 * and mark the lines a character at the given level cannot cast.
 *
 * Source read, never copied: TimothyLuke/GSE-Advanced-Macro-Compiler at
 * 942d1377059e0fc1b6f5e331975cadd1b300163d (master, 2026-09-12), the commit
 * the compiler mirrors (`docs/DATA_SOURCES.md` "GSE addon source").
 *   GSE/API/Storage.lua  PCallCreateGSE3Button 2714-2930
 *     2715-2718  an empty compiled list programs no button at all
 *     2819-2860  the button's `spelllist` is one list per compiled iteration,
 *                `maxsequences` counts them; `compileVersion` produces a
 *                single list, so the walk is always iteration 1
 *     2866-2867  the button starts at step 1, iteration 1
 *     2873-2881  a held pause modifier makes the click do nothing at all
 *     2894-2909  the click fires `spelllist[iteration][step]` — every
 *                attribute of that step, unconditionally
 *     2911-2916  then `step` advances by one and wraps to 1 after the last
 *                step of the iteration, on every click, whatever the lines did
 *
 * Nothing in that handler reads combat state and neither does this walk. GSE
 * cannot see cooldowns, buffs, health, resources or enemy count
 * (`AGENTS.md`; `docs/MACRO_CONVENTIONS.md` §0, §2); which of a click's lines
 * the game actually casts is WoW's decision at click time. The result
 * therefore reports what the button *attempts*, which of those lines are
 * *dormant* — a plain `/cast <id>` of a spell not known at the level is
 * skipped silently and the pointer advances anyway (§5.7; `docs/GLOSSARY.md`
 * "Known / learned") — and, in `notModelled`, everything it deliberately
 * leaves out. Time never appears: a Pause is a count of blank clicks the
 * compiler already expanded, not a duration (`docs/GLOSSARY.md` "Pause";
 * `AGENTS.md` "Do not compute Pause timing from MS alone").
 */
import type { CompiledStep } from "../index";
import { payloadItemsOf, scanLine } from "../validator/macro-lines";

export interface SimulationOptions {
  /**
   * How many clicks to walk, starting at step 1. `0` walks nothing. A
   * non-negative integer no larger than `MAX_SIMULATION_CLICKS`.
   */
  clicks: number;
  /** The character level the walk is for. Descriptive; `knownSpells` decides what is dormant. */
  level?: number;
  /**
   * Spell ids known at `level`. Absent means unknown, not "everything": no
   * line is reported dormant and `notModelled` says spell knowledge was not
   * checked — the validator's reading of the same context (`W_NO_LEVEL_CONTEXT`).
   */
  knownSpells?: ReadonlySet<number>;
}

/** One click of the walk: the compiled step the button fires and its lines. */
export interface SimulationClick {
  /** 1-based click number. */
  click: number;
  /**
   * 1-based position in `compiled` — the button's `step` attribute
   * (`Storage.lua:2894`). Equals `CompiledStep.index` for a list the compiler
   * produced. A Pause click's step has no lines.
   */
  step: number;
  /** Every macro line the button fires on this click, in order — a copy of the step's `lines`. */
  attempted: string[];
  /**
   * The subset of `attempted` whose `/cast <id>` names a spell not in
   * `knownSpells`: the game skips it silently and GSE's pointer advances
   * anyway (`docs/MACRO_CONVENTIONS.md` §5.7). Empty when `knownSpells` is
   * absent. Only a plain `/cast` or `/spell` naming a spell id (or an
   * `|Hspell:<id>|` link) is graded; a name, an item, a `/castsequence` or
   * `/castrandom` list is never reported dormant — see `notModelled`.
   */
  dormant: string[];
}

/**
 * What the button attempts on each click. The simulator does **not** model
 * combat state — GSE cannot read it — and says so in `notModelled`.
 */
export interface SimulationResult {
  clicks: SimulationClick[];
  /** Everything this simulation deliberately does not model. Never empty. */
  notModelled: string[];
}

/**
 * The most clicks one call walks. The compiled list is at most 255 steps
 * (`E_STEPS_255`), so this is dozens of full cycles; the cap keeps a caller
 * that forwards untrusted input (the AI tool route) from asking for a walk
 * that never ends.
 */
export const MAX_SIMULATION_CLICKS = 10_000;

/**
 * The fixed part of the disclosure: what no walk of a GSE sequence can
 * model, because GSE itself cannot read it. One line per topic, the same for
 * every input, level and click count. `simulate()` appends one line about
 * spell knowledge that depends only on whether `knownSpells` was given.
 */
export const SIMULATION_LIMITS: readonly string[] = Object.freeze([
  "Cooldowns: not modelled. GSE cannot read whether a spell is on cooldown, so every line is attempted whenever its step comes up; the walk does not say whether the game accepted it.",
  "Buffs and debuffs: not modelled. No buff, debuff or proc is read by GSE or by this walk.",
  "Health: not modelled. Player, target and pet health are never read.",
  "Resources: not modelled. Mana, energy, rage, focus, runic power, combo points and every other resource are never read.",
  "Enemy count: not modelled. The number of enemies or targets is never read; every line is attempted regardless.",
  "Which line of a stack the game casts: not modelled. When a click fires several lines, WoW casts the first castable one that triggers the global cooldown (GCD) and ignores the rest for that click; the walk lists every line the button attempts and does not pick.",
  "/castsequence progress: not modelled. A /castsequence entry the character cannot cast parks the sequence on that entry (docs/MACRO_CONVENTIONS.md §5.7); the walk lists the line as attempted, never dormant. The validator's E_CASTSEQ_UNKNOWN_SPELL reports it.",
  "Reset on leaving combat and the pause modifiers: not modelled. GSE resets the button to step 1 when combat ends (Events.lua PLAYER_REGEN_ENABLED) and a held pause modifier makes a click do nothing (Storage.lua:2873-2881); the walk is one uninterrupted run of clicks from step 1.",
]);

const SPELL_KNOWLEDGE_CHECKED =
  "Spell knowledge: only a plain /cast or /spell naming a spell id is graded against knownSpells and reported dormant; a spell name, an item, a /castsequence or /castrandom list is not graded. The set is the caller's: it decides what the level knows.";

const SPELL_KNOWLEDGE_SKIPPED =
  "Spell knowledge: not checked. No knownSpells were given, so no line is reported dormant; absent means unknown, not every spell known. Simulate again with the spells known at the level to see which /cast lines are dormant.";

/** Commands whose single payload names one spell the game casts or skips (§5.7 row 1). */
const PLAIN_CAST_COMMANDS: ReadonlySet<string> = new Set(["cast", "spell"]);

/**
 * The spell ids a line names in a way the level can be graded on: a plain
 * `/cast <id>` or `/spell <id>` in each `;` clause, `!` prefix and `[…]`
 * conditionals included. Empty when the line names no gradeable id (a
 * name, an item, a `/castsequence`, a non-cast command, a Pause's nothing).
 */
function gradeableSpellIds(line: string): number[] {
  const scanned = scanLine(line, 1);
  if (scanned.kind !== "command" || !PLAIN_CAST_COMMANDS.has(scanned.command)) return [];
  const ids: number[] = [];
  for (const clause of scanned.clauses) {
    for (const item of payloadItemsOf(scanned.command, clause.payload)) {
      if (item.kind === "id") ids.push(item.id);
      else if (item.kind === "spell-link" && item.id !== undefined) ids.push(item.id);
    }
  }
  return ids;
}

/**
 * A line is dormant when it names at least one gradeable spell id and none
 * of them is known: every clause the game could pick would be skipped. A
 * line with one known id among several clauses is attempted for real.
 */
function isDormant(line: string, knownSpells: ReadonlySet<number>): boolean {
  const ids = gradeableSpellIds(line);
  return ids.length > 0 && ids.every((id) => !knownSpells.has(id));
}

function clickCountOf(options: SimulationOptions): number {
  const { clicks } = options;
  if (!(Number.isSafeInteger(clicks) && clicks >= 0)) {
    throw new RangeError(`clicks must be a non-negative integer, got ${String(clicks)}`);
  }
  if (clicks > MAX_SIMULATION_CLICKS) {
    throw new RangeError(
      `clicks must be at most ${String(MAX_SIMULATION_CLICKS)}, got ${String(clicks)}; a compiled list of at most 255 steps repeats well before that`,
    );
  }
  return clicks;
}

function stepAt(compiled: readonly CompiledStep[], position: number): CompiledStep {
  const step = compiled[position - 1];
  if (step === undefined || typeof step !== "object" || !Array.isArray(step.lines)) {
    throw new TypeError(`compiled[${String(position - 1)}] is not a CompiledStep`);
  }
  return step;
}

/**
 * Walk `compiled` for `options.clicks` clicks as the secure button does
 * (`Storage.lua` `PCallCreateGSE3Button`, 942d137:2894-2918): start at step
 * 1, fire the step's lines, advance one step per click whatever the lines
 * did, wrap to step 1 after the last. An empty list walks nothing, as GSE
 * programs no button for it (2715-2718). `compiled` is never mutated and
 * every array in the result is fresh.
 *
 * @throws RangeError for a `clicks` that is not a non-negative integer, or above `MAX_SIMULATION_CLICKS`.
 * @throws TypeError for an entry of `compiled` that is not a `CompiledStep`.
 */
export function simulate(
  compiled: readonly CompiledStep[],
  options: SimulationOptions,
): SimulationResult {
  const clicks = clickCountOf(options);
  const knownSpells = options.knownSpells;
  const total = compiled.length;
  const walk: SimulationClick[] = [];

  if (total > 0) {
    // Storage.lua:2866 — the button is programmed at step 1.
    let step = 1;
    for (let click = 1; click <= clicks; click += 1) {
      // 2898-2909 — every line of the step is fired, unconditionally.
      const attempted = [...stepAt(compiled, step).lines];
      const dormant =
        knownSpells === undefined ? [] : attempted.filter((line) => isDormant(line, knownSpells));
      walk.push({ click, step, attempted, dormant });
      // 2911-2916 — advance by one; after the last step, back to 1.
      step = step < total ? (step % total) + 1 : 1;
    }
  }

  return {
    clicks: walk,
    notModelled: [
      ...SIMULATION_LIMITS,
      knownSpells === undefined ? SPELL_KNOWLEDGE_SKIPPED : SPELL_KNOWLEDGE_CHECKED,
    ],
  };
}

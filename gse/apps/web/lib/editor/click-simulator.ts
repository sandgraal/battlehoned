/**
 * The click simulator's read model (M2-06).
 *
 * A dry run of one version's compiled clicks: the player picks a character
 * level and a click rate, and this helper compiles the version at that click
 * rate and walks the compiled steps with `@gse/core`'s `simulate()` — it never
 * re-implements the per-click walk or the step math (`.claude/rules/web.md`,
 * "All GSE logic goes through `@gse/core`").
 *
 * The click rate matters because it changes what the version compiles to: a
 * Pause block expands to `ceil(MS / clickRate)` blank clicks, so a faster click
 * rate is more blank clicks between the real lines (`docs/GLOSSARY.md` "Pause";
 * `AGENTS.md` "Do not compute Pause timing from MS alone"). The level decides
 * which `/cast <id>` lines are *dormant* — a spell the character has not learned
 * yet, which the game skips silently while the button's pointer advances anyway
 * (`docs/MACRO_CONVENTIONS.md` §5.7). `knownSpells` is the caller's: absent
 * means the character's class is unknown, so nothing is graded dormant and the
 * disclosure says so, exactly as `simulate()` reports it.
 *
 * Nothing here reads combat state and nothing in `simulate()` does either. GSE
 * cannot see cooldowns, buffs, health, resources or enemy count; the result's
 * `notModelled` list is the honest statement of what the walk leaves out, never
 * a claim it reacts (`AGENTS.md` "No combat-state claims").
 */
import { compile, simulate, type SimulationResult, type Version } from "@gse/core";

import { getVersion } from "./sequence-model";
import type { Sequence } from "@gse/core";

/** GSE's default `msClickRate`, and the click rates the simulator offers. */
export const DEFAULT_CLICK_RATE_MS = 250;

/**
 * The click rates the picker offers, in milliseconds, fastest last. GSE's own
 * default is {@link DEFAULT_CLICK_RATE_MS}; a lower rate presses the button more
 * often and so expands a Pause into more blank clicks.
 */
export const CLICK_RATE_OPTIONS_MS: readonly number[] = Object.freeze([250, 200, 150, 100]);

export interface ClickSimulationInput {
  /** The character level the walk is for; decides which `/cast` lines are dormant. */
  level: number;
  /** `GSEOptions.msClickRate` in milliseconds; changes Pause expansion. */
  clickRateMs: number;
  /**
   * Spell ids the character knows at `level`, or `undefined` when the class is
   * unknown (a Global sequence, or no `SpecID`): nothing is graded dormant and
   * the disclosure says spell knowledge was not checked.
   */
  knownSpells?: ReadonlySet<number>;
}

export type ClickSimulation =
  | { readonly status: "empty" }
  | {
      readonly status: "ready";
      /** How many compiled steps one full cycle of the button walks. */
      readonly stepCount: number;
      /** The per-click walk and the honest "what it does not model" list. */
      readonly result: SimulationResult;
    }
  | { readonly status: "error"; readonly message: string };

/** An Embed resolves to an empty version here, as the editor's live report does. */
function resolveEmbedAsEmpty(): Version {
  return { Actions: [] };
}

/**
 * Compile the version at `key` for `input.clickRateMs` and walk one full cycle
 * of its clicks with `simulate()`. Returns `empty` when the version has no
 * blocks (nothing to walk), `error` when the version cannot compile (an
 * unresolved Embed cycle, a compile budget overrun), and otherwise the walk.
 *
 * Never throws: a compile failure is reported as `error` so the view can show
 * it, exactly as the editor's live validation does.
 */
export function buildClickSimulation(
  body: Sequence,
  key: number,
  input: ClickSimulationInput,
): ClickSimulation {
  const version = getVersion(body, key);
  if (!version) return { status: "empty" };

  let compiled;
  try {
    compiled = compile(version, {
      clickRateMs: input.clickRateMs,
      resolveEmbed: resolveEmbedAsEmpty,
      versionKey: key,
    });
  } catch (cause) {
    return {
      status: "error",
      message: cause instanceof Error ? cause.message : "This version could not be compiled.",
    };
  }

  if (compiled.length === 0) return { status: "empty" };

  // One full cycle: every compiled step is fired exactly once, so a click's
  // `step` equals its 1-based position. That is enough to show what the button
  // attempts on each click without repeating the loop.
  const result = simulate(compiled, {
    clicks: compiled.length,
    level: input.level,
    knownSpells: input.knownSpells,
  });

  return { status: "ready", stepCount: compiled.length, result };
}

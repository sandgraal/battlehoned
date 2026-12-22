/**
 * How often a key's spell ends in a cast (M25-34, ADR-0047). The lab-addon
 * counts it per spell when the player turns `/wowlab intent on`; wowlab's
 * `char binds` report carries the counts joined to the keys (`intent`). The
 * site only words them: the counts are the player's own, and a spell on two
 * keys shows the same figures beside both, because the game's cast events do
 * not name the key or macro that was pressed.
 *
 * Four states for a key: "off" (the switch was never on, or the report is
 * older than the intent log), "few" (under the report's minimum number of
 * presses: the count, no percentage), "failing" (5% or more of the presses
 * failed) and "fine".
 */

import type { CharBindsReport } from "@/generated/reports";
import { visible } from "./safetext";

export type IntentState = "off" | "few" | "failing" | "fine";

export interface IntentLine {
  state: Exclude<IntentState, "off">;
  text: string;
}

export interface IntentView {
  /** "off": nothing counted; `say` is the one line that tells the player how to turn it on. */
  state: "off" | "on";
  say: string;
  /** The line for each key whose spell was counted, by key. */
  byKey: Record<string, IntentLine>;
  /** What the figures are of, said once. */
  scope: string;
}

/** A failure share at or above this reads as failing. */
export const FAILING_FROM = 0.05;

/** Used when a report names no minimum (the lab's own: `intentlog.MIN_PRESSES`). */
const DEFAULT_MINIMUM = 20;

export const TURN_ON = "Cast intent is off. In the game type /wowlab intent on, play, then log out or /reload.";

interface Counts {
  presses: number;
  failures: number;
  reason: string | null;
}

/** The line for one spell's counts. */
export function intentLine(c: Counts, minimum = DEFAULT_MINIMUM): IntentLine {
  const why = c.reason ? `: ${visible(c.reason)}` : "";
  if (c.presses < minimum) {
    return {
      state: "few",
      text: `${c.failures} of ${c.presses} ${c.presses === 1 ? "press" : "presses"} failed so far (too few to give a percentage)${c.failures > 0 ? why : ""}`,
    };
  }
  if (c.failures / c.presses >= FAILING_FROM) {
    const pct = Math.round((c.failures / c.presses) * 100);
    return { state: "failing", text: `Fails ${pct}% of the time (${c.failures} of ${c.presses})${why}` };
  }
  return {
    state: "fine",
    text: c.failures === 0 ? `Never failed in ${c.presses} presses` : `Rarely fails (${c.failures} of ${c.presses})${why}`,
  };
}

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * The view of a `char binds` report; null when the page has no such report.
 * A report from before the intent log has no `intent`: the same as "never on".
 */
export function intentView(report: CharBindsReport | null): IntentView | null {
  if (!report) return null;
  const intent = (report as { intent?: CharBindsReport["intent"] }).intent;
  if (!intent || intent.switch === "never" || !Array.isArray(intent.spells)) {
    return { state: "off", say: TURN_ON, byKey: {}, scope: "" };
  }
  const minimum = count(intent.minimum_presses) ?? DEFAULT_MINIMUM;
  const spells = new Map<number, Counts>();
  // A body is only shape-checked at its top level: look at each field before use.
  for (const s of intent.spells as unknown as (Record<string, unknown> | null)[]) {
    const presses = count(s?.presses);
    const failures = count(s?.failures);
    const id = count(s?.spell_id);
    if (id === null || presses === null || failures === null || presses === 0 || failures > presses) continue;
    spells.set(id, { presses, failures, reason: typeof s?.top_reason === "string" ? s.top_reason : null });
  }
  const byKey: Record<string, IntentLine> = {};
  for (const k of (Array.isArray(intent.keys) ? intent.keys : []) as unknown as (Record<string, unknown> | null)[]) {
    const c = typeof k?.spell_id === "number" ? spells.get(k.spell_id) : undefined;
    if (c && typeof k?.key === "string") byKey[k.key] = intentLine(c, minimum);
  }
  const some = Object.keys(byKey).length > 0;
  return {
    state: "on",
    say: some
      ? ""
      : intent.switch === "on"
        ? "Cast intent is on; no spell on a key has been pressed yet."
        : "Cast intent is off now; no spell on a key was counted.",
    byKey,
    scope: typeof intent.scope_note === "string" ? visible(intent.scope_note) : "",
  };
}

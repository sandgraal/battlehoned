/**
 * How often a key's casts are refused (M25-34, ADR-0047). The lab-addon counts
 * the casts the game reports per spell when the player turns
 * `/wowlab intent on`; wowlab's `char binds` report carries the counts joined
 * to the keys (`intent`). Every line shown here is made by wowlab (the Python
 * `intentlog`, one rule for the CLI and the site) and only displayed: the
 * counts are the player's own, and a spell on two keys shows the same figures
 * beside both, because the game's cast events do not name the key or macro that
 * was pressed.
 *
 * States of a spell's line: "few" (under the report's minimum number of
 * attempts: the count, no percentage), "failing" and "fine". A key whose spell
 * has no counts says why (`why`). With the switch never on, or the report
 * older than the intent log, there is one quiet line saying how to turn it on.
 */

import type { CharBindsReport } from "@/generated/reports";
import { visible } from "./safetext";

export type IntentState = "few" | "failing" | "fine";

export interface IntentLine {
  state: IntentState;
  name: string;
  text: string;
}

export interface KeyIntentView {
  /** One line per counted spell the key casts: its own spell, or those a macro's body names. */
  lines: IntentLine[];
  /** Why a key that could have lines has none. */
  why: string | null;
  via: "spell" | "macro";
}

export interface IntentView {
  switch: "never" | "on" | "off" | "dormant";
  /** The one quiet line: how to turn it on, or what the counts are as of and since. */
  status: string;
  /** Events, spells or values not counted; null when nothing was lost. */
  limits: string | null;
  /** What the figures are of, said once beside the lines; empty with the switch never on. */
  scope: string;
  byKey: Record<string, KeyIntentView>;
}

const NEVER = "Cast intent is not recorded. In the game type /wowlab intent on, play, then log out or /reload.";

const STATES = new Set<string>(["few", "failing", "fine"]);

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? visible(v) : null);

/**
 * The view of a `char binds` report; null when the page has no such report.
 * A report from before the intent log has no `intent`: the same as "never on".
 * Each field is looked at before use: a body is shape-checked at its top level
 * only.
 */
export function intentView(report: CharBindsReport | null): IntentView | null {
  if (!report) return null;
  const intent = (report as { intent?: CharBindsReport["intent"] }).intent as unknown as Record<string, unknown> | null | undefined;
  const sw = intent?.switch;
  if (!intent || sw === "never" || (sw !== "on" && sw !== "off" && sw !== "dormant") || !Array.isArray(intent.spells)) {
    return { switch: "never", status: text(intent?.how_to_turn_on) ?? NEVER, limits: null, scope: "", byKey: {} };
  }
  const spells = new Map<number, IntentLine>();
  for (const s of intent.spells as unknown as (Record<string, unknown> | null)[]) {
    const id = s?.spell_id;
    const state = s?.state;
    const line = text(s?.text);
    if (typeof id !== "number" || typeof state !== "string" || !STATES.has(state) || line === null) continue;
    spells.set(id, { state: state as IntentState, name: text(s?.spell_name) ?? `spell ${id}`, text: line });
  }
  const byKey: Record<string, KeyIntentView> = {};
  for (const k of (Array.isArray(intent.keys) ? intent.keys : []) as unknown as (Record<string, unknown> | null)[]) {
    if (typeof k?.key !== "string") continue;
    const ids = Array.isArray(k.spells) ? (k.spells as unknown[]).filter((i): i is number => typeof i === "number") : [];
    const lines = ids.flatMap((i) => spells.get(i) ?? []);
    byKey[k.key] = { lines, why: lines.length ? null : text(k.why_none), via: k.via === "macro" ? "macro" : "spell" };
  }
  return {
    switch: sw,
    status: text(intent.status) ?? "",
    limits: text(intent.limits),
    scope: text(intent.scope_note) ?? "",
    byKey,
  };
}

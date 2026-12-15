/**
 * The practice changes a player can ask for (M27-12): keep a segment for
 * trends, set a goal, remove one. Each is a plan body for `PlanAction` and the
 * command that does the same on the player's computer.
 *
 * M27-10 makes the plan kinds `practice_save` and `practice_goal` and writes
 * their bodies into `generated/plans.ts`. Until it does, neither kind is live
 * and the page shows the command alone. The `satisfies` checks at the end
 * fail the typecheck if the generated bodies turn out not to take these.
 */

import type { GeneratedPlanBodies } from "@/generated/plans";

import { copySafe } from "./safetext";

export interface PracticeSaveBody {
  file: string;
  segment: number;
  /** The pause that ends a segment: the segment's number depends on it. */
  gap: number;
  since: number | null;
  until: number | null;
  label: string | null;
}

export interface PracticeGoalBody {
  metric: GeneratedPlanBodies["practice_goal"]["metric"];
  spell: string | null;
  /** As typed to `practice-goal set` (a share as a percent); null to remove. */
  target: string | null;
}

export type Asked<B> = { ok: true; body: B; words: string[] } | { ok: false; problem: string };

/** wowlab's limits (`practicestore`): a label, and a spell's name. */
export const MAX_LABEL = 80;
export const MAX_SPELL = 128;

export function keepSegment(file: string | null, segment: number, gap: number | null, label: string): Asked<PracticeSaveBody> {
  const name = label.trim();
  if (name.length > MAX_LABEL || !copySafe(name)) {
    return { ok: false, problem: `A label is at most ${MAX_LABEL} printable characters.` };
  }
  if (!file || !copySafe(file) || gap === null) return { ok: false, problem: "This report does not name its log." };
  const words = ["wowlab", "log", "practice-save", "--segment", String(segment), `--file=${file}`];
  if (gap !== 10) words.push("--gap", String(gap));
  if (name) words.push(`--label=${name}`);
  return { ok: true, body: { file, segment, gap, since: null, until: null, label: name || null }, words };
}

export type MetricKind = "share" | "rate" | "seconds";

export interface GoalMetric {
  metric: string;
  label: string;
  kind: MetricKind;
  spell: "needed" | "optional" | "none";
}

const METRIC = /^[a-z][a-z-]{0,31}$/;
const NUMBER = /^\d{1,9}(\.\d{1,6})?$/;

function spellWords(spell: string | null): string[] {
  return spell === null ? [] : [`--spell=${spell}`];
}

/** A new goal from what the player typed, checked as `practice-goal set` checks it. */
export function setGoal(metric: GoalMetric, target: string, spell: string): Asked<PracticeGoalBody> {
  if (!METRIC.test(metric.metric)) return { ok: false, problem: "This number is not one wowlab takes." };
  const name = metric.spell === "none" ? "" : spell.trim();
  if (name.length > MAX_SPELL || !copySafe(name)) {
    return { ok: false, problem: `A spell's name is at most ${MAX_SPELL} printable characters.` };
  }
  if (metric.spell === "needed" && !name) return { ok: false, problem: "Name the spell." };
  let raw = target.trim();
  if (metric.kind === "share") raw = raw.replace(/\s*%$/, "");
  if (metric.kind === "seconds") raw = raw.replace(/\s*s$/, "");
  if (!NUMBER.test(raw)) {
    const want =
      metric.kind === "share" ? "a percent, such as 95" : metric.kind === "seconds" ? "seconds, such as 3" : "a number, such as 2.5";
    return { ok: false, problem: `The target is ${want}.` };
  }
  if (metric.kind === "share" && Number(raw) > 100) return { ok: false, problem: "A percent is at most 100." };
  return {
    ok: true,
    body: { metric: metric.metric as PracticeGoalBody["metric"], spell: name || null, target: raw },
    words: ["wowlab", "log", "practice-goal", "set", metric.metric, raw, ...spellWords(name || null)],
  };
}

export function removeGoal(metric: string, spell: string | null): Asked<PracticeGoalBody> {
  if (!METRIC.test(metric) || (spell !== null && (spell.length > MAX_SPELL || !copySafe(spell)))) {
    return { ok: false, problem: "This goal cannot be named in a command here: remove it in the local tool." };
  }
  return {
    ok: true,
    body: { metric: metric as PracticeGoalBody["metric"], spell, target: null },
    words: ["wowlab", "log", "practice-goal", "remove", metric, ...spellWords(spell)],
  };
}

// ─── against generated/plans.ts ──────────────────────────────────────────────

type Fits<K extends string, B> = K extends keyof GeneratedPlanBodies
  ? B extends GeneratedPlanBodies[K]
    ? true
    : never
  : true;

export const PRACTICE_BODIES_FIT = {
  practice_save: true satisfies Fits<"practice_save", PracticeSaveBody>,
  practice_goal: true satisfies Fits<"practice_goal", PracticeGoalBody>,
};

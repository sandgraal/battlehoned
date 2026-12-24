/**
 * Sandgraal, the app's voice (M30-21). Who he is, where he speaks and where
 * he never does: docs/SANDGRAAL.md, which wins. The words here are the
 * owner's approved ones, and tests/unit/sandgraal.test.tsx holds them to
 * that file word for word.
 *
 * Every line is extra: the page it is on says the same in plain words.
 */

import type { keysAdvice } from "./fixfirst";
import { logCasts } from "./advice";
import type { ReadinessView } from "./readiness";
import type { CharacterReports, PageKind } from "./reports";

export const SPEAKER = "Sandgraal";
export const STORY_PATH = "/sandgraal";
export const STORY_TITLE = "Sandgraal's story";

export const STORY = [
  "Sandgraal died once, and he hadn't backed anything up.",
  "He came back missing his gear, his spells and most of his nose. So he started a book. In it goes every item worth wearing, every spell and which key it's on, and every name that ever wronged him. He has never lost anything since.",
  "He wants all the power there is, and he writes down what each piece cost him. Now he's letting you use the book. He says it isn't kindness.",
] as const;

export const LINES = {
  frontPage: "I died once without a backup. Learn from it.",
  nothingToFix: "Nothing to fix. I checked. Irritating.",
  nothingBetter: "Nothing better in the book. For now.",
  loading: "Turning pages.",
  notFound: "Nothing here. I know the feeling.",
} as const;

export type Line = keyof typeof LINES;

/**
 * True only when the whole keys check ran and found nothing: the keys, the
 * spellbook, the macros, their check and a combat log of this character were
 * all read, nothing was left unjudged, and neither the coach nor the check
 * lists anything. Judged on the coach's own sections, not on "Fix first",
 * which leaves some findings out (a spell cast only once, say).
 */
export function nothingToFix(worked: ReturnType<typeof keysAdvice>, reports: CharacterReports, unreadable: ReadonlySet<PageKind>): boolean {
  const { coachV, checkV } = worked;
  return (
    worked.advice.length === 0 &&
    unreadable.size === 0 &&
    coachV !== null &&
    coachV.sections.every((s) => s.items.length === 0) &&
    coachV.cannotJudge.length === 0 &&
    coachV.recordError === null &&
    logCasts(reports["binds coach"]?.body ?? null) !== null &&
    worked.macros !== null &&
    checkV !== null &&
    checkV.total === 0 &&
    checkV.cannotJudge.length === 0 &&
    checkV.recordError === null &&
    worked.learned.length > 0
  );
}

/** True only when gear was compared and every slot holds the best listed: one slot not compared and it is not said. */
export function nothingBetter(view: ReadinessView): boolean {
  return view.scored > 0 && view.upgrades === 0 && view.slots.every((s) => s.verdict === "best");
}

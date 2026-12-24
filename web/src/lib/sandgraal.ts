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
import { ONE_HAND_WORDS } from "./character";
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
 * all read.
 */
export function nothingToFix(worked: ReturnType<typeof keysAdvice>, reports: CharacterReports, unreadable: ReadonlySet<PageKind>): boolean {
  return (
    worked.advice.length === 0 &&
    unreadable.size === 0 &&
    worked.coachV !== null &&
    logCasts(reports["binds coach"]?.body ?? null) !== null &&
    worked.macros !== null &&
    worked.checkV !== null &&
    worked.checkV.recordError === null &&
    worked.learned.length > 0
  );
}

/**
 * True only when gear was compared and no slot can do better or is in doubt.
 * The one slot that may stay uncompared is an empty off hand beside a
 * two-handed weapon: the main hand's comparison covers it.
 */
export function nothingBetter(view: ReadinessView): boolean {
  return (
    view.scored > 0 &&
    view.upgrades === 0 &&
    view.slots.every((s) => s.verdict !== "unknown" || (s.slot === 17 && s.worn === null && s.words === ONE_HAND_WORDS))
  );
}

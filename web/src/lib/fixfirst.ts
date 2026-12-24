/**
 * What the keys page puts under "Fix first" for a character, for the home
 * page's card (M31-17): the same functions, in the same order.
 */

import { fixFirst, learnedSpells, macroAdvice, oldRanks, suggestionsOf, type Advice } from "./advice";
import { coachView, macroCheckView, macroViews } from "./keybinds";
import type { CharacterReports } from "./reports";

export type FixFirst =
  /** No keys or macros were sent. */
  | { kind: "none" }
  | { kind: "unreadable" }
  | { kind: "ok"; advice: Advice[] };

export function fixFirstOf(reports: CharacterReports): FixFirst {
  const coach = reports["binds coach"]?.body ?? null;
  const list = reports["macros list"]?.body ?? null;
  const check = reports["macros check"]?.body ?? null;
  const spells = reports["char spells"]?.body ?? null;
  if (!coach && !list && !check) return { kind: "none" };
  try {
    const checked = check ? macroCheckView(check) : null;
    const suggested = suggestionsOf(check);
    const judged = (list ? macroViews(list, check) : []).map((macro) => ({
      macro,
      advice: macroAdvice(macro, checked !== null, suggested.get(`${macro.scope}:${macro.id}`)),
    }));
    return {
      kind: "ok",
      advice: fixFirst(coach ? coachView(coach) : null, judged, oldRanks(spells ? learnedSpells(spells) : [])),
    };
  } catch {
    return { kind: "unreadable" };
  }
}

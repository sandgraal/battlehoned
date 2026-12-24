/**
 * What goes under "Fix first" for a character, worked out once for the keys
 * page and the home page's card (M31-17), so the two cannot disagree.
 */

import type { CharBindsReport } from "@/generated/reports";

import { fixFirst, learnedSpells, macroAdvice, oldRanks, suggestionsOf, type Advice } from "./advice";
import { attempt, banner } from "./character";
import { coachView, currentSpells, macroCheckView, macroViews, PET_CLASSES, spellKeys } from "./keybinds";
import type { CharacterReports, PageKind } from "./reports";

/**
 * The advice and what it was worked out from. Each part is read alone: one of
 * another shape is left out and its kind added to `unreadable`.
 * `record` is `char binds`, the keys the game held.
 */
export function keysAdvice(reports: CharacterReports, record: CharBindsReport | null, unreadable: Set<PageKind>) {
  function view<T>(kind: PageKind, map: () => T | null): T | null {
    const r = attempt(map);
    if (r.ok) return r.value;
    unreadable.add(kind);
    return null;
  }
  const binds = reports["binds list"]?.body ?? null;
  const coach = reports["binds coach"]?.body ?? null;
  const list = reports["macros list"]?.body ?? null;
  const check = reports["macros check"]?.body ?? null;
  const gear = reports["char gear"]?.body ?? null;

  const savedSpells = reports["char spells"]?.body ?? null;
  const spellsBody =
    view("char spells", () => (savedSpells ? currentSpells(savedSpells, binds, record) : null)) ?? null;
  const keyed = view("char spells", () => spellKeys(spellsBody)) ?? undefined;
  const coachV = view("binds coach", () => (coach ? coachView(coach, keyed) : null));
  const learned = (spellsBody ? view("char spells", () => learnedSpells(spellsBody)) : null) ?? [];
  const macros = view("macros list", () => (list ? macroViews(list, check) : null));
  const b = view("char gear", () => (gear ? banner(gear) : null));
  const petClass = PET_CLASSES.has(b?.classToken ?? "");
  const checkV = view("macros check", () => (check ? macroCheckView(check, petClass) : null));
  const suggested = view("macros check", () => suggestionsOf(check));
  const judged = (macros ?? []).map((macro) => ({
    macro,
    advice: macroAdvice(macro, checkV !== null, suggested?.get(`${macro.scope}:${macro.id}`), petClass),
  }));
  const advice: Advice[] = fixFirst(coachV, judged, oldRanks(learned));
  return { spellsBody, coachV, learned, macros, banner: b, checkV, judged, advice };
}

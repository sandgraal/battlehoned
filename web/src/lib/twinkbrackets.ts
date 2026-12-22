/**
 * Other brackets on the gear without a command (M28-13): the worn items of the
 * synced `char gear` report set against the site's best-item table, as the
 * lookup does. Only brackets the table has for this class and race. Server
 * only (the table is large).
 */

import type { CharGearReport } from "@/generated/reports";

import type { LookupItem, LookupView } from "./blizzard";
import { arr, num, rec, str, twinkView, type TwinkView } from "./character";
import { BLIZZARD_SLOT, lookupReport, newerFirst, type BestTable } from "./lookupReadiness";
import { loadTable } from "./twinkTable";

export function tableBrackets(gear: CharGearReport, load: (classId: number, raceId: number, itemIds: number[]) => BestTable = (c, r, ids) => loadTable(c, r, { brackets: "all", itemIds: ids })): Record<number, TwinkView> {
  const identity = rec(rec(gear).identity);
  const classId = num(identity.class_id);
  const raceId = num(identity.race_id);
  if (classId === null || raceId === null) return {};
  const slotWord = new Map(Object.entries(BLIZZARD_SLOT).map(([word, n]) => [n, word]));
  const items: LookupItem[] = arr(rec(gear).slots)
    .map(rec)
    .flatMap((s) => {
      const word = slotWord.get(num(s.slot) ?? 0);
      if (!word) return [];
      return [
        {
          slot: word,
          slotName: str(s.slot_name) ?? word,
          itemId: num(s.item_id),
          name: str(s.name),
          quality: "common" as const,
          itemLevel: num(s.item_level),
          enchantments: [],
          wowhead: null,
          bonusIds: arr(s.bonus_ids).map(num).filter((n): n is number => n !== null),
        },
      ];
    });
  const level = num(rec(gear).level);
  const view = { name: str(rec(gear).first_name) ?? "", level } as LookupView;
  const out: Record<number, TwinkView> = {};
  const table = load(
    classId,
    raceId,
    items.flatMap((i) => (i.itemId === null ? [] : [i.itemId])),
  );
  // Oldest first, so the newest build's list for a bracket is the one kept.
  for (const [build, b] of Object.entries(table.builds).sort(([a], [c]) => newerFirst(c, a))) {
    for (const scope of b.scopes) {
      if (scope.class_id !== classId || scope.race_id !== raceId) continue;
      for (const bracket of scope.available.filter((n) => String(n) in scope.brackets)) {
        out[bracket] = twinkView(lookupReport(view, items, build, scope, bracket, "asked", table));
      }
    }
  }
  return out;
}

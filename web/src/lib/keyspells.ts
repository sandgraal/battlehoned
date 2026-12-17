/**
 * Interrupts and defensives (M28-13). The names below are this site's own
 * list, matched against the spells the character's spellbook holds, so a name
 * that is not in the book says nothing. Where each sits comes from the synced
 * reports: its keys from `char spells`, a key's cost from the coach's own
 * table. Pet abilities are not in the spellbook.
 */

import type { Learned } from "./advice";
import { num, rec } from "./character";
import { splitKey } from "./keybinds";
import type { BindsCoachReport } from "./reports";
import { visible } from "./safetext";

export type AnswerKind = "interrupt" | "defensive";

const NAMES: Record<AnswerKind, string[]> = {
  interrupt: [
    "Kick", "Pummel", "Shield Bash", "Counterspell", "Earth Shock", "Wind Shear", "Silence", "Spell Lock",
    "Hammer of Justice", "Feral Charge", "Bash", "Scatter Shot", "Gouge", "Kidney Shot", "War Stomp",
  ],
  defensive: [
    "Evasion", "Vanish", "Sprint", "Cloak of Shadows", "Shield Wall", "Last Stand", "Shield Block", "Disarm",
    "Ice Block", "Ice Barrier", "Mana Shield", "Blink", "Frost Nova", "Divine Shield", "Divine Protection",
    "Lay on Hands", "Blessing of Protection", "Barkskin", "Frenzied Regeneration", "Deterrence", "Feign Death",
    "Disengage", "Power Word: Shield", "Fade", "Psychic Scream", "Howl of Terror", "Death Coil", "Fear",
    "Shadow Ward", "Healthstone", "Grounding Totem", "Will of the Forsaken", "Escape Artist", "Stoneform",
    "Shadowmeld",
  ],
};

/** A key's cost by the coach's table: the key plus its modifiers. */
export function keyCost(coach: BindsCoachReport | null, key: string): { cost: number; high: number } | null {
  const table = rec(rec(rec(coach).costs).table);
  const keys = rec(table.keys);
  const mods = rec(table.modifiers);
  const high = num(table.high_cost);
  const unlisted = num(table.unlisted);
  if (high === null || unlisted === null) return null;
  const { mods: held, base } = splitKey(key);
  return { cost: (num(keys[base]) ?? unlisted) + held.reduce((n, m) => n + (num(mods[m.replace(/^[LR](?=ALT|CTRL|SHIFT|META)/, "")]) ?? 0), 0), high };
}

export interface Answer {
  name: string;
  kind: AnswerKind;
  state: "unbound" | "hard" | "ok";
  /** The easiest key, shown; null when unbound. */
  key: string | null;
}

const ORDER: Record<Answer["state"], number> = { unbound: 0, hard: 1, ok: 2 };

/** The interrupts and defensives this character knows, the ones to fix first. */
export function answers(spells: Learned[], coach: BindsCoachReport | null): Answer[] {
  const out: Answer[] = [];
  for (const kind of ["interrupt", "defensive"] as const) {
    for (const name of NAMES[kind]) {
      // Every learned rank counts: a key on any of them casts it.
      const ranks = spells.filter((s) => !s.passive && s.name.toLowerCase() === name.toLowerCase());
      if (!ranks.length) continue;
      const keys = ranks.flatMap((s) => [...s.keys, ...s.macroKeys]);
      if (!keys.length) {
        out.push({ name, kind, state: "unbound", key: null });
        continue;
      }
      const costed = keys
        .map((key) => ({ key, c: keyCost(coach, key) }))
        .sort((a, b) => (a.c?.cost ?? 0) - (b.c?.cost ?? 0));
      const easiest = costed[0] as (typeof costed)[number];
      const hard = easiest.c !== null && easiest.c.cost >= easiest.c.high;
      out.push({ name, kind, state: hard ? "hard" : "ok", key: visible(easiest.key) });
    }
  }
  return out.sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export function answerWords(a: Answer): string {
  if (a.state === "unbound") return "no key";
  return a.state === "hard" ? `hard to reach in a fight (${a.key ?? ""})` : `on ${a.key ?? ""}`;
}

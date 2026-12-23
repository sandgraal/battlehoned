/**
 * Your deaths, from the synced `battlehoned log practice` report, set against the
 * spells your synced `battlehoned char spells` report puts on your bars or keys
 * (M28-14). For each death: what you cast in the fight before it, what you
 * tried that did not go off and why (as the game wrote it), the debuffs put
 * on you, what hit last, and the spells on your bars you did not use in it.
 *
 * Honest about what the log proves. It writes no cooldown, range or
 * resource, so a spell neither cast nor tried is said so, never "was available". Your
 * bars are as last synced, not as they were in that fight. An item's use is
 * logged as its effect's spell, so the items you did not use cannot be told
 * apart. Pure functions; a body with no `deaths` list gives no view.
 */

import type { CharSpellsReport, PracticeReport } from "@/generated/reports";

import { arr, num, rec, str } from "./character";
import { visible } from "./safetext";

export interface DeathSpellView {
  name: string;
  casts: number;
  failed: number;
  reasons: string[];
}

export interface DeathView {
  index: number;
  day: string;
  clock: string;
  fightSeconds: number;
  /** What hit last, in words ("a player's melee", "Gray Bear's Bite"), or null when the log shows no hit. */
  killedBy: string | null;
  /** Who hit last, by the unit's kind: the enemy type the log can tell. */
  enemy: "player" | "pet" | "creature" | "environment" | "unknown" | null;
  cast: DeathSpellView[];
  /** Tried and never went off in this fight. */
  tried: DeathSpellView[];
  debuffs: string[];
  /** On your bars or a key and neither cast nor tried in this fight; null when not known (`notUsedWhy`). */
  notUsed: string[] | null;
  /** Why `notUsed` is null: no spells report, or the fight's spells were more than the report keeps. */
  notUsedWhy: "no-spells" | "too-many" | null;
  /** Plain advice from the facts above; each line says what it rests on. */
  advice: string[];
}

export interface DeathsView {
  deaths: DeathView[];
  /** Deaths older than the ones listed. */
  older: number;
  /** Whether the spells on your bars were known (a `char spells` report was synced). */
  bars: boolean;
}

/** A spell's name without a rank suffix, for matching: "Shadow Bolt(Rank 2)" -> "shadow bolt". */
export function bareName(name: string): string {
  return name
    .replace(/\s*\(\s*rank\s+\d+\s*\)\s*$/i, "")
    .trim()
    .toLowerCase();
}

/** The active, learned spells on your bars or bound to a key, by name, in spellbook order. */
export function barSpells(spells: CharSpellsReport | null): string[] | null {
  if (!spells) return null;
  const out = new Map<string, string>();
  for (const raw of arr(spells.spells)) {
    const s = rec(raw);
    const name = str(s.name);
    const type = str(s.type);
    if (!name || s.passive === true || s.off_spec === true) continue;
    if (type !== null && type.toLowerCase() !== "spell") continue;
    if (!arr(s.action_slots).length && !arr(s.keys).length) continue;
    const key = bareName(name);
    if (key && !out.has(key)) out.set(key, visible(name));
  }
  return [...out.values()];
}

function spellsOf(raw: unknown): DeathSpellView[] {
  return arr(raw).flatMap((r) => {
    const s = rec(r);
    const name = str(s.name);
    if (!name) return [];
    return [
      {
        name: visible(name),
        casts: num(s.casts) ?? 0,
        failed: num(s.failed) ?? 0,
        reasons: arr(s.reasons)
          .filter((x): x is string => typeof x === "string")
          .map(visible),
      },
    ];
  });
}

const ENEMY = { player: "player", pet: "pet", npc: "creature", environment: "environment", unknown: "unknown" } as const;

function killedBy(raw: unknown): { words: string | null; enemy: DeathView["enemy"] } {
  if (raw === null || typeof raw !== "object") return { words: null, enemy: null };
  const h = rec(raw);
  const source = str(h.source);
  const enemy = source && source in ENEMY ? ENEMY[source as keyof typeof ENEMY] : "unknown";
  if (enemy === "environment") {
    const kind = str(h.environment);
    return { words: kind ? `the environment (${visible(kind).toLowerCase()})` : "the environment", enemy };
  }
  const name = str(h.name);
  const who =
    name !== null
      ? visible(name)
      : enemy === "player"
        ? "a player"
        : enemy === "pet"
          ? "a player's pet"
          : enemy === "creature"
            ? "a creature"
            : "something";
  const spell = str(h.spell_name);
  const what = h.melee === true ? "melee" : spell ? visible(spell) : "a hit";
  return { words: `${who} (${what})`, enemy };
}

function clockOf(text: string): string {
  return (text.split(" ").pop() ?? "").split(".", 1)[0] ?? "";
}

/** The advice lines for one death: facts first, never a claim the log cannot back. */
export function adviceFor(d: Pick<DeathView, "cast" | "tried" | "debuffs" | "notUsed" | "fightSeconds">): string[] {
  const out: string[] = [];
  const blocked = d.tried.filter((s) => s.reasons.some((r) => /stunned|disoriented|feared|silenced|charmed|asleep/i.test(r)));
  if (blocked.length) {
    out.push(
      `You pressed ${blocked.map((s) => s.name).join(", ")} while you could not act. ` +
        "Look for a spell, item or trinket on your bars that breaks or prevents that, and keep it bound.",
    );
  }
  const moving = d.tried.filter((s) => s.reasons.some((r) => /while moving/i.test(r)));
  if (moving.length) {
    out.push(`${moving.map((s) => s.name).join(", ")} failed because you were moving: an instant spell may fit there.`);
  }
  if (!d.cast.length && !d.tried.length) {
    out.push("You cast nothing in this fight: check that your main spells are on keys you can reach.");
  }
  if (d.notUsed?.length) {
    out.push(
      `${d.notUsed.length} spell${d.notUsed.length === 1 ? "" : "s"} on your bars ${d.notUsed.length === 1 ? "was" : "were"} neither cast nor tried. ` +
        "The log cannot tell whether each was ready or in range then; look for one that would have saved you.",
    );
  }
  return out;
}

export function isDeathsBody(body: Record<string, unknown>): boolean {
  return Array.isArray(body.deaths);
}

export function deathsView(report: PracticeReport | null, spells: CharSpellsReport | null): DeathsView | null {
  const body = rec(report);
  if (!report || !Array.isArray(body.deaths)) return null;
  const bars = barSpells(spells);
  const deaths: DeathView[] = [];
  for (const raw of arr(body.deaths)) {
    const d = rec(raw);
    const index = num(d.index);
    const at = str(d.at);
    if (index === null || !at) continue;
    const all = spellsOf(d.spells);
    const cast = all.filter((s) => s.casts > 0);
    const tried = all.filter((s) => s.casts === 0 && s.failed > 0);
    const used = new Set(all.map((s) => bareName(s.name)));
    // With spells left out of the list, a spell on your bars may be among
    // them, so nothing is said to be unused.
    const partial = (num(d.spells_left_out) ?? 0) > 0;
    const notUsed = bars && !partial ? bars.filter((n) => !used.has(bareName(n))) : null;
    const notUsedWhy: DeathView["notUsedWhy"] = notUsed !== null ? null : bars ? "too-many" : "no-spells";
    const { words, enemy } = killedBy(d.killing_hit);
    const debuffs = arr(d.debuffs)
      .filter((x): x is string => typeof x === "string")
      .map(visible);
    const fightSeconds = num(d.fight_seconds) ?? 0;
    const view = {
      index,
      day: visible(at.split(" ", 1)[0] ?? ""),
      clock: visible(clockOf(at)),
      fightSeconds,
      killedBy: words,
      enemy,
      cast,
      tried,
      debuffs,
      notUsed,
      notUsedWhy,
      advice: [] as string[],
    };
    view.advice = adviceFor(view);
    deaths.push(view);
  }
  deaths.reverse(); // newest first
  return { deaths, older: num(body.deaths_left_out) ?? 0, bars: bars !== null };
}

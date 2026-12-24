/**
 * Advice for the spells, keys and macros pages (M28-07). Pure functions over
 * the synced reports `char spells`, `binds coach` and the macro views. The
 * site knows no game facts: each piece of advice is either a finding a report
 * already holds or one of the rules stated beside it here, which the page
 * states to the player too.
 *
 * Every text shown has been through `visible`; raw names and bodies are used
 * only to match and to build an edit, and an edit is offered only for a macro
 * that is `safe`.
 *
 * No macro syntax is read here: what a macro's lines say, and any new text
 * for them, comes from `macros check`.
 */

import { arr, num, rec, str } from "./character";
import { codePoints, commandWords, spellKeys, type CoachView, type FixView, type MacroView } from "./keybinds";
import { NAME_LIMIT } from "./proposal";
import type { BindsCoachReport, CharSpellsReport, MacrosCheckReport } from "./reports";
import { copySafe, visible } from "./safetext";

const recs = (v: unknown) => arr(v).map(rec);

/** One learned spell of the spellbook. `name` is raw. */
export interface Learned {
  slot: number;
  name: string;
  /** The number in the client's subtext ("Rank 2"), or null. */
  rank: number | null;
  /** The subtext's word before the number ("Rank"), for the same word in a macro. */
  rankWord: string | null;
  passive: boolean;
  keys: string[];
  /** Keys of a macro that casts it where the macro shows another spell; a conditional macro may not always cast it. */
  macroKeys: string[];
  macros: string[];
  actionSlots: number[];
}

export function learnedSpells(report: CharSpellsReport): Learned[] {
  const out: Learned[] = [];
  for (const s of recs(rec(report).spells)) {
    const name = str(s.name);
    // A not-yet-learned or off-spec entry, and a flyout, is no spell of yours.
    if (!name || (str(s.type) !== null && s.type !== "Spell") || s.off_spec === true) continue;
    const m = /^(\D*?)\s*(\d{1,3})$/.exec(str(s.subtext) ?? "");
    out.push({
      slot: num(s.slot) ?? 0,
      name,
      rank: m?.[2] ? Number(m[2]) : null,
      rankWord: m?.[1] || null,
      passive: s.passive === true,
      keys: recs(s.keys)
        .map((k) => str(k.key))
        .filter((k): k is string => k !== null),
      macroKeys: recs(s.macro_keys)
        .map((k) => str(k.key))
        .filter((k): k is string => k !== null),
      macros: recs(s.macro_keys)
        .map((k) => str(k.macro))
        .filter((k): k is string => k !== null),
      actionSlots: arr(s.action_slots)
        .map(num)
        .filter((n): n is number => n !== null),
    });
  }
  return out;
}

/** The highest learned rank of each ranked spell, by name in lower case. */
function highestRanks(spells: Learned[]): Map<string, Learned> {
  const top = new Map<string, Learned>();
  for (const s of spells) {
    if (s.rank === null) continue;
    const at = s.name.toLowerCase();
    if (s.rank > (top.get(at)?.rank ?? 0)) top.set(at, s);
  }
  return top;
}

/** A lower rank on a key or a bar while a higher one is learned. */
export interface OldRank {
  name: string;
  rank: number;
  highest: number;
  where: string;
}

export function oldRanks(spells: Learned[]): OldRank[] {
  const top = highestRanks(spells);
  return spells.flatMap((s) => {
    const best = top.get(s.name.toLowerCase())?.rank ?? null;
    if (s.rank === null || best === null || s.rank >= best || (!s.keys.length && !s.actionSlots.length)) return [];
    const where = s.keys.length
      ? `on ${s.keys.map(visible).join(", ")}`
      : `on action slot ${s.actionSlots.join(", ")}`;
    return [{ name: visible(s.name), rank: s.rank, highest: best, where }];
  });
}

/** The casts of the combat log the coach read, by spell name in lower case. */
function castsByName(coach: BindsCoachReport | null): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of recs(rec(coach).spells)) {
    const name = str(s.spell_name)?.toLowerCase();
    if (name) out.set(name, (out.get(name) ?? 0) + (num(s.casts) ?? 0));
  }
  return out;
}

/**
 * Casts by spell name in the newest combat log, from the coach's own count, or
 * null when there is no log to lean on: none read, or one that looks like
 * another character's.
 */
export function logCasts(coach: BindsCoachReport | null): Map<string, number> | null {
  const log = rec(rec(coach).log);
  const counts = rec(log.counts);
  if (str(log.warning) !== null || !(num(counts.mine) ?? 0)) return null;
  const out = new Map<string, number>();
  for (const s of recs(counts.spells)) {
    const name = str(s.spell_name)?.toLowerCase();
    if (name) out.set(name, (out.get(name) ?? 0) + (num(s.casts) ?? 0));
  }
  return out;
}

/**
 * The fewest of your casts before "bound but not used" says anything: the key
 * coach's own minimum (`never_cast_min_casts`, binds_coach_costs.toml).
 */
export const NEVER_CAST_MIN_CASTS = 200;

/** The casts in a log too short to say what you never use, or null when it is long enough. */
export function tooShortToTell(coach: BindsCoachReport | null, casts: Map<string, number>): number | null {
  const counts = rec(rec(rec(coach).log).counts);
  const mine = num(counts.mine) ?? [...casts.values()].reduce((n, c) => n + c, 0);
  // The report's own flag too: a player may have set a higher minimum than the shipped one.
  return mine < NEVER_CAST_MIN_CASTS || rec(coach).never_cast_withheld === true ? mine : null;
}

/** Spells on a key, macro or bar that the newest combat log never shows you casting. */
export function boundNotCast(spells: Learned[], casts: Map<string, number>): string[] {
  const found = new Set<string>();
  for (const s of spells) {
    if (s.passive || !(s.keys.length || s.macros.length || s.actionSlots.length)) continue;
    if (!casts.get(s.name.toLowerCase())) found.add(visible(s.name));
  }
  return [...found].sort((a, b) => a.localeCompare(b));
}

export interface UnboundSpell {
  name: string;
  /** Casts in the log the coach read; 0 when none, or no log. */
  casts: number;
  /** It sits on an action bar, so it is clicked. */
  onBar: boolean;
}

/** The report's spells that no key reaches, the ones you cast first, then the ones on a bar. */
export function unboundSpells(report: CharSpellsReport, coach: BindsCoachReport | null): UnboundSpell[] {
  const none = new Set(arr(rec(report).no_key).map(num));
  const casts = castsByName(coach);
  const keyed = spellKeys(report);
  return learnedSpells(report)
    .filter((s) => none.has(s.slot) && !keyed.has(s.name.toLowerCase()))
    .map((s) => ({ name: visible(s.name), casts: casts.get(s.name.toLowerCase()) ?? 0, onBar: s.actionSlots.length > 0 }))
    .sort((a, b) => b.casts - a.casts || Number(b.onBar) - Number(a.onBar) || a.name.localeCompare(b.name));
}

/** What each key casts or runs, from the spellbook record's own keys (the client's defaults included). */
export function keyLabels(report: CharSpellsReport | null): Map<string, { kind: "spell" | "macro"; what: string }> {
  const out = new Map<string, { kind: "spell" | "macro"; what: string }>();
  for (const s of recs(rec(report).spells)) {
    const name = str(s.name);
    if (!name) continue;
    // A key on a macro runs the macro, which may name several spells: it keeps the macro's name.
    for (const k of recs(s.macro_keys)) {
      const key = str(k.key);
      const macro = str(k.macro);
      if (key && macro !== null) out.set(key, { kind: "macro", what: `macro ${macro.trim() ? visible(macro) : "(no name)"}` });
    }
    for (const k of recs(s.keys)) {
      const key = str(k.key);
      if (key && k.through_macro !== true) out.set(key, { kind: "spell", what: visible(name) });
    }
  }
  return out;
}

// ─── macros ──────────────────────────────────────────────────────────────────

/** `unsure`: something in it cannot be checked from what is synced. */
export type MacroLevel = "broken" | "better" | "unsure" | "fine" | "unchecked";

export interface MacroProblem {
  words: string;
  detail: string;
}

export interface MacroAdvice {
  level: MacroLevel;
  problems: MacroProblem[];
  /** A whole new text that mends what can be mended mechanically, or null. */
  suggestion: { body: string; words: string } | null;
}

const RULES: Record<string, { level: "broken" | "better"; words: string }> = {
  length: { level: "broken", words: "It is over the 255-character limit." },
  "spell-not-in-spellbook": { level: "broken", words: "It names something your spellbook does not have." },
  "unbalanced-brackets": { level: "broken", words: "A [ or ] has no partner." },
  "unknown-command": { level: "broken", words: "It uses a command the game itself does not have." },
  "showtooltip-not-first": { level: "better", words: "#showtooltip is not on the first line." },
  "duplicate-name": { level: "better", words: "Another macro has the same name." },
  "duplicate-body": { level: "better", words: "Another macro has the same text." },
  "not-on-action-bar": { level: "better", words: "It is on no action bar (a key or another macro may still run it)." },
  "lower-rank": { level: "better", words: "It asks for a lower rank than you know." },
};

/** A macro's whole new text, as `macros check` suggests it. */
export interface Suggested {
  current: string;
  body: string;
  words: string;
}

/** The report's suggested texts by `scope:id`; a report synced before it had them has none. */
export function suggestionsOf(check: MacrosCheckReport | null): Map<string, Suggested> {
  const out = new Map<string, Suggested>();
  for (const s of recs(rec(check).suggestions)) {
    const macro = rec(s.macro);
    const current = str(s.current);
    const body = str(s.body);
    if (current === null || body === null) continue;
    const words = arr(s.changes).filter((c): c is string => typeof c === "string");
    out.set(`${str(macro.scope) ?? ""}:${str(macro.id) ?? ""}`, { current, body, words: visible(words.join("; ")) });
  }
  return out;
}

export function macroAdvice(macro: MacroView, checked: boolean, suggested?: Suggested, petClass = false): MacroAdvice {
  const problems: MacroProblem[] = [];
  let level: MacroLevel = checked ? "fine" : "unchecked";
  const add = (l: "broken" | "better", words: string, detail: string) => {
    // One line per kind of problem; a macro often names the same spell on two lines.
    const same = problems.find((p) => p.words === words);
    if (!same) problems.push({ words, detail });
    else if (!same.detail.includes(detail)) same.detail = `${same.detail} ${detail}`;
    if (l === "broken" || level !== "broken") level = l;
  };
  // A pet's spells are not in the spellbook record, so a name that is not there proves nothing.
  const unsure = (names: string) => {
    const words = `Cannot be checked: your spellbook does not list ${names}. It may be your pet's spell, or one you have not learned.`;
    if (!problems.some((p) => p.words === words)) problems.push({ words, detail: "Pet spells are not in the synced spellbook." });
    if (level === "fine" || level === "unchecked") level = "unsure";
  };
  // The names a spellbook finding quotes go in its one line, each once.
  const missing = new Set<string>();
  for (const f of macro.findings) {
    const name = f.rule === "spell-not-in-spellbook" ? /^'(.+?)'/.exec(f.detail)?.[1] : undefined;
    if (name) missing.add(name);
  }
  for (const f of macro.findings) {
    if (petClass && f.rule === "spell-not-in-spellbook") {
      unsure(missing.size ? [...missing].join(", ") : "a name in it");
      continue;
    }
    const rule = RULES[f.rule];
    const words =
      f.rule === "spell-not-in-spellbook" && missing.size
        ? `Your spellbook does not have ${[...missing].join(", ")}.`
        : f.rule === "not-on-action-bar" && macro.scope === "account"
          ? "It is on none of this character's action bars. It is shared by every character; only this one's bars were checked."
          : (rule?.words ?? f.rule);
    add(rule?.level ?? "better", words, f.detail);
  }

  // Offered only while the macro's text is the one the check read.
  const suggestion =
    suggested && macro.safe && macro.addressable && suggested.current === macro.body && suggested.body !== macro.body
      ? { body: suggested.body, words: suggested.words }
      : null;
  return { level, problems, suggestion };
}

/** The text to paste into the assistant of your choice: one macro, what was found, and what you can cast. */
export function assistantText(
  macro: MacroView,
  advice: MacroAdvice,
  spells: Learned[],
  who: string | null,
): string | null {
  if (macro.body === null || !macro.safe) return null;
  const known = new Map<string, number | null>();
  for (const s of spells) if (!s.passive) known.set(s.name, Math.max(s.rank ?? 0, known.get(s.name) ?? 0) || null);
  return [
    "Review this World of Warcraft macro of mine.",
    who ? `Character: ${who}.` : null,
    "",
    `Macro "${macro.nameShown.trim() || "(no name)"}":`,
    macro.body,
    "",
    advice.problems.length ? `A checker found: ${advice.problems.map((p) => p.words).join(" ")}` : "A checker found nothing.",
    known.size
      ? `Spells in my spellbook: ${[...known].map(([n, r]) => (r ? `${visible(n)} (rank ${r})` : visible(n))).join(", ")}.`
      : null,
    "",
    "Say whether it does anything it should not or could be better. If so, give the whole new macro, at most 255 characters, and say why. Use only spells listed above.",
  ]
    .filter((l): l is string => l !== null)
    .join("\n");
}

export interface MacroIdea {
  name: string;
  nameShown: string;
  body: string;
  casts: number;
}

/**
 * Casts in the log from which a spell counts as one you use often: the coach's
 * own `frequent_min_casts`. Also the fewest before a spell with no key goes
 * under "Fix first" (M31-20): with fewer than 5 it can be an old spell that a
 * new one has replaced, or something you only tried.
 */
export const OFTEN = 5;

/**
 * Rule: when `macros check` finds three or more of your macros sharing one
 * mouseover condition, a spell you cast often that none of your macros names
 * could have the same. Only you know whether it is cast on a target.
 */
export function macroIdeas(
  macros: MacroView[],
  spells: Learned[],
  coach: BindsCoachReport | null,
  check: MacrosCheckReport | null,
): { condition: string; ideas: MacroIdea[] } | null {
  const condition = str(rec(rec(check).mouseover).condition);
  if (!condition || !copySafe(condition)) return null;
  const bodies = macros.map((m) => (m.body ?? "").toLowerCase());
  const casts = castsByName(coach);
  const ideas: MacroIdea[] = [];
  const seen = new Set<string>();
  for (const s of spells) {
    const at = s.name.toLowerCase();
    const n = casts.get(at) ?? 0;
    if (s.passive || seen.has(at) || n < OFTEN || s.macros.length || bodies.some((b) => b.includes(at))) continue;
    seen.add(at);
    let name = s.name;
    while (codePoints(name) > NAME_LIMIT) name = name.slice(0, -1);
    name = name.trim();
    if (!copySafe(s.name) || s.name.includes('"')) continue;
    ideas.push({ name, nameShown: visible(name), body: `#showtooltip ${s.name}\n/cast ${condition} ${s.name}`, casts: n });
  }
  return { condition: visible(condition), ideas: ideas.sort((a, b) => b.casts - a.casts).slice(0, 3) };
}

// ─── fix first ─────────────────────────────────────────────────────────

/** The heading of this list, and every link to it. */
export const FIX_FIRST = "Fix first";

export interface Advice {
  id: string;
  title: string;
  why: string;
  fix: FixView | null;
  /** Where on the page to deal with it, when there is no one-press fix. */
  href: string | null;
}

/**
 * What to deal with first, most useful first: spells you cast often by clicking, spells on a
 * hard key, keys that stop you moving or need two modifiers, broken macros,
 * old ranks on your bars. A spell with no key cast fewer than `OFTEN` times
 * stays in the coach's full list only. The coach's other sections (duplicate keys, keys
 * whose spells the log does not show) stay in its full list: they are not
 * mistakes by themselves.
 */
export function fixFirst(
  coach: CoachView | null,
  macros: { macro: MacroView; advice: MacroAdvice }[],
  ranks: OldRank[],
): Advice[] {
  const out: Advice[] = [];
  // A count the report does not give is not taken for a small one.
  const section = (id: string) =>
    (coach?.sections.find((s) => s.id === id)?.items ?? []).filter(
      (i) => id !== "cast-without-bind" || i.casts == null || i.casts >= OFTEN,
    );
  const from = (id: string, title: (t: string, keys: string[]) => string, why: (detail: string) => string) => {
    for (const item of section(id)) {
      out.push({ id: item.id, title: title(item.title, item.keys), why: why(item.detail), fix: item.fix, href: null });
    }
  };
  from("cast-without-bind", (t) => `${t} has no key`, (d) => `${d}.`);
  from("frequent-on-high-cost", (t, k) => `${t} is hard to reach (${k.join(", ")})`, (d) => `${d}.`);
  from("movement-conflicts", (t) => `${t} stops you moving`, (d) => d);
  from("modifier-overload", (t) => `${t} needs two modifiers at once`, (d) => d);
  const broken = macros.filter((m) => m.advice.level === "broken");
  // Many broken macros are one thing to go through, not a page of them.
  if (broken.length > 2) {
    out.push({
      id: "macros",
      title: `${broken.length} macros may not work`,
      why: "They are listed first under Macros, each with the reason.",
      fix: null,
      href: "#macros",
    });
  }
  for (const { macro, advice } of broken.length > 2 ? [] : broken) {
    out.push({
      id: `macro-${macro.scope}-${macro.id}`,
      title: `Macro ${macro.nameShown.trim() ? `“${macro.nameShown}”` : "(no name)"} may not work`,
      why: advice.problems[0]?.words ?? "",
      fix: null,
      href: "#macros",
    });
  }
  for (const r of ranks) {
    out.push({
      id: `rank-${r.name}-${r.rank}`,
      title: `${r.name} rank ${r.rank} is ${r.where}`,
      why: `You know rank ${r.highest}. Drag the new rank over it in the game, unless you keep the low one on purpose.`,
      fix: null,
      href: null,
    });
  }
  return out;
}

/** A command in words, with what it holds now: "Action Bar 2 … button 1 — Fear". */
export function commandWithContent(command: string, what: string | undefined): string {
  const words = commandWords(command);
  return what && what !== words ? `${words} — ${what}` : words;
}

export interface Death {
  ability: string;
  count: number;
}

/** What killed you most across your synced matches. */
export function killedBy(deaths: { spell: string | null }[]): { total: number; top: Death[] } {
  const counts = new Map<string, number>();
  for (const d of deaths) {
    const ability = d.spell ? visible(d.spell) : "an attack the log did not name";
    counts.set(ability, (counts.get(ability) ?? 0) + 1);
  }
  const top = [...counts].map(([ability, count]) => ({ ability, count }));
  return { total: deaths.length, top: top.sort((a, b) => b.count - a.count || a.ability.localeCompare(b.ability)).slice(0, 5) };
}

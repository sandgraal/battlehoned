/**
 * The character page's mappers (M26-12): each turns one synced report into
 * what a panel draws. Pure functions, unit-tested in
 * tests/unit/character.test.ts; nothing here reads a file or the network.
 *
 * The site never reimplements a parser: every figure here is one the local
 * report already holds, regrouped for the page. Every text a mapper hands a
 * panel has been through `visible` (safetext.ts), so a control or format
 * character in a name, label or note is shown as a code, never applied.
 * The texts a panel copies (the SimulationCraft profile, the loadout) are
 * kept raw beside their shown form, and the Copy button refuses an unsafe one.
 */

import type { Link, NoLink, TwinkSlot, TwinkWorn } from "@/generated/reports";

import type {
  CharGearReport,
  CharHistoryReport,
  CharSimcReport,
  CharSpellsReport,
  CharTwinkReport,
  TalentsCharReport,
} from "./reports";
import { visible, visibleLines } from "./safetext";
import { professionName } from "./skillLines";
import { readTree } from "./talentplan";

// ─── small helpers ───────────────────────────────────────────────────────────

/** A report's nanosecond epoch as ISO 8601, or null. */
export function nsToIso(ns: unknown): string | null {
  if (typeof ns !== "number" || !Number.isFinite(ns) || ns <= 0) return null;
  const when = new Date(Math.floor(ns / 1e6));
  // A damaged or edited record can hold a time no Date reaches (toISOString throws).
  return Number.isNaN(when.getTime()) ? null : when.toISOString();
}

const ICON = /^https:\/\/wow\.zamimg\.com\/images\/wow\/icons\/(?:small|medium|large)\/([a-z0-9_-]{1,96})\.jpg$/i;

/**
 * An icon address from a report, as Wowhead's large (56 px) icon. Only a
 * wow.zamimg.com icon is accepted (the page's CSP allows that host and no
 * other); anything else is null and the slot draws its placeholder.
 */
export function largeIcon(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  const m = ICON.exec(url);
  return m?.[1] ? `https://wow.zamimg.com/images/wow/icons/large/${m[1].toLowerCase()}.jpg` : null;
}

/** An http(s) address or null: a report's link is only ever followed if it is one. */
export function safeUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** A report link's address: a `Link` has one, a `NoLink` says why not. */
export function linkUrl(l: unknown): string | null {
  return safeUrl(rec(l).url);
}

/**
 * Run a mapper on a body that passed `readReport`; a body wrong deeper down
 * than that check looks makes the panel say it could not be read, instead of
 * failing the page.
 */
export function attempt<T>(map: () => T): { ok: true; value: T } | { ok: false } {
  try {
    return { ok: true, value: map() };
  } catch {
    return { ok: false };
  }
}

export type Quality =
  | "poor"
  | "common"
  | "uncommon"
  | "rare"
  | "epic"
  | "legendary"
  | "artifact"
  | "heirloom"
  | "unknown";

const QUALITY_BY_NUMBER: Quality[] = [
  "poor",
  "common",
  "uncommon",
  "rare",
  "epic",
  "legendary",
  "artifact",
  "heirloom",
];

/** The report's quality, as a word ("Uncommon") or the client's number (2). */
export function quality(q: unknown): Quality {
  if (typeof q === "number") return QUALITY_BY_NUMBER[q] ?? "unknown";
  if (typeof q === "string") {
    const w = q.trim().toLowerCase();
    if ((QUALITY_BY_NUMBER as string[]).includes(w)) return w as Quality;
  }
  return "unknown";
}

/** 28.0625 → "28.1"; null → "—". */
export function oneDecimal(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? (Math.round(n * 10) / 10).toFixed(1) : "—";
}

/** A figure as shown: the number, or "—" when the report has none. */
export function dash(n: unknown): string {
  return typeof n === "number" && Number.isFinite(n) ? String(n) : "—";
}

/** "the slot is empty" → "The slot is empty." */
export function sentence(s: string): string {
  const t = s.trim();
  if (!t) return t;
  return t.slice(0, 1).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".");
}

/**
 * A report's notes as a player reads them: the spec's "[verify]" marker is
 * shown once, as "(not yet confirmed)", and dropped after that.
 */
export function playerNotes(notes: unknown): string[] {
  let shown = false;
  return arr(notes).filter((n): n is string => typeof n === "string").map((n) =>
    visible(
      n
        .replace(/\s*\[verify\]/g, () => {
          if (shown) return "";
          shown = true;
          return " (not yet confirmed)";
        })
        .replace(/\s+([,.;)])/g, "$1"),
    ),
  );
}

function words(s: unknown): string {
  return (typeof s === "string" ? s : "").replace(/[_-]+/g, " ").trim();
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// Readers: the mappers read a body through these, so a field of the wrong
// type (a number that is an object, a list that is a string) is read as
// missing and shown as "—", never thrown at the page.

/** A finite number, or null. */
export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A string, or null. */
export function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** A list, or empty. */
export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? (v as unknown[]) : [];
}

/** An object, or empty. */
export function rec(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** A list of objects, each read with `rec`. */
export function recs(v: unknown): Record<string, unknown>[] {
  return arr(v).map(rec);
}

/** A non-empty string from a report, shown through `visible`, or null. */
export function shown(s: unknown): string | null {
  return typeof s === "string" && s !== "" ? visible(s) : null;
}

/** A report link (`Link` or `NoLink`, or anything) read loosely. */
function looseLink(v: unknown): Link | NoLink | null {
  const l = rec(v);
  if (typeof l.link !== "string" || typeof l.site !== "string" || typeof l.site_name !== "string") return null;
  return typeof l.url === "string"
    ? { link: l.link, site: l.site, site_name: l.site_name, label: str(l.label) ?? "", url: l.url }
    : { link: l.link, site: l.site, site_name: l.site_name, label: str(l.label) ?? "", why: str(l.why) ?? "" };
}

// ─── the banner ──────────────────────────────────────────────────────────────

export interface Banner {
  name: string;
  /** The game folder's name, e.g. "Sandgraal-Rizzen". */
  folder: string | null;
  level: number | null;
  /** WARLOCK etc., for the class colour; null when the record lacks it. */
  classToken: string | null;
  className: string | null;
  race: string | null;
  spec: string | null;
  itemLevel: string;
  guild: string | null;
  guildUrl: string | null;
  region: string | null;
  savedAt: string | null;
  /** The gear's own time when the lab-addon kept it from an earlier session; else null. */
  gearKeptAt: string | null;
  line: string;
}

export function banner(gear: CharGearReport): Banner {
  const g = rec(gear);
  const names = rec(g.names);
  const links = rec(g.links);
  const raw =
    str(g.game_name) ||
    [str(g.first_name), str(g.second_name)].filter(Boolean).join(" ") ||
    str(g.folder_name) ||
    str(g.character) ||
    "?";
  const classFile = str(rec(g.identity).class_file);
  const classToken = classFile && /^[A-Za-z]{2,16}$/.test(classFile) ? classFile.toUpperCase() : null;
  const className = shown(names.class_name) ?? (classToken ? titleCase(words(classToken)) : null);
  const race = shown(names.race);
  const specName = shown(names.spec);
  const spec = specName && specName !== className ? specName : null;
  const level = num(g.level);
  const region = str(g.region);
  const parts = [
    level !== null ? `Level ${level}` : null,
    [race, spec, className].filter(Boolean).join(" ") || null,
  ].filter(Boolean);
  return {
    name: visible(raw),
    folder: shown(g.folder_name),
    level,
    classToken,
    className,
    race,
    spec,
    itemLevel: oneDecimal(rec(g.average).equipped),
    guild: shown(links.guild),
    guildUrl: linkUrl(links.guild_link),
    region: region && /^[a-z]{2}$/i.test(region) ? region.toUpperCase() : null,
    savedAt: nsToIso(rec(g.today).saved_ns ?? g.mtime_ns),
    gearKeptAt: g.gear_kept === true ? nsToIso(g.gear_gathered_at_ns) : null,
    line: parts.join(" · "),
  };
}

// ─── the paperdoll ───────────────────────────────────────────────────────────

/** The character window's layout: left column, right column, weapons. */
export const PAPERDOLL = {
  left: [1, 2, 3, 15, 5, 4, 19, 9],
  right: [10, 6, 7, 8, 11, 12, 13, 14],
  bottom: [16, 17, 18],
} as const;

const SLOT_NAMES: Record<number, string> = {
  1: "Head",
  2: "Neck",
  3: "Shoulder",
  4: "Shirt",
  5: "Chest",
  6: "Waist",
  7: "Legs",
  8: "Feet",
  9: "Wrist",
  10: "Hands",
  11: "Finger 1",
  12: "Finger 2",
  13: "Trinket 1",
  14: "Trinket 2",
  15: "Back",
  16: "Main Hand",
  17: "Off Hand",
  18: "Ranged",
  19: "Tabard",
};

function slotName(n: number | null, given: unknown): string {
  return shown(given) ?? (n !== null ? (SLOT_NAMES[n] ?? `Slot ${n}`) : "Slot");
}

export interface DollSlot {
  slot: number;
  slotName: string;
  empty: boolean;
  name: string | null;
  itemId: number | null;
  itemLevel: number | null;
  quality: Quality;
  icon: string | null;
  wowhead: string | null;
  /** From char twink, when it is synced: how much better the best candidate scores. */
  gap: number | null;
}

export interface Paperdoll {
  left: DollSlot[];
  right: DollSlot[];
  bottom: DollSlot[];
  worn: number;
  itemLevel: string;
  iconsAbsent: string | null;
}

/** Each twink slot with a better candidate, and by how much. */
function twinkGaps(twink: CharTwinkReport | null | undefined): Map<number, number> {
  const out = new Map<number, number>();
  if (!twink) return out;
  for (const r of handsRows(twinkView(twink).rows)) {
    if (r.verdict === "upgrade" && r.gap !== null) out.set(r.slot, r.gap);
  }
  return out;
}

export function paperdoll(gear: CharGearReport, twink?: CharTwinkReport | null): Paperdoll {
  const g = rec(gear);
  const slots = recs(g.slots);
  const bySlot = new Map(slots.map((s) => [num(s.slot), s]));
  const icons = new Map(recs(g.item_icons).map((i) => [num(i.slot), i.url]));
  const links = new Map(recs(g.item_links).map((l) => [num(l.slot), linkUrl(l.link)]));
  const emptyNames = new Map(recs(g.empty_slots).map((e) => [num(e.slot), e.slot_name]));
  const gaps = twinkGaps(twink);
  const one = (n: number): DollSlot => {
    const s = bySlot.get(n);
    if (!s) {
      return {
        slot: n,
        slotName: slotName(n, emptyNames.get(n)),
        empty: true,
        name: null,
        itemId: null,
        itemLevel: null,
        quality: "unknown",
        icon: null,
        wowhead: null,
        gap: gaps.get(n) ?? null,
      };
    }
    return {
      slot: n,
      slotName: slotName(n, s.slot_name),
      empty: false,
      name: visible(str(s.name) ?? "?"),
      itemId: num(s.item_id),
      itemLevel: num(s.item_level),
      quality: quality(s.quality),
      icon: largeIcon(icons.get(n)),
      wowhead: links.get(n) ?? null,
      gap: gaps.get(n) ?? null,
    };
  };
  return {
    left: PAPERDOLL.left.map(one),
    right: PAPERDOLL.right.map(one),
    bottom: PAPERDOLL.bottom.map(one),
    worn: slots.length,
    itemLevel: oneDecimal(rec(g.average).equipped),
    iconsAbsent: shown(g.icons_absent),
  };
}

// ─── twink gaps ──────────────────────────────────────────────────────────────

export interface TwinkCandidate {
  itemId: number | null;
  name: string;
  quality: Quality;
  itemLevel: number | null;
  requiredLevel: number | null;
  score: number | null;
  stats: string;
  icon: string | null;
  wowhead: string | null;
  source: string | null;
  worn: boolean;
  /** Stat amounts by the report's stat name. */
  amounts: Record<string, number>;
  /** The kinds of place it comes from (quest, vendor, drop…); empty when unknown. */
  kinds: string[];
  /** False only when the report says it can be traded. */
  binds: boolean;
  /** Only one can be carried or worn (`twink`, "One of a kind"). */
  unique?: boolean;
  /** The group of items of which a limited number can be worn; 0 or absent for none. */
  limitCategory?: number;
  suffixId: number | null;
  twoHand: boolean;
  /** What it adds over everything it replaces (the report's `score_gain`); null when not known. */
  gain?: number | null;
  /** A worn item that needs a level above the bracket's, which counts as nothing. */
  aboveCap?: boolean;
}

/** Why a slot is not compared, in the app's words (`battlehoned char upgrades` says the same). */
export const EFFECT_WORDS = "the worn trinket has no stat these weights count, and effects are not scored, so this list cannot say whether another is better";
export const EFFECTS_TOO = "; effects are not scored";
export const ONE_HAND_WORDS = "you wear a two-handed weapon; an off hand needs a one-handed weapon in the main hand";
export const OFF_HAND_UNSCORED_WORDS = "your off hand is not scored, so what a two-handed weapon would add is not known";

/** Said once wherever the site's own lists are shown: they cannot tell the two sides apart. */
export const OTHER_SIDE_NOTE = "This list cannot tell the two sides apart: some items may come from quests or vendors of the other side.";

export interface TwinkRow {
  slot: number;
  slotName: string;
  worn: TwinkCandidate | null;
  best: TwinkCandidate | null;
  gap: number | null;
  /** "upgrade", "best" (worn is the best listed), or "unknown". */
  verdict: "upgrade" | "best" | "unknown";
  words: string | null;
  candidates: TwinkCandidate[];
  /** No item is a gain here, whatever is chosen: an effect trinket is worn, or a two-handed weapon. */
  blocked?: boolean;
  /** An upgrade the total leaves out, because the other hand's side was chosen. */
  uncounted?: boolean;
  /** No known gain, but a two-handed weapon, listed or not, may be one: the off hand is not scored. */
  twoHandOpen?: boolean;
}

export interface TwinkView {
  bracket: number | null;
  brackets: number[];
  weights: string | null;
  planner: string | null;
  words: string | null;
  rows: TwinkRow[];
  upgrades: number;
  totalGap: number;
  notes: string[];
}

function statLine(stats: unknown): string {
  return visible(
    recs(stats)
      .map((s) => `+${num(s.amount) ?? "?"} ${words(s.name)}`)
      .join(", "),
  );
}

/** A candidate or the worn item (which has no quality of its own). */
/** What is said of an item to get that no place is known for (`twink`'s words). */
export const AUCTION_WORDS = "No vendor, drop or quest is known for it. It can be traded, so try the auction house";
export const UNKNOWN_WORDS = "Where it comes from is not known";

/**
 * A report's source sentence without an addon's name: an app before M31-14
 * says "Not known: the … addon lists no …". Where it looked and found nothing
 * and the item can be traded, the auction house; else only that it is not known.
 */
export function sourceWords(source: string | null, bindsOnPickup: unknown): string | null {
  if (source === null || !source.startsWith("Not known:")) return source;
  const looked = /lists no quest, drop or vendor|does not list this item/.test(source);
  return looked && bindsOnPickup === false ? AUCTION_WORDS : UNKNOWN_WORDS;
}

function candidate(v: unknown, worn = false): TwinkCandidate {
  const c = rec(v);
  return {
    itemId: num(c.item_id),
    name: visible(str(c.name) ?? "?"),
    quality: quality(c.quality),
    itemLevel: num(c.item_level),
    requiredLevel: num(c.required_level),
    score: num(c.score),
    stats: statLine(c.stats),
    icon: largeIcon(c.icon),
    wowhead: safeUrl(c.wowhead),
    source: sourceWords(shown(c.source), c.binds_on_pickup),
    worn: worn || c.worn === true,
    amounts: Object.fromEntries(recs(c.stats).flatMap((x) => (str(x.name) && num(x.amount) !== null ? [[str(x.name) as string, num(x.amount) as number]] : []))),
    kinds: recs(c.sources).flatMap((x) => (str(x.kind) ? [str(x.kind) as string] : [])),
    binds: c.binds_on_pickup !== false,
    // Absent in a report from an app before M31-10: not known, which is not "no".
    ...(questBound(c) ? { unique: true } : typeof c.unique === "boolean" ? { unique: c.unique } : {}),
    ...(num(c.limit_category) ? { limitCategory: num(c.limit_category) as number } : {}),
    suffixId: num(rec(c.suffix).id),
    twoHand: c.two_hand === true,
    gain: num(c.score_gain),
    aboveCap: c.above_cap === true,
  };
}

/** Whether two items cannot be worn together (`twink._conflicts`). */
export function conflicts(
  a: { itemId: number | null; unique?: boolean; limitCategory?: number },
  b: { itemId: number | null; unique?: boolean; limitCategory?: number },
): boolean {
  if (a.limitCategory && a.limitCategory === b.limitCategory) return true;
  return a.itemId !== null && a.itemId === b.itemId && Boolean(a.unique || a.limitCategory);
}

/** The pairs of slots an item of one kind cannot fill twice over. */
export const SLOT_PAIRS: readonly (readonly [number, number])[] = [
  [11, 12],
  [13, 14],
  [16, 17],
];

// ─── one of a kind, shared between a pair of slots ───────────────────────────

/** `twink._gap_words`, word for word. `offHand`: the worn off hand a two-handed `best` is also set against. */
export function gapWords(best: TwinkSlot["candidates"][number] | null, w: TwinkWorn | null, gap: number | null, offHand: TwinkWorn | null): string {
  if (best === null) return "no candidate in the game tables for this slot";
  if (w !== null && w.above_cap) {
    return `the worn item needs a level above this bracket's, so it counts as nothing; the best candidate scores ${best.score}`;
  }
  if (w === null && offHand === null) return `the slot is empty; the best candidate scores ${best.score}`;
  if (gap === null) return "the worn item is not scored, so the gap is not known";
  if (gap <= 0) {
    return offHand !== null
      ? "your main hand and off hand together are as good as any candidate, or better"
      : "the worn item is as good as the best candidate, or better";
  }
  return `the best candidate scores ${gap} more${offHand !== null ? " than your main hand and off hand together" : ""}`;
}

export function verdictOf(best: TwinkSlot["candidates"][number] | null, gap: number | null): TwinkSlot["verdict"] {
  return best === null ? "no_candidates" : gap === null ? "not_scored" : gap > 0 ? "better" : "best";
}

/**
 * It binds when picked up and only quests are known to give it, so it can be
 * had once (`twink.quest_only`). An app from before wrote no such flag.
 */
function questBound(c: unknown): boolean {
  const kinds = recs(rec(c).sources).map((s) => s.kind);
  return rec(c).binds_on_pickup === true && kinds.length > 0 && kinds.every((k) => k === "quest" || k === "quest_item");
}

function keyed(c: TwinkSlot["candidates"][number] | TwinkWorn) {
  return { itemId: c.item_id, unique: (c as { unique?: boolean }).unique === true || questBound(c), limitCategory: c.limit_category };
}

/** `twink._listing`: a slot with its list changed, and the gap that goes with it. */
function listing(s: TwinkSlot, candidates: TwinkSlot["candidates"], offHand: TwinkWorn | null): TwinkSlot {
  const best = candidates[0] ?? null;
  let { gap, gap_words: words } = s;
  if (words !== OFF_HAND_UNSCORED_WORDS && words !== ONE_HAND_WORDS && words !== EFFECT_WORDS) {
    gap = best?.score_gain ?? null;
    const both = s.slot === 16 && best?.two_hand ? offHand : null;
    words = gapWords(best, s.worn, gap, both);
    if (best !== null && s.gap_words.endsWith(EFFECTS_TOO)) words += EFFECTS_TOO;
  }
  return { ...s, candidates, gap, gap_words: words, verdict: verdictOf(best, gap) };
}

/**
 * `twink._cut`: the first `top`, and behind two-handers only, the one-hander
 * that with an off hand it can be worn with adds more than the first.
 */
function cut(s: TwinkSlot, top: number, offs: TwinkSlot["candidates"]): TwinkSlot["candidates"] {
  const first = s.candidates.slice(0, top);
  const two = first[0]?.score_gain;
  if (s.slot !== 16 || offs.length === 0 || typeof two !== "number" || !first.every((c) => c.two_hand)) return first;
  const { one, total } = bestPair(s.candidates.filter((c) => !c.two_hand).map(asItem), offs.map(asItem), false);
  if (one && total > two && !first.includes(one.raw)) first.push(one.raw);
  return first;
}

/** A listed item of a report as `bestPair` reads it. */
function asItem(c: TwinkSlot["candidates"][number]) {
  return { ...keyed(c), twoHand: c.two_hand, gain: c.score_gain, raw: c };
}

/** `twink._share_hands`: each hand's list loses what cannot go with the other side of the choice that adds the most. */
function shareHands(bySlot: Map<number, TwinkSlot>, offHand: TwinkWorn | null): void {
  const main = bySlot.get(16);
  const off = bySlot.get(17);
  const first = main?.candidates[0];
  const top = off?.candidates[0];
  if (!main || !off || !first || !top || first.two_hand || !conflicts(keyed(first), keyed(top))) return;
  const { one, other } = bestPair(main.candidates.filter((c) => !c.two_hand).map(asItem), off.candidates.map(asItem), main.worn !== null);
  if (other) bySlot.set(16, listing(main, main.candidates.filter((c) => !conflicts(keyed(c), keyed(other.raw))), offHand));
  if (one) bySlot.set(17, listing(off, off.candidates.filter((c) => !conflicts(keyed(c), keyed(one.raw))), offHand));
}

/**
 * `twink._share_pairs`: a one-of-a-kind item is listed for one slot of a pair,
 * the one it adds more to, and each list is cut to `top`. A slot nothing
 * changes is returned as it is.
 */
export function sharePairs(slots: TwinkSlot[], offHand: TwinkWorn | null, top: number): TwinkSlot[] {
  const bySlot = new Map(slots.map((s) => [s.slot, s]));
  for (const [first, second] of SLOT_PAIRS) {
    for (const [n, partner] of [[first, second], [second, first]] as const) {
      const s = bySlot.get(n);
      const worn = bySlot.get(partner)?.worn;
      if (!s || !worn) continue;
      const left = s.candidates.filter((c) => !conflicts(keyed(c), keyed(worn)));
      if (left.length !== s.candidates.length) bySlot.set(n, listing(s, left, offHand));
    }
    if (first === 16) shareHands(bySlot, offHand);
    let a = bySlot.get(first);
    let b = bySlot.get(second);
    while (a?.candidates[0] && b?.candidates[0] && !a.candidates[0].two_hand && conflicts(keyed(a.candidates[0]), keyed(b.candidates[0]))) {
      const [winner, loser]: [TwinkSlot, TwinkSlot] = (a.gap ?? -Infinity) >= (b.gap ?? -Infinity) ? [a, b] : [b, a];
      const taken = keyed(winner.candidates[0] as TwinkSlot["candidates"][number]);
      bySlot.set(loser.slot, listing(loser, loser.candidates.filter((c) => !conflicts(keyed(c), taken)), offHand));
      a = bySlot.get(first);
      b = bySlot.get(second);
    }
  }
  const off = bySlot.get(17);
  const offs = off?.verdict === "better" ? off.candidates.slice(0, top) : [];
  return slots.map((x) => {
    const s = bySlot.get(x.slot) ?? x;
    const listed = cut(s, top, offs);
    return listed.length === s.candidates.length ? s : listing(s, listed, offHand);
  });
}

/**
 * A synced report with its pairs shared: an app's report from before the app
 * shared them can name a quest's one reward for both fingers.
 */
export function shareReport(report: CharTwinkReport): CharTwinkReport {
  const slots = recs(rec(rec(report).twink).slots);
  if (slots.length === 0 || !slots.every((s) => Array.isArray(s.candidates))) return report;
  const list = slots as unknown as TwinkSlot[];
  const off = list.find((s) => s.slot === 17)?.worn ?? null;
  const shared = sharePairs(list, off !== null && !off.above_cap ? off : null, Infinity);
  if (shared.every((s, i) => s === list[i])) return report;
  return { ...report, twink: { ...report.twink, slots: shared } };
}

// ─── one side of the hands, as the rows say it ───────────────────────────────

/** Where the steps choose one side of the hands, what the rows say of the other. */
export const pairWords = (two: string, one: string) => `${two} is the best on its own, but ${one} with an off hand adds more.`;
export const OFF_LEFT_WORDS = "Not counted: a two-handed weapon in the main hand adds more.";
export const MAIN_LEFT_WORDS = "Not counted: your off hand upgrade adds more than this two-handed weapon.";
export const keepWords = (one: string, two: string) => `With your off hand as it is, ${one} adds more than ${two}.`;
export const keepLeftWords = (one: string) => `Not counted: ${one} with your off hand as it is adds more.`;
export const offPairWords = (best: string, one: string, off: string) => `${best} cannot be worn with ${one}, so ${off} is named here.`;

/**
 * The two-hander a main hand's one-handed best stands over because the off hand
 * keeps what is worn: listed, of a higher score, with no off-hand upgrade
 * (`twink.hands_notes`); else null.
 */
export function keptOver(main: TwinkRow | undefined, off: TwinkRow | undefined): TwinkCandidate | null {
  const best = main?.best;
  if (main?.verdict !== "upgrade" || !best || best.twoHand || !off?.worn || off.verdict === "upgrade") return null;
  const higher = main.candidates.filter((c) => c.twoHand && typeof c.gain === "number" && (c.score ?? 0) > (best.score ?? 0));
  return higher.sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0] ?? null;
}

function keptRows(rows: TwinkRow[]): TwinkRow[] {
  const main = rows.find((r) => r.slot === 16);
  const two = keptOver(main, rows.find((r) => r.slot === 17));
  if (!two || !main?.best) return rows;
  const words = keepWords(main.best.name, two.name);
  return rows.map((r) => (r === main ? { ...r, words } : r));
}

/**
 * The rows with the hands as the total counts them (`handsOf`), so that the
 * gaps a player adds up are the total: the main hand names the chosen
 * one-hander, and a hand that is not counted shows no gap and says why.
 */
export function handsRows(rows: TwinkRow[]): TwinkRow[] {
  const upgrade = (slot: number) => rows.find((r) => r.slot === slot && r.verdict === "upgrade" && r.gap !== null);
  const main = upgrade(16);
  const off = upgrade(17);
  const counted = (r: TwinkRow | undefined): UpgradeSlot | undefined =>
    r && { slot: r.slot, gap: r.gap ?? 0, best: r.best, candidates: r.candidates, empty: r.worn === null };
  const hands = handsOf(counted(main), counted(off));
  if (!hands || !main || !off) return keptRows(rows);
  const swap = (next: TwinkRow) => rows.map((r) => (r.slot === next.slot ? next : r));
  if (hands.dropOff) return swap({ ...off, gap: null, uncounted: true, words: OFF_LEFT_WORDS });
  const one = hands.oneHand === null ? undefined : main.candidates[hands.oneHand];
  if (!one || typeof one.gain !== "number") return swap({ ...main, gap: null, uncounted: true, words: MAIN_LEFT_WORDS });
  const named = swap({
    ...main,
    best: one,
    candidates: [one, ...main.candidates.filter((c) => c !== one)],
    gap: one.gain,
    words: pairWords(main.best?.name ?? "The two-handed weapon", one.name),
  });
  if (hands.offHand === null) {
    const two = main.best?.name ?? "the two-handed weapon";
    return named.map((r) =>
      r.slot === 16 ? { ...r, words: keepWords(one.name, two) } : r.slot === 17 ? { ...off, gap: null, uncounted: true, words: keepLeftWords(one.name) } : r,
    );
  }
  const other = off.candidates[hands.offHand];
  const gain = other?.gain;
  if (hands.offHand === 0 || !other || typeof gain !== "number") return named;
  return named.map((r) =>
    r.slot !== 17
      ? r
      : {
          ...off,
          best: other,
          candidates: [other, ...off.candidates.filter((c) => c !== other)],
          gap: gain,
          words: offPairWords(off.best?.name ?? "The best off hand", one.name, other.name),
        },
  );
}

/** What the hands need of a listed item. */
export interface UpgradeItem {
  twoHand: boolean;
  gain?: number | null;
  itemId?: number | null;
  unique?: boolean;
  limitCategory?: number;
}

/** What `upgradeTotals` needs of a slot with an upgrade. */
export interface UpgradeSlot {
  slot: number;
  gap: number;
  best: { twoHand: boolean } | null;
  candidates: readonly UpgradeItem[];
  /** Nothing is worn in the slot. */
  empty?: boolean;
}

/** Which of the two hands' upgrades count together (`twink._hands`). */
export interface Hands {
  /** The two-hander is the choice, so the off hand's upgrade is left out. */
  dropOff: boolean;
  /** The one-hander that takes the two-hander's place: its place among the
   *  main hand's candidates, or null. */
  oneHand: number | null;
  /** The off-hand item that goes with it: its place among the off hand's
   *  candidates (0 is the best listed), or null for the off hand as it is. */
  offHand: number | null;
}

const gainOf = (c: UpgradeItem | null): number => c?.gain ?? 0;

/**
 * `twink._best_pair`: a new one-hander with a new off hand it can be worn with,
 * or with the off hand as it is (null); and, with `keep` (a weapon is worn),
 * the worn one-hander (null) with a new off hand. The first listed wins a tie.
 */
export function bestPair<T extends UpgradeItem>(ones: readonly T[], offs: readonly T[], keep: boolean): { one: T | null; other: T | null; total: number } {
  const gaining = (list: readonly T[]): (T | null)[] => list.filter((c) => gainOf(c) > 0);
  const left = gaining(ones);
  if (keep) left.push(null);
  const right = [...gaining(offs), null];
  let best: { one: T | null; other: T | null; total: number } = { one: null, other: null, total: 0 };
  const key = (c: UpgradeItem) => ({ ...c, itemId: c.itemId ?? null });
  for (const one of left) {
    for (const other of right) {
      if (one && other && conflicts(key(one), key(other))) continue;
      const total = gainOf(one) + gainOf(other);
      if (total > best.total) best = { one, other, total };
    }
  }
  return best;
}

/**
 * Whether the two hands' upgrades cannot both be had, and if so which of three
 * the total counts (`twink._hands`): the two-hander; a one-hander with a new
 * off hand it can be worn with; or a one-hander with the off hand as it is.
 * The largest gain wins, the two-hander on a tie.
 */
export function handsOf(main: UpgradeSlot | undefined, off: UpgradeSlot | undefined): Hands | null {
  if (!main?.best?.twoHand || !off) return null;
  const placed = (list: readonly UpgradeItem[]) => list.map((c, i) => ({ ...c, i }));
  const ones = placed(main.candidates).filter((c) => !c.twoHand);
  let offs = placed(off.candidates);
  if (!offs.some((c) => gainOf(c) > 0)) offs = [{ twoHand: false, gain: off.gap, i: 0 }];
  const best = bestPair(ones, offs, main.empty !== true);
  if (main.gap >= best.total) return { dropOff: true, oneHand: null, offHand: 0 };
  return { dropOff: false, oneHand: best.one?.i ?? null, offHand: best.other?.i ?? null };
}

/**
 * How many slots can do better, and by how much in all, counting only what can
 * be worn together (`handsOf`).
 */
export function upgradeTotals(upgrades: readonly UpgradeSlot[]): { upgrades: number; totalGap: number } {
  let count = upgrades.length;
  let total = upgrades.reduce((n, u) => n + u.gap, 0);
  const main = upgrades.find((u) => u.slot === 16);
  const off = upgrades.find((u) => u.slot === 17);
  const hands = handsOf(main, off);
  if (hands && main && off) {
    if (hands.dropOff) {
      total -= off.gap;
      count -= 1;
    } else {
      const gain = hands.oneHand === null ? 0 : (main.candidates[hands.oneHand]?.gain ?? 0);
      total += gain - main.gap;
      total += (hands.offHand === null ? 0 : (off.candidates[hands.offHand]?.gain ?? off.gap)) - off.gap;
      if (hands.offHand === null) count -= 1;
      if (hands.oneHand === null) count -= 1;
    }
  }
  return { upgrades: count, totalGap: Math.round(total * 100) / 100 };
}

/**
 * A slot where nothing listed is a gain, read from the report's own figures, so
 * a report worded otherwise (an older app's) is read the same: the app's
 * sentence for why, or null.
 *
 * A trinket: the worn one is usable and scores 0 or less. An off hand: no
 * candidate has a gain though the worn item is empty or scored. An app before
 * 0.8.1 gives such an off hand a gain while a two-handed weapon is worn, and
 * its report does not say the worn weapon takes both hands: that cannot be
 * told, and nothing is guessed.
 */
function structurallyBlocked(slot: number, s: Record<string, unknown>): string | null {
  const candidates = recs(s.candidates);
  if (candidates.length === 0) return null;
  const worn = s.worn === null || s.worn === undefined ? null : rec(s.worn);
  if ((slot === 13 || slot === 14) && worn && worn.above_cap !== true) {
    const score = num(worn.score);
    if (score !== null && score <= 0) return EFFECT_WORDS;
  }
  if (slot === 17 && (!worn || num(worn.score) !== null) && candidates.every((c) => c.score_gain === null)) {
    return ONE_HAND_WORDS;
  }
  return null;
}

export function twinkView(report: CharTwinkReport): TwinkView {
  const t = rec(rec(shareReport(report)).twink);
  const rows = recs(t.slots)
    .filter((s) => num(s.slot) !== null)
    .sort((a, b) => (num(a.slot) ?? 0) - (num(b.slot) ?? 0))
    .map((s): TwinkRow => {
      const slot = num(s.slot) ?? 0;
      const candidates = arr(s.candidates).map((c) => candidate(c));
      const best = candidates[0] ?? null;
      const gap = num(s.gap);
      const why = structurallyBlocked(slot, s);
      // The app's sentence is the second signal.
      const blocked = why !== null || s.gap_words === EFFECT_WORDS || s.gap_words === ONE_HAND_WORDS;
      const better = !blocked && s.verdict === "better" && gap !== null && gap > 0;
      // The report's verdict decides (M26-10 review): "best" means no listed
      // item scores more than the worn one, whether or not the worn item is
      // itself the first candidate.
      const verdict = better ? "upgrade" : !blocked && s.verdict === "best" ? "best" : "unknown";
      const worn = s.worn === null || s.worn === undefined ? null : candidate(s.worn, true);
      // The worn item has no quality of its own; it is the candidate it matches, if listed.
      const match = worn?.itemId !== null && worn !== null ? candidates.find((c) => c.itemId === worn.itemId) : undefined;
      return {
        slot,
        slotName: slotName(slot, s.slot_name),
        worn: worn && match ? { ...worn, quality: match.quality } : worn,
        best,
        gap: better ? gap : null,
        verdict,
        words: why ?? shown(s.gap_words),
        candidates,
        blocked,
        // The app's sentence, or its figures: not compared though the first item's gain is known.
        twoHandOpen:
          s.gap_words === OFF_HAND_UNSCORED_WORDS ||
          (slot === 16 && s.verdict === "not_scored" && (best?.gain ?? 1) <= 0),
      };
    });
  const upgrades = rows.filter((r) => r.verdict === "upgrade");
  return {
    bracket: num(t.bracket),
    brackets: arr(t.brackets).map(num).filter((n): n is number => n !== null),
    weights: shown(t.weights_name),
    planner: safeUrl(t.planner),
    words: shown(t.words),
    rows,
    ...upgradeTotals(upgrades.map((r) => ({ ...r, gap: r.gap ?? 0, empty: r.worn === null }))),
    notes: playerNotes(t.notes),
  };
}

// ─── talents ─────────────────────────────────────────────────────────────────

export interface TalentCell {
  id: number;
  name: string;
  rank: number | null;
  maxRank: number | null;
  row: number;
  col: number;
  spellId: number | null;
  requires: string[];
}

export interface TalentTreeView {
  label: string;
  spent: number | null;
  columns: number;
  rows: number;
  cells: TalentCell[];
}

export interface TalentsView {
  trees: TalentTreeView[];
  spent: number | null;
  pool: number | null;
  /** All the points the character had at its last save, spent and unspent; null when not sent. */
  held: number | null;
  /** The loadout as the game exported it: copied as is, when it is copy-safe. */
  loadout: string | null;
  /** The loadout as shown. */
  loadoutShown: string | null;
  loadoutWords: string | null;
  missing: string[];
  remarks: string[];
  link: string | null;
  /** Why no tree is drawn, or null when one is. */
  noTree: "tables" | "not-recorded" | "not-in-data" | "unsaid" | null;
}

/**
 * The talent trees as grids. A node's column is its place among its tree's
 * distinct x positions; its row is the report's row.
 */
export function talentsView(report: TalentsCharReport | null, gear?: CharGearReport | null): TalentsView {
  const gt = rec(rec(gear).talents);
  const link = linkUrl(gt.link);
  if (!report) {
    return {
      trees: [],
      spent: null,
      pool: null,
      held: null,
      loadout: null,
      loadoutShown: null,
      loadoutWords: null,
      missing: [],
      noTree: "unsaid",
      remarks: [],
      link,
    };
  }
  const r = rec(report);
  const tree = rec(r.tree);
  const plan = rec(r.plan);
  const nodes = recs(tree.nodes).filter((n) => num(n.id) !== null);
  const rankOf = new Map(recs(plan.nodes).map((n) => [num(n.node), num(n.rank)]));
  const nameOf = new Map(nodes.map((n) => [num(n.id), str(n.name) ?? str(rec(arr(n.entries)[0]).name) ?? "?"]));
  const spentOf = new Map(recs(plan.classic_points).map((c) => [str(c.label), num(c.spent)]));
  const trees: TalentTreeView[] = recs(tree.classic_trees).map((ct) => {
    const label = str(ct.label) ?? "?";
    const mine = nodes.filter((n) => n.classic === label);
    const xs = [...new Set(mine.map((n) => num(n.pos_x) ?? 0))].sort((a, b) => a - b);
    const cells = mine.map((n): TalentCell => {
      const entry = rec(arr(n.entries)[0]);
      const id = num(n.id) ?? 0;
      return {
        id,
        name: visible(str(n.name) ?? str(entry.name) ?? "?"),
        rank: rankOf.has(id) ? (rankOf.get(id) ?? null) : 0,
        maxRank: num(entry.max_ranks),
        row: Math.max(1, Math.min(30, Math.round(num(n.row) ?? 1))),
        col: xs.indexOf(num(n.pos_x) ?? 0) + 1,
        spellId: num(entry.spell_id),
        // `after` holds the nodes an edge leads from: the prerequisites (`before` is what this node opens).
        requires: arr(n.after).map((b) => visible(nameOf.get(num(b)) ?? String(num(b) ?? "?"))),
      };
    });
    const summed = cells.reduce((n, c) => n + (c.rank ?? 0), 0);
    return {
      label: titleCase(visible(label)),
      spent: spentOf.has(label) ? (spentOf.get(label) ?? null) : summed,
      columns: Math.max(1, xs.length),
      rows: Math.max(1, ...cells.map((c) => c.row)),
      cells: cells.sort((a, b) => a.row - b.row || a.col - b.col),
    };
  });
  const loadout = str(r.loadout);
  return {
    trees,
    // With no plan checked (no talent tables), the points are unknown, not zero.
    spent:
      r.plan === null || r.plan === undefined
        ? trees.length
          ? trees.reduce((n, t) => n + (t.spent ?? 0), 0)
          : null
        : num(plan.spent),
    // The planner's own test of "there is a tree": one with nodes and no
    // side-by-side trees is drawn there, so nothing is missing.
    noTree: trees.length || readTree(report) ? null : noTreeReason(r),
    pool: num(plan.pool),
    held: num(plan.points_held),
    loadout,
    loadoutShown: shown(loadout),
    loadoutWords: shown(r.loadout_words),
    missing: arr(r.tables_missing).filter((x): x is string => typeof x === "string").map(visible),
    remarks: playerNotes(r.remarks),
    link,
  };
}

/** The spell name table: without it the tree is still read, only unnamed. */
const TALENT_NAMES_TABLE = "SpellName";

/** Why a report holds no tree, as far as it says. */
function noTreeReason(r: Record<string, unknown>): TalentsView["noTree"] {
  if (str(r.absent) !== null) return "not-recorded";
  if (arr(r.tables_missing).some((t) => typeof t === "string" && t !== TALENT_NAMES_TABLE)) return "tables";
  return num(r.tree_id) !== null ? "not-in-data" : "unsaid";
}

// ─── spells ──────────────────────────────────────────────────────────────────

export type SpellFilter = "all" | "key" | "no-key";

export interface SpellCard {
  slot: number;
  name: string;
  subtext: string | null;
  passive: boolean;
  icon: string | null;
  wowhead: string | null;
  keys: string[];
  /** Has neither a key of its own nor a macro that casts it, and is not passive. */
  noKey: boolean;
  viaMacro: boolean;
  how: string;
}

export interface SpellTab {
  index: number;
  label: string;
  spells: SpellCard[];
}

export interface SpellsView {
  tabs: SpellTab[];
  total: number;
  withKey: number;
  noKey: number;
  viaMacro: number;
  absent: string | null;
}

function keyText(v: unknown): string {
  return visible(str(rec(v).key) ?? "?");
}

export function spellsView(report: CharSpellsReport, filter: SpellFilter = "all"): SpellsView {
  const r = rec(report);
  const noKeySet = new Set(arr(r.no_key).map(num));
  const macroSet = new Set(arr(r.may_be_via_macro).map(num));
  const cards = recs(r.spells).map((s): SpellCard & { skillLine: number | null } => {
    const slot = num(s.slot) ?? 0;
    const keys = arr(s.keys);
    const macroKeys = arr(s.macro_keys);
    const actionSlots = arr(s.action_slots).map(num).filter((n): n is number => n !== null);
    const noKey = noKeySet.has(slot);
    const viaMacro = macroSet.has(slot) || macroKeys.length > 0;
    const passive = s.passive === true;
    let how: string;
    if (passive) how = "Passive";
    else if (keys.length) how = `Keys: ${keys.map(keyText).join(", ")}`;
    else if (macroKeys.length) how = `By macro: ${macroKeys.map((k) => `${keyText(k)} (${visible(str(rec(k).macro) ?? "?")})`).join(", ")}`;
    else if (viaMacro) how = "No key of its own; a macro may cast it";
    else if (s.rank_has_key === true) how = "No key; another rank has one";
    else if (noKey && actionSlots.length) how = `On action slot ${actionSlots.join(", ")}, no key`;
    else how = "No key";
    return {
      slot,
      skillLine: num(s.skill_line),
      name: visible(str(s.name) ?? `Spell ${num(s.spell_id) ?? slot}`),
      subtext: shown(s.subtext),
      passive,
      icon: largeIcon(s.icon),
      wowhead: linkUrl(s.link),
      keys: [...keys.map(keyText), ...macroKeys.map(keyText)],
      noKey,
      viaMacro,
      how,
    };
  });
  const keep = (c: SpellCard): boolean =>
    filter === "all" ? true : filter === "key" ? c.keys.length > 0 : c.noKey;
  // The generated type leaves a spellbook line opaque; read what the page needs.
  const lines = recs(r.skill_lines)
    .filter((l) => num(l.index) !== null && l.hidden !== true)
    .map((l) => num(l.index) ?? 0);
  const tabs = lines
    .map((index) => ({
      index,
      label: `Tab ${index}`,
      spells: cards.filter((c) => c.skillLine === index && keep(c)),
    }))
    .filter((t) => t.spells.length > 0);
  return {
    tabs,
    total: cards.length,
    withKey: cards.filter((c) => c.keys.length > 0).length,
    noKey: cards.filter((c) => c.noKey).length,
    viaMacro: arr(r.may_be_via_macro).length,
    absent: shown(r.absent) ?? shown(r.keys_absent),
  };
}

// ─── Today and the note ──────────────────────────────────────────────────────

export interface BagsView {
  free: number | null;
  slots: number | null;
  /** "in general bags" or "in all bags, profession bags included". */
  scope: string;
  nearlyFull: boolean;
}

export interface TodayView {
  savedAt: string | null;
  professions: { line: number | null; name: string; rank: number | null; max: number | null; pct: number; toCap: number | null }[];
  professionsAbsent: string | null;
  bags: BagsView | null;
  bagsAbsent: string | null;
  note: string | null;
  noteSavedAt: string | null;
  absent: string[];
}

export function todayView(gear: CharGearReport): TodayView {
  const g = rec(gear);
  if (g.today === null || typeof g.today !== "object") {
    return {
      savedAt: null,
      professions: [],
      professionsAbsent: null,
      bags: null,
      bagsAbsent: null,
      note: null,
      noteSavedAt: null,
      absent: [],
    };
  }
  const t = rec(g.today);
  const hasBags = typeof t.bags === "object" && t.bags !== null && !Array.isArray(t.bags);
  const b = rec(t.bags);
  const gSlots = num(b.general_slots);
  const gFree = num(b.general_free);
  const general = b.general_only === true && gSlots !== null && gFree !== null;
  const note = rec(t.note);
  return {
    savedAt: nsToIso(t.saved_ns),
    professions: recs(t.professions).map((p) => {
      const rank = num(p.rank);
      const max = num(p.max_rank);
      const line = num(p.skill_line);
      return {
        line,
        name: professionName(str(p.name), line),
        rank,
        max,
        pct: rank !== null && max !== null && max > 0 ? Math.max(0, Math.min(100, Math.round((rank / max) * 100))) : 0,
        toCap: num(p.to_cap),
      };
    }),
    professionsAbsent: shown(t.professions_absent),
    bags: hasBags
      ? {
          free: general ? gFree : num(b.free),
          slots: general ? gSlots : num(b.slots),
          scope: general ? "in general bags" : "in all bags, profession bags included",
          nearlyFull: b.nearly_full === true,
        }
      : null,
    bagsAbsent: hasBags ? null : shown(t.bags_absent),
    note: shown(note.text),
    noteSavedAt: str(note.saved_at),
    absent: [shown(t.rested_absent)].filter((x): x is string => x !== null),
  };
}

// ─── SimulationCraft ─────────────────────────────────────────────────────────

export interface SimcView {
  /** The profile as written: what Copy puts on the clipboard, when copy-safe. */
  text: string;
  /** The profile as shown, every unsafe character but the line feeds as a code. */
  shownText: string;
  recordBuild: string | null;
  leftOut: string[];
  note: string | null;
}

export function simcView(report: CharSimcReport): SimcView {
  const p = rec(rec(report).profile);
  const text = str(p.text) ?? "";
  return {
    text,
    shownText: visibleLines(text),
    recordBuild: shown(p.record_build),
    leftOut: recs(p.left_out).map((l) => `${visible(str(l.what) ?? "?")}: ${visible(str(l.why) ?? "?")}`),
    note: shown(p.note),
  };
}

// ─── links ───────────────────────────────────────────────────────────────────

export interface SiteButton {
  key: string;
  label: string;
  site: string;
  siteName: string;
  url: string;
  group: "profiles" | "tools";
}

function siteKey(site: unknown): string {
  return typeof site === "string" && /^[a-z0-9_-]{1,32}$/.test(site) ? site : "other";
}

export function siteButtons(gear: CharGearReport, twink?: CharTwinkReport | null): SiteButton[] {
  const g = rec(gear);
  const out: SiteButton[] = [];
  const add = (v: unknown, group: SiteButton["group"], label?: string) => {
    const l = looseLink(v);
    const url = linkUrl(v);
    if (!l || !url) return;
    out.push({
      key: `${group}:${l.link}:${out.length}`,
      label: label ?? visible(l.label),
      site: siteKey(l.site),
      siteName: visible(l.site_name),
      url,
      group,
    });
  };
  for (const p of arr(rec(g.links).profiles)) add(p, "profiles");
  for (const s of recs(g.saved_links)) {
    const url = safeUrl(s.url);
    if (url) {
      out.push({
        key: `saved:${out.length}`,
        label: visible(str(s.label) || str(s.site_name) || "Link"),
        site: siteKey(s.site),
        siteName: visible(str(s.site_name) ?? "Link"),
        url,
        group: "profiles",
      });
    }
  }
  const dressing = safeUrl(rec(g.dressing).url);
  if (dressing) {
    out.push({
      key: "tools:dressing",
      label: "See it dressed",
      site: "wowhead",
      siteName: "Wowhead",
      url: dressing,
      group: "tools",
    });
  }
  add(g.purist, "tools", "See my look");
  add(rec(g.talents).link, "tools");
  const tw = rec(rec(twink).twink);
  const planner = safeUrl(tw.planner);
  if (planner) {
    const bracket = num(tw.bracket);
    out.push({
      key: "tools:planner",
      label: bracket !== null ? `Level ${bracket} planner (outside site)` : "Gear planner (outside site)",
      site: "forevertwinking",
      siteName: "ForeverTwinking",
      url: planner,
      group: "tools",
    });
  }
  return out;
}

// ─── the timeline ────────────────────────────────────────────────────────────

export interface TimelineChange {
  kind: "gear" | "profession" | "talents" | "spec";
  text: string;
  icon: string | null;
}

export interface TimelineEntry {
  savedAt: string;
  level: number | null;
  itemLevel: string;
  live: boolean;
  first: boolean;
  changes: TimelineChange[];
  levelGain: number | null;
}

export interface TimelineView {
  /** Newest first. */
  entries: TimelineEntry[];
  /** Oldest first, for the chart. */
  points: { savedAt: string; level: number | null; itemLevel: number | null }[];
  levelFrom: number | null;
  levelTo: number | null;
  itemLevelFrom: string;
  itemLevelTo: string;
}

export function timelineView(history: CharHistoryReport): TimelineView {
  const h = rec(history);
  const icons = new Map(recs(h.item_icons).map((i) => [num(i.item_id), i.url]));
  const rows = recs(h.rows)
    .filter((r) => num(r.saved_at_ns) !== null)
    .sort((a, b) => (num(a.saved_at_ns) ?? 0) - (num(b.saved_at_ns) ?? 0));
  const entries = rows.map((r, i): TimelineEntry => {
    const prevLevel = i > 0 ? num(rows[i - 1]?.level) : null;
    const level = num(r.level);
    const changes: TimelineChange[] = [];
    const specFrom = shown(r.spec_changed_from_name);
    if (specFrom) changes.push({ kind: "spec", text: `Spec from ${specFrom}`, icon: null });
    for (const g of recs(r.gear_changes)) {
      const before = g.before === null || g.before === undefined ? null : rec(g.before);
      const after = g.after === null || g.after === undefined ? null : rec(g.after);
      if (!after && !before) continue;
      // Every change the report lists is kept, as the local Timeline keeps it:
      // the report already leaves out a slot whose item instance is the same
      // (charhistory's instance_differs), so a listed same-item change is an
      // enchant, gems, bonus ids or item level gained.
      const slot = slotName(num(g.slot), g.slot_name);
      const ilvl = after ? num(after.item_level) : null;
      const name = after ? visible(str(after.name) || "an item") : "";
      const differs = arr(g.differs).filter((d): d is string => typeof d === "string").map(visible);
      const sameItem = before !== null && after !== null && num(before.item_id) === num(after.item_id) && !differs.includes("item id");
      let text: string;
      if (!after) text = `${slot}: emptied`;
      else if (sameItem) {
        const was = num(before.item_level);
        const parts = differs.filter((d) => d !== "item level");
        if (differs.includes("item level")) parts.push(`item level ${dash(was)} → ${dash(ilvl)}`);
        text = `${slot}: ${name}, ${parts.length ? parts.join(", ") : "a different instance"}`;
      } else text = `${slot}: ${name}${ilvl !== null ? ` (${ilvl})` : ""}`;
      const id = after ? num(after.item_id) : null;
      changes.push({ kind: "gear", text, icon: largeIcon(id !== null ? icons.get(id) : null) });
    }
    for (const q of recs(r.profession_changes)) {
      const line = num(q.skill_line);
      const name = professionName(str(q.name), line);
      const before = num(q.before) ?? 0;
      const after = num(q.after) ?? 0;
      const maxAfter = num(q.max_after);
      changes.push({
        kind: "profession",
        text: `${name} ${before} → ${after}${maxAfter !== null ? ` / ${maxAfter}` : ""}`,
        icon: null,
      });
    }
    if (r.talents_changed === true) changes.push({ kind: "talents", text: "Talents changed", icon: null });
    return {
      savedAt: nsToIso(r.saved_at_ns) ?? "",
      level,
      itemLevel: oneDecimal(r.item_level),
      live: r.live === true,
      first: i === 0,
      changes,
      levelGain: prevLevel !== null && level !== null ? level - prevLevel : null,
    };
  });
  const first = rows[0];
  const last = rows[rows.length - 1];
  return {
    entries: entries.reverse(),
    points: rows.map((r) => ({ savedAt: nsToIso(r.saved_at_ns) ?? "", level: num(r.level), itemLevel: num(r.item_level) })),
    levelFrom: first ? num(first.level) : null,
    levelTo: last ? num(last.level) : null,
    itemLevelFrom: oneDecimal(first?.item_level),
    itemLevelTo: oneDecimal(last?.item_level),
  };
}

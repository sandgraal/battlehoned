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

import type { Link, NoLink } from "@/generated/reports";

import type {
  CharGearReport,
  CharHistoryReport,
  CharSimcReport,
  CharSpellsReport,
  CharTwinkReport,
  TalentsCharReport,
  TwinkItem,
} from "./reports";
import { visible, visibleLines } from "./safetext";

// ─── small helpers ───────────────────────────────────────────────────────────

/** A report's nanosecond epoch as ISO 8601, or null. */
export function nsToIso(ns: number | null | undefined): string | null {
  if (typeof ns !== "number" || !Number.isFinite(ns) || ns <= 0) return null;
  return new Date(Math.floor(ns / 1e6)).toISOString();
}

const ICON = /^https:\/\/wow\.zamimg\.com\/images\/wow\/icons\/(?:small|medium|large)\/([a-z0-9_-]{1,96})\.jpg$/i;

/**
 * An icon address from a report, as Wowhead's large (56 px) icon. Only a
 * wow.zamimg.com icon is accepted (the page's CSP allows that host and no
 * other); anything else is null and the slot draws its placeholder.
 */
export function largeIcon(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = ICON.exec(url);
  return m?.[1] ? `https://wow.zamimg.com/images/wow/icons/large/${m[1].toLowerCase()}.jpg` : null;
}

/** An http(s) address or null: a report's link is only ever followed if it is one. */
export function safeUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** A report link's address: a `Link` has one, a `NoLink` says why not. */
export function linkUrl(l: Link | NoLink | null | undefined): string | null {
  if (!l || !("url" in l)) return null;
  return safeUrl(l.url);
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
export function quality(q: string | number | null | undefined): Quality {
  if (typeof q === "number") return QUALITY_BY_NUMBER[q] ?? "unknown";
  if (typeof q === "string") {
    const w = q.trim().toLowerCase();
    if ((QUALITY_BY_NUMBER as string[]).includes(w)) return w as Quality;
  }
  return "unknown";
}

/** 28.0625 → "28.1"; null → "—". */
export function oneDecimal(n: number | null | undefined): string {
  return typeof n === "number" && Number.isFinite(n) ? (Math.round(n * 10) / 10).toFixed(1) : "—";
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
export function playerNotes(notes: readonly string[]): string[] {
  let shown = false;
  return notes.map((n) =>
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

function words(s: string | null | undefined): string {
  return (s ?? "").replace(/[_-]+/g, " ").trim();
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function shown(s: string | null | undefined): string | null {
  return typeof s === "string" && s !== "" ? visible(s) : null;
}

function rec(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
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
  line: string;
}

export function banner(gear: CharGearReport): Banner {
  const raw =
    gear.game_name ||
    [gear.first_name, gear.second_name].filter(Boolean).join(" ") ||
    gear.folder_name ||
    gear.character;
  const classFile = gear.identity.class_file;
  const classToken = classFile && /^[A-Za-z]{2,16}$/.test(classFile) ? classFile.toUpperCase() : null;
  const className = shown(gear.names.class_name) ?? (classToken ? titleCase(words(classToken)) : null);
  const race = shown(gear.names.race);
  const specName = shown(gear.names.spec);
  const spec = specName && specName !== className ? specName : null;
  const parts = [
    gear.level !== null ? `Level ${gear.level}` : null,
    [race, spec, className].filter(Boolean).join(" ") || null,
  ].filter(Boolean);
  return {
    name: visible(raw),
    folder: shown(gear.folder_name),
    level: gear.level,
    classToken,
    className,
    race,
    spec,
    itemLevel: oneDecimal(gear.average.equipped),
    guild: shown(gear.links.guild),
    guildUrl: linkUrl(gear.links.guild_link),
    region: gear.region ? gear.region.toUpperCase() : null,
    savedAt: nsToIso(gear.today?.saved_ns ?? gear.mtime_ns),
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

function slotName(n: number, given: string | null | undefined): string {
  return shown(given) ?? SLOT_NAMES[n] ?? `Slot ${n}`;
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

export function paperdoll(gear: CharGearReport, twink?: CharTwinkReport | null): Paperdoll {
  const bySlot = new Map(gear.slots.map((s) => [s.slot, s]));
  const icons = new Map(gear.item_icons.map((i) => [i.slot, i.url]));
  const links = new Map(gear.item_links.map((l) => [l.slot, linkUrl(l.link)]));
  const emptyNames = new Map(gear.empty_slots.map((e) => [e.slot, e.slot_name]));
  const gaps = new Map(
    (twink?.twink.slots ?? [])
      .filter((s) => s.verdict === "better" && typeof s.gap === "number" && s.gap > 0)
      .map((s) => [s.slot, s.gap]),
  );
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
      name: visible(s.name),
      itemId: s.item_id,
      itemLevel: s.item_level,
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
    worn: gear.slots.length,
    itemLevel: oneDecimal(gear.average.equipped),
    iconsAbsent: shown(gear.icons_absent),
  };
}

// ─── twink gaps ──────────────────────────────────────────────────────────────

export interface TwinkCandidate {
  itemId: number;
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
}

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
}

export interface TwinkView {
  bracket: number;
  brackets: number[];
  weights: string | null;
  planner: string | null;
  words: string | null;
  rows: TwinkRow[];
  upgrades: number;
  totalGap: number;
  notes: string[];
}

function statLine(item: TwinkItem): string {
  return visible(item.stats.map((s) => `+${s.amount} ${words(s.name)}`).join(", "));
}

function candidate(item: TwinkItem): TwinkCandidate {
  return {
    itemId: item.item_id,
    name: visible(item.name),
    quality: quality(item.quality),
    itemLevel: item.item_level,
    requiredLevel: item.required_level,
    score: item.score,
    stats: statLine(item),
    icon: largeIcon(item.icon),
    wowhead: safeUrl(item.wowhead),
    source: shown(item.source),
    worn: item.worn === true,
  };
}

export function twinkView(report: CharTwinkReport): TwinkView {
  const t = report.twink;
  const rows = [...t.slots]
    .sort((a, b) => a.slot - b.slot)
    .map((s): TwinkRow => {
      const candidates = s.candidates.map(candidate);
      const best = candidates[0] ?? null;
      const better = s.verdict === "better" && typeof s.gap === "number" && s.gap > 0;
      const verdict = better ? "upgrade" : best?.worn ? "best" : "unknown";
      return {
        slot: s.slot,
        slotName: slotName(s.slot, s.slot_name),
        worn: s.worn ? candidate(s.worn) : null,
        best,
        gap: better ? s.gap : null,
        verdict,
        words: shown(s.gap_words),
        candidates,
      };
    });
  const upgrades = rows.filter((r) => r.verdict === "upgrade");
  return {
    bracket: t.bracket,
    brackets: t.brackets,
    weights: shown(t.weights_name),
    planner: safeUrl(t.planner),
    words: shown(t.words),
    rows,
    upgrades: upgrades.length,
    totalGap: Math.round(upgrades.reduce((n, r) => n + (r.gap ?? 0), 0) * 100) / 100,
    notes: playerNotes(t.notes),
  };
}

// ─── talents ─────────────────────────────────────────────────────────────────

export interface TalentCell {
  id: number;
  name: string;
  rank: number;
  maxRank: number;
  row: number;
  col: number;
  spellId: number | null;
  requires: string[];
}

export interface TalentTreeView {
  label: string;
  spent: number;
  columns: number;
  rows: number;
  cells: TalentCell[];
}

export interface TalentsView {
  trees: TalentTreeView[];
  spent: number;
  pool: number | null;
  /** The loadout as the game exported it: copied as is, when it is copy-safe. */
  loadout: string | null;
  /** The loadout as shown. */
  loadoutShown: string | null;
  loadoutWords: string | null;
  missing: string[];
  remarks: string[];
  link: string | null;
  ranks: string | null;
}

/**
 * The talent trees as grids. A node's column is its place among its tree's
 * distinct x positions; its row is the report's row.
 */
export function talentsView(report: TalentsCharReport | null, gear?: CharGearReport | null): TalentsView {
  const link = linkUrl(gear?.talents.link);
  const ranks = shown(gear?.talents.ranks);
  if (!report) {
    return {
      trees: [],
      spent: 0,
      pool: null,
      loadout: null,
      loadoutShown: null,
      loadoutWords: null,
      missing: [],
      remarks: [],
      link,
      ranks,
    };
  }
  const rankOf = new Map((report.plan?.nodes ?? []).map((n) => [n.node, n.rank]));
  const nameOf = new Map((report.tree?.nodes ?? []).map((n) => [n.id, n.name ?? n.entries[0]?.name ?? "?"]));
  const spentOf = new Map((report.plan?.classic_points ?? []).map((c) => [c.label, c.spent]));
  const trees: TalentTreeView[] = (report.tree?.classic_trees ?? []).map((ct) => {
    const nodes = (report.tree?.nodes ?? []).filter((n) => n.classic === ct.label);
    const xs = [...new Set(nodes.map((n) => n.pos_x))].sort((a, b) => a - b);
    const cells = nodes.map((n): TalentCell => {
      const entry = n.entries[0];
      return {
        id: n.id,
        name: visible(n.name ?? entry?.name ?? "?"),
        rank: rankOf.get(n.id) ?? 0,
        maxRank: entry?.max_ranks ?? 1,
        row: n.row ?? 1,
        col: xs.indexOf(n.pos_x) + 1,
        spellId: entry?.spell_id ?? null,
        requires: n.before.map((b) => visible(nameOf.get(b) ?? String(b))),
      };
    });
    return {
      label: titleCase(visible(ct.label)),
      spent: spentOf.get(ct.label) ?? cells.reduce((n, c) => n + c.rank, 0),
      columns: Math.max(1, xs.length),
      rows: Math.max(1, ...cells.map((c) => c.row)),
      cells: cells.sort((a, b) => a.row - b.row || a.col - b.col),
    };
  });
  return {
    trees,
    spent: report.plan?.spent ?? trees.reduce((n, t) => n + t.spent, 0),
    pool: report.plan?.pool ?? null,
    loadout: report.loadout,
    loadoutShown: shown(report.loadout),
    loadoutWords: shown(report.loadout_words),
    missing: report.tables_missing.map(visible),
    remarks: playerNotes(report.remarks),
    link,
    ranks,
  };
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

type SpellRow = CharSpellsReport["spells"][number];

function spellHow(s: SpellRow, noKey: boolean, viaMacro: boolean): string {
  if (s.passive) return "Passive";
  if (s.keys.length) return `Keys: ${s.keys.map((k) => visible(k.key)).join(", ")}`;
  if (s.macro_keys.length) {
    return `By macro: ${s.macro_keys.map((k) => `${visible(k.key)} (${visible(k.macro)})`).join(", ")}`;
  }
  if (viaMacro) return "No key of its own; a macro may cast it";
  if (s.rank_has_key) return "No key; another rank has one";
  if (noKey && s.action_slots.length) return `On action slot ${s.action_slots.join(", ")}, no key`;
  return "No key";
}

export function spellsView(report: CharSpellsReport, filter: SpellFilter = "all"): SpellsView {
  const noKeySet = new Set(report.no_key);
  const macroSet = new Set(report.may_be_via_macro);
  const cards = report.spells.map((s): SpellCard & { skillLine: number } => {
    const noKey = noKeySet.has(s.slot);
    const viaMacro = macroSet.has(s.slot) || s.macro_keys.length > 0;
    return {
      slot: s.slot,
      skillLine: s.skill_line,
      name: visible(s.name ?? `Spell ${s.spell_id ?? s.slot}`),
      subtext: shown(s.subtext),
      passive: s.passive === true,
      icon: largeIcon(s.icon),
      wowhead: linkUrl(s.link),
      keys: [...s.keys.map((k) => visible(k.key)), ...s.macro_keys.map((k) => visible(k.key))],
      noKey,
      viaMacro,
      how: spellHow(s, noKey, viaMacro),
    };
  });
  const keep = (c: SpellCard): boolean =>
    filter === "all" ? true : filter === "key" ? c.keys.length > 0 : c.noKey;
  // The generated type leaves a spellbook line opaque; read what the page needs.
  const lines = report.skill_lines
    .map(rec)
    .filter((l) => typeof l.index === "number" && l.hidden !== true)
    .map((l) => l.index as number);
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
    viaMacro: report.may_be_via_macro.length,
    absent: shown(report.absent ?? report.keys_absent),
  };
}

// ─── Today and the note ──────────────────────────────────────────────────────

export interface BagsView {
  free: number;
  slots: number;
  /** "in general bags" or "in all bags, profession bags included". */
  scope: string;
  nearlyFull: boolean;
}

export interface TodayView {
  savedAt: string | null;
  professions: { name: string; rank: number; max: number; pct: number; toCap: number | null }[];
  professionsAbsent: string | null;
  bags: BagsView | null;
  bagsAbsent: string | null;
  note: string | null;
  noteSavedAt: string | null;
  absent: string[];
}

export function todayView(gear: CharGearReport): TodayView {
  const t = gear.today;
  if (!t) {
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
  const b = t.bags;
  const general = b !== null && b.general_only && b.general_slots !== null && b.general_free !== null;
  return {
    savedAt: nsToIso(t.saved_ns),
    professions: (t.professions ?? []).map((p) => {
      const rank = p.rank ?? 0;
      const max = p.max_rank ?? 0;
      return {
        name: visible(p.name ?? `Skill line ${p.skill_line ?? "?"}`),
        rank,
        max,
        pct: max > 0 ? Math.min(100, Math.round((rank / max) * 100)) : 0,
        toCap: p.to_cap,
      };
    }),
    professionsAbsent: shown(t.professions_absent),
    bags: b
      ? {
          free: general ? (b.general_free ?? 0) : b.free,
          slots: general ? (b.general_slots ?? 0) : b.slots,
          scope: general ? "in general bags" : "in all bags, profession bags included",
          nearlyFull: b.nearly_full,
        }
      : null,
    bagsAbsent: b ? null : shown(t.bags_absent),
    note: shown(t.note?.text),
    noteSavedAt: t.note?.saved_at ?? null,
    absent: [t.rested_absent].filter((x): x is string => Boolean(x)).map(visible),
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
  const p = report.profile;
  return {
    text: p.text,
    shownText: visibleLines(p.text),
    recordBuild: shown(p.record_build),
    leftOut: p.left_out.map((l) => `${visible(l.what)}: ${visible(l.why)}`),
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

/** A short mark for a site button: the site's own name's first letters. */
export function siteMark(siteName: string): string {
  const parts = siteName.replace(/[^A-Za-z0-9 .]/g, " ").split(/[\s.]+/).filter(Boolean);
  const [first = "?", second] = parts;
  if (second) return (first.slice(0, 1) + second.slice(0, 1)).toUpperCase();
  return first.slice(0, 2).toUpperCase();
}

function siteKey(site: string): string {
  return /^[a-z0-9_-]{1,32}$/.test(site) ? site : "other";
}

export function siteButtons(gear: CharGearReport, twink?: CharTwinkReport | null): SiteButton[] {
  const out: SiteButton[] = [];
  const add = (l: Link | NoLink | null | undefined, group: SiteButton["group"], label?: string) => {
    const url = linkUrl(l);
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
  for (const p of gear.links.profiles) add(p, "profiles");
  for (const s of gear.saved_links) {
    const url = safeUrl(s.url);
    if (url) {
      out.push({
        key: `saved:${s.site}:${s.kind}:${out.length}`,
        label: visible(s.label || s.site_name),
        site: siteKey(s.site),
        siteName: visible(s.site_name),
        url,
        group: "profiles",
      });
    }
  }
  const dressing = "url" in gear.dressing ? safeUrl(gear.dressing.url) : null;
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
  add(gear.purist, "tools", "See my look");
  add(gear.talents.link, "tools");
  const planner = safeUrl(twink?.twink.planner);
  if (planner && twink) {
    out.push({
      key: "tools:planner",
      label: `Plan the ${twink.twink.bracket} bracket`,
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
  const icons = new Map(history.item_icons.map((i) => [i.item_id, i.url]));
  const rows = [...history.rows].sort((a, b) => a.saved_at_ns - b.saved_at_ns);
  const entries = rows.map((r, i): TimelineEntry => {
    const prev = i > 0 ? rows[i - 1] : undefined;
    const changes: TimelineChange[] = [];
    if (r.spec_changed_from_name) {
      changes.push({ kind: "spec", text: `Spec from ${visible(r.spec_changed_from_name)}`, icon: null });
    }
    for (const g of r.gear_changes) {
      if (!g.after && !g.before) continue;
      // A link-only difference (the crafter field, say) is not news on a timeline.
      if (g.before && g.after && g.before.item_id === g.after.item_id) continue;
      const slot = slotName(g.slot, g.slot_name);
      const text = g.after
        ? `${slot}: ${visible(g.after.name) || "an item"}${g.after.item_level ? ` (${g.after.item_level})` : ""}`
        : `${slot}: emptied`;
      const id = g.after?.item_id ?? null;
      changes.push({ kind: "gear", text, icon: largeIcon(id !== null ? icons.get(id) : null) });
    }
    for (const p of r.profession_changes) {
      const q = rec(p);
      const name = typeof q.name === "string" ? visible(q.name) : `Skill line ${typeof q.skill_line === "number" ? q.skill_line : "?"}`;
      const before = typeof q.before === "number" ? q.before : 0;
      const after = typeof q.after === "number" ? q.after : 0;
      const maxAfter = typeof q.max_after === "number" ? ` / ${q.max_after}` : "";
      changes.push({ kind: "profession", text: `${name} ${before} → ${after}${maxAfter}`, icon: null });
    }
    if (r.talents_changed) changes.push({ kind: "talents", text: "Talents changed", icon: null });
    return {
      savedAt: nsToIso(r.saved_at_ns) ?? "",
      level: r.level,
      itemLevel: oneDecimal(r.item_level),
      live: r.live,
      first: i === 0,
      changes,
      levelGain: prev && prev.level !== null && r.level !== null ? r.level - prev.level : null,
    };
  });
  const first = rows[0];
  const last = rows[rows.length - 1];
  return {
    entries: entries.reverse(),
    points: rows.map((r) => ({ savedAt: nsToIso(r.saved_at_ns) ?? "", level: r.level, itemLevel: r.item_level })),
    levelFrom: first?.level ?? null,
    levelTo: last?.level ?? null,
    itemLevelFrom: oneDecimal(first?.item_level),
    itemLevelTo: oneDecimal(last?.item_level),
  };
}

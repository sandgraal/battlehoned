/**
 * The character page's mappers (M26-12): each turns one synced report into
 * what a panel draws. Pure functions, unit-tested in
 * tests/unit/character.test.ts; nothing here reads a file or the network.
 *
 * The site never reimplements a parser: every figure here is one the local
 * report already holds, regrouped for the page.
 */

import type {
  CharGearReport,
  CharHistoryReport,
  CharSpellsReport,
  CharTwinkReport,
  SiteLink,
  SpellRow,
  TalentsCharReport,
  TwinkItem,
} from "./reports";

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
    n
      .replace(/\s*\[verify\]/g, () => {
        if (shown) return "";
        shown = true;
        return " (not yet confirmed)";
      })
      .replace(/\s+([,.;)])/g, "$1"),
  );
}

function words(s: string | null | undefined): string {
  return (s ?? "").replace(/[_-]+/g, " ").trim();
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

// ─── the banner ──────────────────────────────────────────────────────────────

export interface Banner {
  name: string;
  /** The game folder's realm-less name, e.g. "Sandgraal-Rizzen". */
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
  const name =
    gear.game_name ??
    ([gear.first_name, gear.second_name].filter(Boolean).join(" ") || null) ??
    gear.folder_name ??
    gear.character;
  const classToken = gear.identity.class_file ? gear.identity.class_file.toUpperCase() : null;
  const className = gear.names.class_name ?? (classToken ? titleCase(words(classToken)) : null);
  const race = gear.names.race;
  const spec = gear.names.spec && gear.names.spec !== className ? gear.names.spec : null;
  const parts = [
    gear.level !== null ? `Level ${gear.level}` : null,
    [race, spec, className].filter(Boolean).join(" ") || null,
  ].filter(Boolean);
  return {
    name,
    folder: gear.folder_name,
    level: gear.level,
    classToken,
    className,
    race,
    spec,
    itemLevel: oneDecimal(gear.average.equipped),
    guild: gear.links?.guild ?? null,
    guildUrl: safeUrl(gear.links?.guild_link?.url),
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
  enchanted: boolean;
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
  const links = new Map(gear.item_links.map((l) => [l.slot, l.link.url ?? null]));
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
        slotName: emptyNames.get(n) ?? SLOT_NAMES[n] ?? `Slot ${n}`,
        empty: true,
        name: null,
        itemId: null,
        itemLevel: null,
        quality: "unknown",
        icon: null,
        wowhead: null,
        enchanted: false,
        gap: gaps.get(n) ?? null,
      };
    }
    const itemId = s.item_id;
    return {
      slot: n,
      slotName: s.slot_name || SLOT_NAMES[n] || `Slot ${n}`,
      empty: false,
      name: s.name,
      itemId,
      itemLevel: s.item_level,
      quality: quality(s.quality),
      icon: largeIcon(icons.get(n)),
      wowhead: safeUrl(links.get(n)),
      enchanted: s.enchant_id !== null && s.enchant_id !== 0,
      gap: gaps.get(n) ?? null,
    };
  };
  return {
    left: PAPERDOLL.left.map(one),
    right: PAPERDOLL.right.map(one),
    bottom: PAPERDOLL.bottom.map(one),
    worn: gear.slots.length,
    itemLevel: oneDecimal(gear.average.equipped),
    iconsAbsent: gear.icons_absent,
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
  return item.stats.map((s) => `+${s.amount} ${words(s.name)}`).join(", ");
}

function candidate(item: TwinkItem): TwinkCandidate {
  return {
    itemId: item.item_id,
    name: item.name,
    quality: quality(item.quality),
    itemLevel: item.item_level,
    requiredLevel: item.required_level,
    score: item.score,
    stats: statLine(item),
    icon: largeIcon(item.icon),
    wowhead: safeUrl(item.wowhead),
    source: item.source,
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
        slotName: s.slot_name,
        worn: s.worn ? candidate(s.worn) : null,
        best,
        gap: better ? s.gap : null,
        verdict,
        words: s.gap_words,
        candidates,
      };
    });
  const upgrades = rows.filter((r) => r.verdict === "upgrade");
  return {
    bracket: t.bracket,
    brackets: t.brackets,
    weights: t.weights_name,
    planner: safeUrl(t.planner),
    words: t.words,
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
  loadout: string | null;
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
  const link = safeUrl(gear?.talents?.link?.url);
  const ranks = gear?.talents?.ranks ?? null;
  if (!report) {
    return { trees: [], spent: 0, pool: null, loadout: null, loadoutWords: null, missing: [], remarks: [], link, ranks };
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
        name: n.name ?? entry?.name ?? "?",
        rank: rankOf.get(n.id) ?? 0,
        maxRank: entry?.max_ranks ?? 1,
        row: n.row ?? 1,
        col: xs.indexOf(n.pos_x) + 1,
        spellId: entry?.spell_id ?? null,
        requires: n.before.map((b) => nameOf.get(b) ?? String(b)),
      };
    });
    return {
      label: titleCase(ct.label),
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
    loadoutWords: report.loadout_words,
    missing: report.tables_missing,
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

function spellHow(s: SpellRow, noKey: boolean, viaMacro: boolean): string {
  if (s.passive) return "Passive";
  if (s.keys.length) return `Keys: ${s.keys.map((k) => k.key).join(", ")}`;
  if (s.macro_keys.length) {
    return `By macro: ${s.macro_keys.map((k) => `${k.key} (${k.macro})`).join(", ")}`;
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
      name: s.name ?? `Spell ${s.spell_id ?? s.slot}`,
      subtext: s.subtext,
      passive: s.passive,
      icon: largeIcon(s.icon),
      wowhead: safeUrl(s.link?.url),
      keys: [...s.keys.map((k) => k.key), ...s.macro_keys.map((k) => k.key)],
      noKey,
      viaMacro,
      how: spellHow(s, noKey, viaMacro),
    };
  });
  const keep = (c: SpellCard): boolean =>
    filter === "all" ? true : filter === "key" ? c.keys.length > 0 : c.noKey;
  const tabs = report.skill_lines
    .filter((l) => !l.hidden)
    .map((l) => ({
      index: l.index,
      label: `Tab ${l.index}`,
      spells: cards.filter((c) => c.skillLine === l.index && keep(c)),
    }))
    .filter((t) => t.spells.length > 0);
  return {
    tabs,
    total: cards.length,
    withKey: cards.filter((c) => c.keys.length > 0).length,
    noKey: cards.filter((c) => c.noKey).length,
    viaMacro: report.may_be_via_macro.length,
    absent: report.absent ?? report.keys_absent,
  };
}

// ─── Today and the note ──────────────────────────────────────────────────────

export interface TodayView {
  savedAt: string | null;
  professions: { name: string; rank: number; max: number; pct: number; toCap: number | null }[];
  professionsAbsent: string | null;
  note: string | null;
  noteSavedAt: string | null;
  absent: string[];
}

export function todayView(gear: CharGearReport): TodayView {
  const t = gear.today;
  if (!t) {
    return { savedAt: null, professions: [], professionsAbsent: null, note: null, noteSavedAt: null, absent: [] };
  }
  return {
    savedAt: nsToIso(t.saved_ns),
    professions: t.professions.map((p) => ({
      name: p.name ?? `Skill line ${p.skill_line}`,
      rank: p.rank,
      max: p.max_rank,
      pct: p.max_rank > 0 ? Math.min(100, Math.round((p.rank / p.max_rank) * 100)) : 0,
      toCap: p.to_cap,
    })),
    professionsAbsent: t.professions_absent,
    note: t.note?.text ?? null,
    noteSavedAt: t.note?.saved_at ?? null,
    absent: [t.rested_absent, t.bags_absent].filter((x): x is string => Boolean(x)),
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

export function siteButtons(gear: CharGearReport, twink?: CharTwinkReport | null): SiteButton[] {
  const out: SiteButton[] = [];
  const add = (l: SiteLink | null | undefined, group: SiteButton["group"], label?: string) => {
    const url = safeUrl(l?.url);
    if (!l || !url) return;
    out.push({ key: `${group}:${l.link}`, label: label ?? l.label, site: l.site, siteName: l.site_name, url, group });
  };
  for (const p of gear.links?.profiles ?? []) add(p, "profiles");
  for (const s of gear.saved_links) {
    const url = safeUrl(s.url);
    if (url) {
      out.push({
        key: `saved:${s.site}:${s.kind ?? ""}`,
        label: s.label ?? words(s.site),
        site: s.site,
        siteName: words(s.site),
        url,
        group: "profiles",
      });
    }
  }
  const dressing = safeUrl(gear.dressing?.url);
  if (dressing) {
    out.push({
      key: "tools:dressing",
      label: "See it dressed",
      site: "wowhead",
      siteName: gear.dressing?.site ?? "Wowhead",
      url: dressing,
      group: "tools",
    });
  }
  add(gear.purist, "tools", "See my look");
  add(gear.talents?.link, "tools");
  const planner = safeUrl(twink?.twink.planner);
  if (planner) {
    out.push({
      key: "tools:planner",
      label: `Plan the ${twink?.twink.bracket ?? ""} bracket`.replace("  ", " "),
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
  quality?: Quality;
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
      changes.push({ kind: "spec", text: `Spec from ${r.spec_changed_from_name}`, icon: null });
    }
    for (const g of r.gear_changes) {
      if (!g.after && !g.before) continue;
      // A link-only difference (the crafter field, say) is not news on a timeline.
      if (g.before && g.after && g.before.item_id === g.after.item_id) continue;
      const text = g.after
        ? `${g.slot_name}: ${g.after.name ?? "an item"}${g.after.item_level ? ` (${g.after.item_level})` : ""}`
        : `${g.slot_name}: emptied`;
      const id = g.after?.item_id ?? null;
      changes.push({ kind: "gear", text, icon: largeIcon(id !== null ? icons.get(id) : null) });
    }
    for (const p of r.profession_changes) {
      const name = p.name ?? `Skill line ${p.skill_line}`;
      changes.push({
        kind: "profession",
        text: `${name} ${p.before ?? 0} → ${p.after ?? 0}${p.max_after ? ` / ${p.max_after}` : ""}`,
        icon: null,
      });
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

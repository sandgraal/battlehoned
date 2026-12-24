/**
 * The mappers for the practice, economy, desired-state and backups pages
 * (M26-15): each turns one synced report into what a panel draws, as the
 * local UI's Practice and Economy tabs, its desired-state card and its
 * Backups section do (`ui/templates/page.js`). Pure functions, unit-tested
 * in tests/unit/practice.test.ts; nothing here reads a file or the network.
 *
 * Every figure is one the local report already holds. Every text handed to
 * a component has been through `visible` (safetext.ts). A field of the wrong
 * type is read as missing, never thrown at the page: the readers below
 * (`num`, `str`, `arr`, `rec`) are the character page's.
 */

import { SETTINGS_CHECK } from "./settingsCheck";
import { BATTLEHONED } from "./command";
import { profileOfLabel } from "./plans";
import { arr, num, rec, str } from "./character";
import { formatDate, formatNumber } from "./format";
import type {
  DoctorReport,
  MarketHistoryReport,
  PracticeTrendsReport,
  SnapListReport,
  StatePlanReport,
} from "./practice-reports";
import { visible } from "./safetext";
import { commandForms, posixWord, quoteCommand, type ShellForms } from "./shellquote";

/** "Not recorded", as the local page says it. */
export const NOT_RECORDED = "not recorded";

function recs(v: unknown): Record<string, unknown>[] {
  return arr(v).filter((x) => typeof x === "object" && x !== null && !Array.isArray(x)).map(rec);
}

function texts(v: unknown): string[] {
  return arr(v)
    .filter((n): n is string => typeof n === "string")
    .map(visible);
}

function plural(n: number, noun: string): string {
  return `${formatNumber(n)} ${noun}${n === 1 ? "" : "s"}`;
}

// ─── practice trends and goals ───────────────────────────────────────────────

export type MetricKind = "share" | "rate" | "seconds";

/** A number as the local page shows it: a share as a percent, seconds with "s". */
export function metricShown(kind: MetricKind, value: number | null): string {
  if (value === null) return "not in this session";
  if (kind === "share") return `${Math.round(value * 100)}%`;
  if (kind === "seconds") return `${(Math.round(value * 10) / 10).toFixed(1)} s`;
  return String(Math.round(value * 10) / 10);
}

/**
 * A spell name folded for comparison, as `practicestore` compares with
 * Python's `casefold()` and the local page ignores case: upper then lower
 * case, locale-independent, so "ß" matches "SS" and a final "ς" matches "σ".
 * The name is still shown as typed.
 */
export function foldName(text: string): string {
  return text.toLocaleUpperCase("und").toLocaleLowerCase("und");
}

function sameSpell(a: string | null, b: string | null): boolean {
  return a === null || b === null ? a === b : foldName(a) === foldName(b);
}

function named(list: unknown, spell: string): number | null {
  const key = foldName(spell);
  for (const n of recs(list)) if (typeof n.name === "string" && foldName(n.name) === key) return num(n.value);
  return null;
}

/**
 * The number a goal on `metric` (and `spell`) reads in a session's numbers,
 * as `battlehoned log practice-trends` grades it (page.js's `keptValue`).
 */
export function sessionValue(numbers: unknown, metric: string, spell: string | null): number | null {
  const n = rec(numbers);
  switch (metric) {
    case "gcd-busy":
      return num(n.gcd_busy);
    case "idle":
      return num(n.idle_share);
    case "pauses":
      return num(n.pauses_per_minute);
    case "longest-pause":
      return num(n.longest_pause);
    case "dps":
      return num(n.dps);
    case "casts":
      return spell ? named(n.spells, spell) : num(n.casts_per_minute);
    case "cooldown-use":
      return spell ? named(n.cooldowns, spell) : null;
    case "uptime": {
      if (!spell) return null;
      const debuff = named(n.debuffs, spell);
      return debuff !== null ? debuff : named(n.buffs, spell);
    }
    default:
      return null;
  }
}

export interface TrendChartView {
  key: string;
  title: string;
  kind: MetricKind;
  direction: "at_least" | "at_most";
  /** One per session, oldest first; null where the session has no such number. */
  values: (number | null)[];
  shown: string[];
  goal: number | null;
  goalShown: string | null;
  /** The chart's top: 100% for a share, else a tenth past the largest. */
  top: number;
  /** The chart in words, for a screen reader. */
  summary: string;
}

export interface SessionRowView {
  id: string;
  when: string;
  label: string;
  who: string;
  assumed: boolean;
  /** "2 of 3", "no goals", or "" when the session has no grades. */
  met: string;
}

export interface GoalView {
  words: string;
  /** The newest session's grade on this goal: true met, false missed, null not graded. */
  latest: boolean | null;
  latestWords: string | null;
}

export interface TrendsView {
  sessions: SessionRowView[];
  charts: TrendChartView[];
  goals: GoalView[];
  anyAssumed: boolean;
  notes: string[];
}

/** The two numbers the local chart opens on, shown even without a goal on them. */
const DEFAULT_METRICS = ["gcd-busy", "dps"];

function asKind(v: unknown): MetricKind {
  return v === "share" || v === "seconds" ? v : "rate";
}

export function trendsView(report: PracticeTrendsReport): TrendsView {
  const rows = recs(report.rows).filter((r) => typeof r.session === "object" && r.session !== null);
  const metrics = new Map<string, Record<string, unknown>>();
  for (const m of recs(report.metrics)) {
    const name = str(m.metric);
    if (name) metrics.set(name, m);
  }
  const goals = recs(report.goals);
  const goalCount = goals.length;

  const sessions: SessionRowView[] = rows.map((r) => {
    const s = rec(r.session);
    const grades = recs(r.grades);
    const met = num(r.met) ?? 0;
    return {
      id: visible(String(num(s.id) ?? str(s.id) ?? "")),
      when: visible(str(s.start) ?? ""),
      label: visible(str(s.label) ?? ""),
      who: visible(str(s.character) ?? ""),
      assumed: rec(s.numbers).assumed === true,
      met: grades.length ? `${formatNumber(met)} of ${formatNumber(grades.length)}` : goalCount ? "" : "no goals",
    };
  });

  const wanted: { metric: string; spell: string | null; target: number | null }[] = [];
  for (const g of goals) {
    const metric = str(g.metric);
    if (!metric) continue;
    const spell = str(g.spell);
    if (wanted.some((w) => w.metric === metric && sameSpell(w.spell, spell))) continue;
    wanted.push({ metric, spell, target: num(g.target) });
  }
  for (const metric of DEFAULT_METRICS) {
    if (!wanted.some((w) => w.metric === metric && w.spell === null)) wanted.push({ metric, spell: null, target: null });
  }

  const charts: TrendChartView[] = rows.length
    ? wanted.map((w, i) => {
        const info = metrics.get(w.metric) ?? {};
        const kind = asKind(info.kind);
        const direction = info.direction === "at_most" ? "at_most" : "at_least";
        const label = visible(str(info.label) ?? w.metric);
        const title = w.spell ? `${label}: ${visible(w.spell)}` : label;
        const values = rows.map((r) => sessionValue(rec(r.session).numbers, w.metric, w.spell));
        const known = values.filter((v): v is number => v !== null);
        let top = kind === "share" ? 1 : Math.max(0, ...known, w.target ?? 0) * 1.1;
        if (!(top > 0)) top = 1;
        const shown = values.map((v) => metricShown(kind, v));
        const goalShown = w.target === null ? null : metricShown(kind, w.target);
        const first = known[0];
        const last = known[known.length - 1];
        const summary =
          known.length === 0
            ? `${title}: no session has this number.`
            : `${title} over ${plural(rows.length, "session")}: ${metricShown(kind, first ?? null)} first, ` +
              `${metricShown(kind, last ?? null)} last` +
              (goalShown ? `; goal ${direction === "at_most" ? "at most" : "at least"} ${goalShown}.` : ".");
        return { key: `${w.metric}-${w.spell ?? ""}-${i}`, title, kind, direction, values, shown, goal: w.target, goalShown, top, summary };
      })
    : [];

  const newest = rows[rows.length - 1];
  const newestGrades = newest ? recs(newest.grades) : [];
  const words = texts(report.goal_words);
  const goalViews: GoalView[] = goals.map((g, i) => {
    const grade = newestGrades.find((x) => {
      const gg = rec(x.goal);
      return gg.metric === g.metric && sameSpell(str(gg.spell), str(g.spell));
    });
    const met = grade ? grade.met : null;
    return {
      words: words[i] ?? visible(str(g.metric) ?? ""),
      latest: met === true ? true : met === false ? false : null,
      latestWords: grade ? (str(grade.words) === null ? null : visible(str(grade.words) ?? "")) : null,
    };
  });

  return {
    sessions,
    charts,
    goals: goalViews,
    anyAssumed: sessions.some((s) => s.assumed),
    notes: texts(report.notes),
  };
}

// ─── economy ─────────────────────────────────────────────────────────────────

/**
 * Copper as gold, silver and copper, the command line's rule: gold with
 * thousands separators, and a zero silver or copper left out when a larger
 * coin is shown ("1,234g 5c", "4s", "0c").
 */
export function money(copper: unknown): string {
  const n = num(copper);
  if (n === null || n < 0) return NOT_RECORDED;
  const c = Math.floor(n);
  const gold = Math.floor(c / 10000);
  const silver = Math.floor((c % 10000) / 100);
  const cop = c % 100;
  const parts = gold ? [`${formatNumber(gold)}g`] : [];
  if (silver) parts.push(`${silver}s`);
  if (cop || parts.length === 0) parts.push(`${cop}c`);
  return parts.join(" ");
}

export type Move = "up" | "down" | null;

function move(v: unknown): Move {
  return v === "up" || v === "down" ? v : null;
}

/** What an Auctionator key names, in words (page.js's `economyItem`). */
export function itemName(item: Record<string, unknown>): string {
  const id = num(item.item_id);
  const key = str(item.key) ?? "";
  const kind = item.kind;
  const parts = key.split(":");
  if (kind === "item" && id !== null) return `item ${id}`;
  if (kind === "pet" && id !== null) return `pet species ${id}`;
  if (kind === "gear" && id !== null) return `item ${id}, item level ${visible(parts[2] ?? "")}`;
  if (kind === "gear_suffix" && id !== null) return `item ${id}, ${visible(parts.slice(2).join(":"))}`;
  return visible(key);
}

export interface SparkPoint {
  day: number;
  low: number | null;
  high: number | null;
  move: Move;
}

export interface MarketItemView {
  key: string;
  name: string;
  date: string;
  low: string;
  high: string;
  usual: string;
  move: Move;
  daysKept: string;
  points: SparkPoint[];
  /** The sparkline in words. */
  summary: string;
  /** The newest days, newest first, for the item's table. */
  days: { date: string; low: string; high: string; available: string; move: Move }[];
}

export interface MarketBookView {
  key: string;
  name: string;
  caption: string;
  newest: string;
  items: MarketItemView[];
}

export interface MarketView {
  books: MarketBookView[];
  /** Sudden moves across every book, largest first as the report lists them. */
  moves: { book: string; item: string; move: "up" | "down"; low: string; usual: string; date: string }[];
  notes: string[];
}

export function marketView(report: MarketHistoryReport): MarketView {
  const books: MarketBookView[] = recs(report.books).map((book, bi) => {
    const name = `${visible(str(book.realm) ?? "")} (${visible(str(book.account) ?? "")})`;
    const newest = visible(str(book.newest_date) ?? NOT_RECORDED);
    const total = num(book.items_total) ?? 0;
    const moved = num(book.moved_total) ?? 0;
    const items: MarketItemView[] = recs(book.items).map((item, ii) => {
      const points = recs(item.points);
      const last = points.length ? (points[points.length - 1] ?? {}) : {};
      const spark: SparkPoint[] = points
        .map((p) => ({ day: num(p.day), low: num(p.low), high: num(p.high), move: move(p.move) }))
        .filter((p): p is SparkPoint => p.day !== null);
      const lows = spark.map((p) => p.low).filter((v): v is number => v !== null);
      const itemMove = move(item.move);
      const nameShown = itemName(item);
      const firstLow = lows[0];
      const lastLow = lows[lows.length - 1];
      const summary =
        lows.length === 0
          ? `${nameShown}: no price recorded.`
          : `${nameShown}, lowest price over ${plural(spark.length, "day")}: ${money(firstLow)} first, ${money(lastLow)} last` +
            (itemMove ? `, a sudden move ${itemMove} on the newest day.` : ".");
      return {
        key: `${bi}-${ii}-${str(item.key) ?? ""}`,
        name: nameShown,
        date: str(last.date) === null ? NOT_RECORDED : visible(str(last.date) ?? ""),
        low: money(last.low),
        high: money(last.high),
        usual: num(item.median) === null ? NOT_RECORDED : money(Math.round(num(item.median) ?? 0)),
        move: itemMove,
        daysKept: plural(num(item.days_kept) ?? 0, "day"),
        points: spark,
        summary,
        days: points
          .slice()
          .reverse()
          .map((p) => ({
            date: str(p.date) === null ? NOT_RECORDED : visible(str(p.date) ?? ""),
            low: money(p.low),
            high: money(p.high),
            available: num(p.available) === null ? NOT_RECORDED : formatNumber(num(p.available) ?? 0),
            move: move(p.move),
          })),
      };
    });
    return {
      key: `${bi}-${name}`,
      name,
      caption: `${plural(total, "item")}, ${plural(moved, "sudden move")} on the newest day, newest day ${newest}`,
      newest,
      items,
    };
  });
  const moves: MarketView["moves"] = [];
  for (const b of books) {
    for (const i of b.items) {
      if (i.move) moves.push({ book: b.name, item: i.name, move: i.move, low: i.low, usual: i.usual, date: i.date });
    }
  }
  return { books, moves, notes: texts(report.notes) };
}

// ─── desired state ───────────────────────────────────────────────────────────

const STATE_VALUE_MAX = 60;

const STATE_WORDS: Record<string, string> = {
  cvars: "CVar",
  account_bindings: "account key",
  character_bindings: "character key",
  addons: "addon",
  account_macros: "account macro",
  character_macros: "macro",
};

const STATE_SECTIONS: Record<string, string> = {
  cvars: "CVars",
  account_bindings: "Account key bindings",
  character_bindings: "Character key bindings",
  addons: "Addons",
  account_macros: "Account macros",
  character_macros: "Character macros",
};

const STATE_NO_LINE = "no line (the game's default)";
const STATE_NO_CVAR_LINE = "no line (set elsewhere or the game's default)";

function cut(text: string): string {
  const shown = visible(text);
  return shown.length > STATE_VALUE_MAX ? `${shown.slice(0, STATE_VALUE_MAX)}…` : shown;
}

function stateValue(value: unknown): string {
  return typeof value === "string" ? `“${cut(value)}”` : STATE_NO_LINE;
}

/** A character by its folder's name, never its realm folder or account. */
function stateWho(plan: Record<string, unknown>): string {
  const who = str(plan.character) ?? "";
  return visible(who.slice(who.lastIndexOf("/") + 1));
}

/** One drifted setting in words (page.js's `stateLine`, without the character). */
export function driftLine(item: Record<string, unknown>): string {
  const section = str(item.section) ?? "";
  const word = STATE_WORDS[section] ?? "setting";
  const macro = section === "account_macros" || section === "character_macros";
  const label =
    macro && typeof item.label === "string" && item.label !== ""
      ? `“${cut(item.label)}” (${visible(str(item.name) ?? "")})`
      : visible(str(item.name) ?? "");
  const what = `${word} ${label}${item.in_use === false ? " (not in use)" : ""}`;
  if (macro && typeof item.field !== "string") return `${what} is not in the game`;
  if (macro && item.field === "body") return `${what}: its text differs`;
  if (macro) return `${what}: its ${visible(item.field)} is ${stateValue(item.have)}, the file wants ${stateValue(item.want)}`;
  if (typeof item.have !== "string") {
    return `${what} has ${section === "cvars" ? STATE_NO_CVAR_LINE : STATE_NO_LINE}, the file wants ${stateValue(item.want)}`;
  }
  return `${what} is ${stateValue(item.have)}, the file wants ${stateValue(item.want)}`;
}

export interface StateFileView {
  key: string;
  who: string;
  flavor: string | null;
  error: string | null;
  /** Drifted settings by section, in the report's order. */
  sections: { title: string; lines: string[] }[];
  drift: number;
  unread: string[];
  notes: string[];
}

export interface StateView {
  title: string;
  tone: "ok" | "warn" | "wait";
  detail: string[];
  files: StateFileView[];
  notes: string[];
}

export function stateView(report: StatePlanReport): StateView {
  const plans = recs(report.files);
  const files: StateFileView[] = plans.map((p, i) => {
    const drift = recs(p.drift);
    const sections: StateFileView["sections"] = [];
    for (const item of drift) {
      const title = STATE_SECTIONS[str(item.section) ?? ""] ?? "Other settings";
      let s = sections.find((x) => x.title === title);
      if (!s) {
        s = { title, lines: [] };
        sections.push(s);
      }
      s.lines.push(driftLine(item));
    }
    return {
      key: `${i}-${str(p.character) ?? ""}`,
      who: stateWho(p),
      flavor: str(p.flavor_folder) === null ? null : visible(str(p.flavor_folder) ?? ""),
      error: str(p.error) === null ? null : visible(str(p.error) ?? ""),
      sections,
      drift: drift.length,
      unread: recs(p.unread).map(
        (u) => `${STATE_WORDS[str(u.section) ?? ""] ?? "setting"} ${visible(str(u.name) ?? str(u.file) ?? "")}: ${visible(str(u.reason) ?? "")}`,
      ),
      notes: texts(p.notes),
    };
  });
  const compared = files.filter((f) => f.error === null);
  const failed = files.length - compared.length;
  const unread = compared.filter((f) => f.unread.length > 0).length;
  const items = compared.reduce((n, f) => n + f.drift, 0);
  const detail: string[] = [];
  let title: string;
  let tone: StateView["tone"];
  if (!files.length) {
    title = `${SETTINGS_CHECK}: nothing saved to compare with yet`;
    tone = "wait";
    detail.push(
      "battlehoned state import --character <name> keeps a character's key bindings, macros and addons, and the CVars " +
        "this computer's Config.wtf holds for every character of this flavor, as a file. This page then shows where " +
        "the game's files differ from it.",
    );
  } else {
    if (items) {
      const people = compared.filter((f) => f.drift > 0).map((f) => f.who);
      title = `${SETTINGS_CHECK}: ${plural(items, "setting")} ${items === 1 ? "differs" : "differ"}`;
      detail.push(`For ${people.join(", ")}.`);
    } else if (compared.length) {
      title =
        compared.length === 1
          ? `${SETTINGS_CHECK}: your settings match`
          : `${SETTINGS_CHECK}: your settings match for all ${formatNumber(compared.length)} characters`;
    } else {
      title = `${SETTINGS_CHECK}: your settings could not be compared`;
    }
    if (compared.length) {
      detail.push("As the game last saved them, when it last exited; only the settings each file lists are compared.");
    }
    if (failed) detail.push(`${plural(failed, "saved settings file")} could not be compared.`);
    if (unread) detail.push("Some of the game's settings could not be read, so they were not compared.");
    if (report.more) detail.push("The report was cut short: battlehoned state plan lists everything.");
    tone = items || failed || unread || !compared.length ? "warn" : "ok";
  }
  return { title, tone, detail, files, notes: texts(report.notes) };
}

// ─── backups ─────────────────────────────────────────────────────────────────

/**
 * A POSIX shell word for a positional: the shared rule
 * (`shellquote.posixWord`). `~` and a leading `=` are never bare: a leading
 * `~` expands to a home folder, and a leading `=` runs a command lookup in zsh.
 */
export const shellWord = posixWord;

/**
 * The local command for one snapshot, for a POSIX shell. `--` ends the
 * options, so an id that reads like one (`--yes`, `--root …`) is only ever
 * the snapshot's id.
 */
export function snapCommand(verb: "restore" | "show", id: string): string {
  return quoteCommand("posix", [...BATTLEHONED, "snap", verb, "--", id]);
}

/**
 * Both shells' forms of a snapshot's command. The POSIX form is
 * `snapCommand`'s, shown through `visible`, and its Copy is refused by
 * `CopyButton` itself; the PowerShell form carries its own refusal.
 */
export function snapForms(verb: "restore" | "show", id: string): ShellForms {
  const posix = snapCommand(verb, id);
  return {
    posix: { text: posix, shown: visible(posix) },
    powershell: commandForms([...BATTLEHONED, "snap", verb, "--", id]).powershell,
  };
}

/** The profile a snapshot is, and its `profile apply` command (M26-16). */
function profileFields(label: string): { profile: string | null; profileApply: string | null } {
  const profile = profileOfLabel(label);
  return { profile, profileApply: profile === null ? null : `${BATTLEHONED.join(" ")} profile apply -- ${shellWord(profile)}` };
}

/** 177611 → "173 KB". */
export function formatBytes(n: number | null): string {
  if (n === null || n < 0) return NOT_RECORDED;
  if (n < 1024) return plural(n, "byte");
  if (n < 1024 * 1024) return `${formatNumber(Math.round(n / 1024))} KB`;
  return `${(Math.round((n / (1024 * 1024)) * 10) / 10).toFixed(1)} MB`;
}

export interface SnapshotView {
  key: string;
  /** The id as the report has it: what the commands carry. */
  id: string;
  idShown: string;
  created: string | null;
  label: string;
  /** The game version in plain words ("Forever"), from its folder's name; empty when unknown. */
  game: string;
  files: string;
  size: string;
  /**
   * The POSIX forms as plain strings, kept for callers and tests that read
   * them; the page renders `restoreForms` and `showForms`, whose `posix`
   * entries are these same strings.
   */
  restore: string;
  restoreShown: string;
  show: string;
  showShown: string;
  /** Both shells' forms of `restore` and `show` (M26-19). */
  restoreForms: ShellForms;
  showForms: ShellForms;
  /** The snapshot was taken while the game ran: it may hold the save from before. */
  clientRunning: boolean;
  /** The saved profile this snapshot is (`profile:<name>`), or null (M26-16). */
  profile: string | null;
  /** `battlehoned profile apply` for it, when it is a profile. */
  profileApply: string | null;
}

export interface BackupsView {
  snapshots: SnapshotView[];
  damaged: { name: string; reason: string }[];
  /** From `doctor`, when it was synced. */
  store: {
    transactions: string | null;
    last: { label: string; state: string; created: string | null } | null;
    journalError: string | null;
  } | null;
}

const TX_STATES: Record<string, string> = {
  open: "still open",
  committed: "done",
  rolled_back: "rolled back",
  rollback_incomplete: "rolled back only in part",
};

function isoOrNull(v: unknown): string | null {
  const s = str(v);
  return s !== null && !Number.isNaN(Date.parse(s)) ? s : null;
}

/** A game folder's name as words, never the folder name itself: "_classic_beta_" → "Classic beta". */
function gameWords(folder: string): string {
  // The test realm is "PTR" to a player, not "Ptr".
  const words = folder
    .split("_")
    .filter(Boolean)
    .map((w) => (/^ptr$/i.test(w) ? "PTR" : /^xptr$/i.test(w) ? "Second PTR" : w))
    .join(" ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function backupsView(snap: SnapListReport, doctor: DoctorReport | null): BackupsView {
  const snapshots: SnapshotView[] = recs(snap.snapshots)
    .map((s, i) => {
      const id = str(s.id) ?? "";
      return {
        key: `${i}-${id}`,
        id,
        idShown: visible(id),
        created: isoOrNull(s.created_at),
        label: visible(str(s.label) ?? ""),
        game: visible(gameWords(str(s.flavor_folder) ?? "")),
        files: plural(num(s.files) ?? 0, "file"),
        size: formatBytes(num(s.bytes)),
        restore: snapCommand("restore", id),
        restoreShown: visible(snapCommand("restore", id)),
        show: snapCommand("show", id),
        showShown: visible(snapCommand("show", id)),
        restoreForms: snapForms("restore", id),
        showForms: snapForms("show", id),
        clientRunning: s.client_running === true,
        ...profileFields(str(s.label) ?? ""),
      };
    })
    .filter((s) => s.id !== "")
    .reverse();
  let store: BackupsView["store"] = null;
  if (doctor) {
    const st = rec(doctor.store);
    const last = rec(st.last_transaction);
    const tx = num(st.transactions);
    store = {
      transactions: tx === null ? null : plural(tx, "change"),
      last:
        Object.keys(last).length === 0
          ? null
          : {
              label: visible(str(last.label) ?? ""),
              state: TX_STATES[str(last.state) ?? ""] ?? NOT_RECORDED,
              created: isoOrNull(last.created_at),
            },
      journalError: str(st.journal_error) === null ? null : visible(str(st.journal_error) ?? ""),
    };
  }
  return {
    snapshots,
    damaged: recs(snap.damaged).map((d) => ({ name: visible(str(d.name) ?? ""), reason: visible(str(d.reason) ?? "") })),
    store,
  };
}

/** A date as the pages show it, or "not recorded". */
export function whenShown(iso: string | null): string {
  return iso === null ? NOT_RECORDED : formatDate(iso);
}

/** The numbers a goal may be set on, and the goals kept, for the goal editor (M27-12). */
export function goalChoices(report: PracticeTrendsReport): {
  metrics: { metric: string; label: string; kind: MetricKind; spell: "needed" | "optional" | "none" }[];
  goals: { metric: string; spell: string | null; words: string }[];
} {
  const metrics = recs(report.metrics).flatMap((m) => {
    const metric = str(m.metric);
    if (!metric) return [];
    const spell: "needed" | "optional" | "none" = m.spell === "needed" || m.spell === "optional" ? m.spell : "none";
    return [{ metric, label: visible(str(m.label) ?? metric), kind: asKind(m.kind), spell }];
  });
  const words = arr(report.goal_words);
  // The metric and spell stay as written: the command and the plan name them.
  const goals = recs(report.goals).flatMap((g, i) => {
    const metric = str(g.metric);
    if (!metric) return [];
    return [{ metric, spell: str(g.spell), words: visible(str(words[i]) ?? metric) }];
  });
  return { metrics, goals };
}

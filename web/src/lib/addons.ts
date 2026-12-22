/**
 * The addons page's view model, built from the synced `--json` reports
 * (M26-14). Every judgement is the command's; this file lays it out.
 *
 * The site never writes to the player's machine (ADR-0050 decision 9). Each
 * change a button makes is a command here, to copy and
 * run on the player's own computer.
 */

import { BATTLEHONED } from "./command";
import { sourceLinks, type SourceLink } from "./addonlinks";
import { addonsPlan, type Plan } from "./plans";
import type {
  CheckedAddon,
  CrashFile,
  ErrorGroup,
  FlavorReports,
  KeptError,
  ReportKey,
  ReportKind,
  SavedFile,
  ScannedAddon,
  TocCheck,
  UpdateCheck,
} from "./addons-types";
import { REPORT_COMMANDS, REPORT_KIND_OF } from "./addons-types";
import { visible } from "./safetext";
import { commandForms, posixWord, REFUSED_CONTROL } from "./shellquote";

// ─── guards ─────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The objects of a list, or none; a report is the player's upload, not trusted. */
export function objects<T extends object>(v: T[] | null | undefined): T[] {
  return Array.isArray(v) ? v.filter((x): x is T => isObj(x)) : [];
}

export function texts(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/** A finite number, else null. */
export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** A string, else "": for text a report may leave out or get wrong. */
export function txt(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** A non-empty string, else null. */
export function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/*
 * Report text is shown through `visible` and a command is refused when a word
 * is not `copySafe`: the site's one escape, `lib/safetext.ts`, which the
 * character, keybinds and proposal pages use too (M26-21).
 */

// ─── words and numbers ─────────────────────────────────────────────────────

/** 1234567 → "1,234,567", fixed to en-US so server and client agree. */
export function grouped(n: number): string {
  return n.toLocaleString("en-US");
}

/** 1 → "1 file", 3 → "3 files". */
export function plural(n: number, word: string, many = `${word}s`): string {
  return `${grouped(n)} ${n === 1 ? word : many}`;
}

/** Sizes as a file browser writes them, by thousands: "2.5 KB", "122 KB". */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return plural(bytes, "byte");
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let at = 0;
  while (value >= 1000 && at < units.length - 1) {
    value /= 1000;
    at += 1;
  }
  return `${value < 10 ? value.toFixed(1) : String(Math.round(value))} ${units[at] ?? "TB"}`;
}

/** KiB → "820 KiB" or "30.3 MiB", as the local page writes memory. */
export function formatKib(kib: number): string {
  return kib >= 1024 ? `${(kib / 1024).toFixed(1)} MiB` : `${grouped(Math.round(kib))} KiB`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** A Date → "14 Dec 2026" and "14 Dec 2026, 00:04 UTC", fixed to UTC. */
function utcWords(d: Date): { day: string; full: string } | null {
  if (Number.isNaN(d.getTime())) return null;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()] ?? ""} ${d.getUTCFullYear()}`;
  return { day, full: `${day}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} UTC` };
}

/** Nanoseconds since the epoch (a file time) → its UTC words. */
export function fromNs(ns: number): { day: string; full: string } | null {
  return utcWords(new Date(Math.floor(ns / 1e6)));
}

/** Seconds since the epoch (the addon's own clock) → "14 Dec 2026, 00:04 UTC". */
export function fromSeconds(seconds: unknown): string {
  const n = num(seconds);
  const words = n === null ? null : utcWords(new Date(n * 1000));
  return words ? words.full : "an unknown time";
}

/** ISO 8601 → "28 Nov 2026"; the text itself when it is not a date. */
export function fromIso(iso: string): string {
  return utcWords(new Date(iso))?.day ?? iso;
}

/** A TOC title without the game's colour escapes, as `addons list` shows it. */
export function plainTitle(text: string): string {
  return visible(text.replace(/\|c[0-9A-Fa-f]{8}|\|r/g, "")).trim();
}

/**
 * Names are matched with ASCII letters folded and nothing else touched:
 * battlehoned's own rule (`wtfconfig.fold_name`).
 */
/** The lab-addon's folder now and before the rename, as `fold` writes them. */
const LAB_ADDON: ReadonlySet<string> = new Set(["battlehoned", "wowlab"]);

export function fold(name: string): string {
  return name.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
}

// ─── local commands ─────────────────────────────────────────────────────────

/** How the page starts every local command (the repository's own form). */
export const LOCAL_COMMAND = BATTLEHONED.join(" ");

/** One word for a POSIX shell: the shared rule (`shellquote.posixWord`). */
export const shellWord = posixWord;

export interface LocalCommand {
  /**
   * The command line for a POSIX shell: `battlehoned <words…>`, each word
   * quoted for it. When `refused` is set it is for reading only, with every
   * unsafe character written ⟨U+XXXX⟩.
   */
  command: string;
  /** Why the page offers no Copy for it; absent when it may be copied. */
  refused?: string;
  /** The same command for PowerShell (`shellquote.powershellWord`), read the same way. */
  powershell: string;
  /** Why the page offers no PowerShell Copy; absent when it may be copied. */
  powershellRefused?: string;
}

const LOOK_FIRST = " Look at that folder or file in your game folder first.";

export const REFUSED_UNSAFE = REFUSED_CONTROL + LOOK_FIRST;

/**
 * The exact command, for a POSIX shell and for PowerShell. Values from a
 * report go after `--` (a positional) or after `=` (an option's), never as a
 * word of their own, so a folder named `-y` cannot become an option. A word
 * holding an unsafe character makes the command one to read, never to copy:
 * a terminal would act on the character (a paste-jacking escape, a newline).
 * A word PowerShell would misread refuses only the PowerShell form.
 */
export function localCommand(...words: string[]): LocalCommand {
  const forms = commandForms([...LOCAL_COMMAND.split(" "), ...words]);
  const out: LocalCommand = { command: forms.posix.shown, powershell: forms.powershell.shown };
  if (forms.posix.refused) out.refused = REFUSED_UNSAFE;
  if (forms.powershell.refused) out.powershellRefused = forms.powershell.refused + LOOK_FIRST;
  return out;
}

export interface CommandAction extends LocalCommand {
  /** What the command does, as a button on the local page would say it. */
  label: string;
  /** What to know before running it. */
  note?: string;
  /** The same change as a plan for Apply on my PC (M26-16), when one can carry it. */
  plan?: Plan | null;
}

/** `--name=value`, one word. */
const opt = (name: string, value: string) => `--${name}=${value}`;

// ─── the table's chips ─────────────────────────────────────────────────────

export type ChipKind =
  | "ok"
  | "error"
  | "unchecked"
  | "needs"
  | "late"
  | "flagged"
  | "partial"
  | "clean"
  | "update";

export interface Chip {
  kind: ChipKind;
  text: string;
  title: string;
}

function counted(addon: CheckedAddon): TocCheck[] {
  const names = texts(addon.counted_tocs);
  return objects(addon.tocs).filter((t) => typeof t.file === "string" && names.includes(t.file));
}

/** Current: the client loads a TOC of it, and every one it counts matches. */
export function isCurrent(addon: CheckedAddon): boolean {
  const tocs = counted(addon);
  return (
    addon.selection !== "no_toc" &&
    tocs.length > 0 &&
    tocs.every((t) => t.interface_status === "matches")
  );
}

export function isLate(addon: CheckedAddon): boolean {
  return addon.out_of_date === true || addon.no_toc_for_client === true;
}

function needsSomething(addon: CheckedAddon): boolean {
  return texts(addon.missing_dependencies).length > 0 || texts(addon.unloadable_dependencies).length > 0;
}

/** The version its TOC gives: a counted TOC's first, else any TOC's. */
export function addonVersion(addon: CheckedAddon): string | null {
  for (const toc of [...counted(addon), ...objects(addon.tocs)]) {
    const v = str(toc.version);
    if (v) return visible(v);
  }
  return null;
}

/** Its title, when a TOC gives one that is not the folder's name. */
export function addonTitle(addon: CheckedAddon): string | null {
  for (const toc of [...counted(addon), ...objects(addon.tocs)]) {
    const t = str(toc.title);
    if (t) {
      const title = plainTitle(t);
      return title && title !== addon.name ? title : null;
    }
  }
  return null;
}

/**
 * The chips of one addon from `addons check`, in the order a player fixes
 * them; OK when it found nothing. The local page's `addonChips`.
 */
export function checkChips(addon: CheckedAddon, clientInterface: number | null): Chip[] {
  const chips: Chip[] = [];
  const tocs = counted(addon);
  if (addon.selection === "no_toc") {
    chips.push({
      kind: "error",
      text: "Error",
      title: "It has no TOC file named after its folder, so the game does not load it",
    });
  } else if (tocs.some((t) => t.interface_status === "unread")) {
    chips.push({ kind: "unchecked", text: "Can't be checked", title: "battlehoned could not read its TOC file" });
  }
  const needs = [...texts(addon.missing_dependencies), ...texts(addon.unloadable_dependencies)];
  if (needs.length) {
    chips.push({
      kind: "needs",
      text: "Missing dependency",
      title: `Needs ${needs.map(visible).join(", ")}, which will not load`,
    });
  }
  if (isLate(addon)) {
    chips.push({
      kind: "late",
      text: "Made for another version",
      title:
        addon.no_toc_for_client === true
          ? "None of its TOC files lists this game's interface"
          : "Its TOC file lists another interface than this game's",
    });
  }
  if (!chips.length && !isCurrent(addon)) {
    chips.push({
      kind: "unchecked",
      text: "Can't be checked",
      title:
        clientInterface === null
          ? "battlehoned cannot work out this game's interface version"
          : "Its TOC file gives no interface battlehoned could compare",
    });
  }
  if (!chips.length) {
    chips.push({
      kind: "ok",
      text: "OK",
      title: "Its TOC matches this game's interface, and every addon it requires is installed",
    });
  }
  return chips;
}

// ─── the scan ───────────────────────────────────────────────────────────────

/** Each kind of flag in words, as the command's text output says it. */
export const FLAG_WORDS: Record<string, string> = {
  runs_text_as_code: "runs text as code",
  long_line: "very long lines",
  escaped_text: "escaped text",
  encoded_blob: "packed data",
  send_from_timer: "sends from a timer",
  onupdate_every_frame: "works every frame",
  sets_global: "sets globals",
  toc_file_missing: "TOC names a missing file",
  api_not_documented: "API not in the documentation",
};
/** Kinds a data or database addon holds by its nature. */
const FLAG_USUAL = new Set(["long_line", "encoded_blob"]);
const FLAG_USUAL_WORDS = " (usual in a data or database addon)";
const SCAN_PARTIAL =
  "Part of the folder was not read: a link, which is never followed, a folder battlehoned could not open, or more than it reads in one folder.";

export function flagWord(kind: string): string {
  return Object.prototype.hasOwnProperty.call(FLAG_WORDS, kind) ? (FLAG_WORDS[kind] ?? kind) : visible(kind);
}

function flagCounts(health: ScannedAddon): [string, number][] {
  const counts = isObj(health.counts) ? health.counts : {};
  return Object.entries(counts).filter((e): e is [string, number] => {
    const n = num(e[1]);
    return n !== null && n > 0;
  });
}

function scanPartial(health: ScannedAddon): boolean {
  return health.walk_incomplete === true || objects(health.not_scanned).length > 0;
}

export interface ScanDetail {
  summary: string;
  lines: string[];
  limits: string | null;
}

export interface ScanView {
  chip: Chip;
  detail: ScanDetail | null;
}

/**
 * The scan's chip and detail for one addon: kinds of flag, not lines (one
 * database addon holds thousands of long lines). `addonScanChip` and
 * `addonScanDetail` on the local page.
 */
export function scanView(health: ScannedAddon, apiRead: boolean, limits: string | null): ScanView {
  const counts = flagCounts(health);
  const partial = scanPartial(health);
  let chip: Chip;
  if (counts.length) {
    chip = {
      kind: "flagged",
      text: `${plural(counts.length, "kind")} of flag`,
      title: `Worth a look, not a verdict: ${counts
        .map(([k, n]) => `${flagWord(k)} ${grouped(n)}${FLAG_USUAL.has(k) ? FLAG_USUAL_WORDS : ""}`)
        .join(", ")}.${partial ? " Part of the folder was not read." : ""}`,
    };
  } else if (partial) {
    chip = {
      kind: "partial",
      text: "Partly read",
      title: "Nothing flagged in what the scan could read; the row's detail says what it could not.",
    };
  } else {
    chip = {
      kind: "clean",
      text: apiRead ? "Lua and TOC: nothing flagged" : "Lua and TOC: nothing flagged, calls not checked",
      title: `The scan read its ${plural(num(health.files_scanned) ?? 0, "Lua file")} and its TOC files as text and flagged nothing in them; it does not read XML files, and it cannot tell whether the addon works.${apiRead ? "" : " Calls were not checked against the game's API documentation."}`,
    };
  }
  const flags = objects(health.flags);
  const skipped = objects(health.not_scanned);
  if (!flags.length && !partial) return { chip, detail: null };
  const lines = flags.map((flag) => {
    const line = num(flag.line);
    const kind = str(flag.kind) ?? "";
    return `${flagWord(kind)}: ${visible(txt(flag.file))}${line === null ? "" : `:${line}`}, ${visible(txt(flag.detail))}${FLAG_USUAL.has(kind) ? FLAG_USUAL_WORDS : ""}`;
  });
  const total = counts.reduce((sum, [, n]) => sum + n, 0);
  if (total > flags.length) lines.push(`and ${grouped(total - flags.length)} more of the same kinds`);
  for (const file of skipped) {
    lines.push(`Not read: ${visible(txt(file.file))}, ${visible(txt(file.reason))}`);
  }
  if (health.walk_incomplete === true) lines.push(SCAN_PARTIAL);
  return {
    chip,
    detail: {
      summary: flags.length ? "What the scan flagged" : "What the scan could not read",
      lines,
      limits,
    },
  };
}

// ─── updates ────────────────────────────────────────────────────────────────

/** What `addons updates` found, in the local page's words. */
export const UPDATE_STATES: Record<string, string> = {
  up_to_date: "It is up to date",
  differs: "Its version differs from the latest release",
  unknown: "Its TOC file gives no version to compare",
  no_release: "Its repository lists no release",
  not_found: "GitHub has no public repository by that name",
  rate_limited: "GitHub refused for now (its limit on requests); try again later",
  key_refused: "GitHub refused the kept token",
  refused: "battlehoned refused GitHub's answer",
  unavailable: "battlehoned could not ask GitHub",
  not_asked: "GitHub was not asked",
  no_source: "No GitHub repository is known for it",
  ambiguous: "Its TOC files name more than one GitHub repository",
};

export function updateWords(state: string): string {
  return Object.prototype.hasOwnProperty.call(UPDATE_STATES, state)
    ? (UPDATE_STATES[state] ?? state)
    : `battlehoned said: ${visible(state)}`;
}

/** A GitHub page address the page may link to: https://github.com/ only. */
export function githubPage(url: unknown): string | null {
  const text = str(url);
  if (!text) return null;
  try {
    const u = new URL(text);
    return u.protocol === "https:" && u.hostname === "github.com" ? u.href : null;
  } catch {
    return null;
  }
}

export interface UpdateView {
  folders: string[];
  /** The folders as the report names them: what a plan carries. */
  raw: string[];
  installed: string;
  state: string;
  words: string;
  repo: string | null;
  repoUrl: string | null;
  latest: { name: string; date: string | null; url: string | null } | null;
  prerelease: { name: string; url: string | null } | null;
  available: boolean;
  otherSource: string | null;
  actions: CommandAction[];
}

function releaseName(release: { tag?: string | null; name?: string | null }): string {
  return visible(str(release.name) ?? str(release.tag) ?? "a release");
}

export function updateView(check: UpdateCheck, flavor: string): UpdateView {
  const rawFolders = texts(check.folders);
  const folders = rawFolders.map(visible);
  const rawFirst = rawFolders[0] ?? "";
  const state = str(check.state) ?? "not_asked";
  const repo = isObj(check.repo) ? str(check.repo.repo) : null;
  const latest = isObj(check.latest) ? check.latest : null;
  const pre = isObj(check.newer_prerelease) ? check.newer_prerelease : null;
  const available = state === "differs" && latest !== null;
  const first = folders[0] ?? "";
  const actions: CommandAction[] = [];
  if (available && rawFirst) {
    actions.push({
      label: `Update ${folders.join(", ")} to ${releaseName(latest)}`,
      ...localCommand("addons", "update", opt("flavor", flavor), "--", ...rawFolders),
      note: "Shows the plan first, then asks. The game must be closed; a snapshot is taken first and battlehoned undo puts the old files back. Saved settings are never touched.",
    });
    actions.push({
      label: `Pin ${first} at its version instead`,
      ...localCommand("addons", "pin", opt("flavor", flavor), "--", rawFirst),
      note: "Update all then leaves it alone. Pins are kept in battlehoned's data folder; nothing in the game folder changes.",
    });
  }
  return {
    folders,
    raw: rawFolders,
    installed: texts(check.installed).map(visible).join(", "),
    state,
    words: updateWords(state),
    repo: repo ? visible(repo) : null,
    repoUrl: repo && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? `https://github.com/${repo}` : null,
    latest: latest
      ? {
          name: releaseName(latest),
          date: str(latest.published_at) ? fromIso(String(latest.published_at)) : null,
          url: githubPage(latest.page_url),
        }
      : null,
    prerelease: pre ? { name: releaseName(pre), url: githubPage(pre.page_url) } : null,
    available,
    otherSource: str(check.other_source) ? visible(String(check.other_source)) : null,
    actions,
  };
}

// ─── the table ──────────────────────────────────────────────────────────────

export interface AddonRow {
  name: string;
  /** Where to read about it or get it, best first. */
  links: SourceLink[];
  title: string | null;
  path: string;
  version: string | null;
  source: string;
  chips: Chip[];
  scan: ScanDetail | null;
  size: string;
  sizeTitle: string;
  changed: string;
  changedTitle: string;
  update: UpdateView | null;
  lab: boolean;
  actions: CommandAction[];
}

/** FNV-1a, 32 bits, as 8 hex digits: a short tag for a name, not a secret. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * A folder name as a profile name may hold it: the local page's slug when
 * that is the name itself; else the slug cut to 33 and a 6-digit hash of the
 * exact name, so two folders whose slugs meet (`A B`, `A_B`) never share a
 * backup name. At most 40 characters.
 */
export function profileSlug(name: string): string {
  const slug = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 40);
  if (slug === name) return slug;
  return `${slug.slice(0, 33)}-${shortHash(name).slice(0, 6)}`;
}

/**
 * A game folder as a backup name may hold it: `_forever_` → `forever`. One
 * render stamps every folder's backups with the same time, so the folder is
 * in the name. Only a folder spelled `_<slug>_` (16 at most) maps to its bare
 * slug; any other gets a 6-digit hash of the exact name, so two folders never
 * share one.
 */
export function flavorSlug(flavor: string): string {
  const slug = flavor.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^[_.-]+|[_.-]+$/g, "");
  // Only the usual `_name_` spelling maps to its bare name; any other gets the hash.
  if (slug && flavor === `_${slug}_` && /^[A-Za-z0-9]/.test(slug) && slug.length <= 16) return slug;
  return `${slug.slice(0, 9) || "game"}-${shortHash(flavor).slice(0, 6)}`;
}

/**
 * `addon-<game folder>-<addon>-`, the start of one addon's backup name. A
 * profile name holds 64 characters at most, and the stamp takes 15 of them,
 * so a long addon slug is cut and tagged with a hash of the exact name.
 */
export function addonBackupStem(flavor: string, name: string): string {
  const f = flavorSlug(flavor);
  const room = 64 - "addon-".length - f.length - 2 - 15;
  let p = profileSlug(name);
  if (p.length > room) p = `${p.slice(0, room - 7)}-${shortHash(name).slice(0, 6)}`;
  return `addon-${f}-${p}-`;
}

/** YYYYMMDD-HHMMSS, as the local page stamps a backup's name; here in UTC. */
export function backupStamp(now: Date): string {
  return `${now.getUTCFullYear()}${two(now.getUTCMonth() + 1)}${two(now.getUTCDate())}-${two(now.getUTCHours())}${two(now.getUTCMinutes())}${two(now.getUTCSeconds())}`;
}

/** A path a report holds with a placeholder (`<ACCOUNT>`, `<HOME>`): not one to run. */
const PLACEHOLDER = /<[A-Za-z_]+>/;

interface Context {
  flavor: string;
  severalAccounts: boolean;
  stamp: string;
  /** `sv list`'s files, for each addon's saved settings; null when not synced. */
  saved: SavedFile[] | null;
}

function characterActions(addon: CheckedAddon, ctx: Context): CommandAction[] {
  const name = String(addon.name);
  return objects(addon.characters).flatMap((c): CommandAction[] => {
    const realm = str(c.realm_folder);
    const character = str(c.character_folder);
    if (!realm || !character) return [];
    const account = str(c.account);
    const who = `${realm}/${character}`;
    const options = [
      opt("character", who),
      ...(ctx.severalAccounts && account ? [opt("account", account)] : []),
      opt("flavor", ctx.flavor),
    ];
    const on = c.enabled === true;
    const off = c.enabled === false;
    if (!on && !off) return [];
    return [
      {
        label: `${on ? "Turn off" : "Turn on"} for ${visible(who)}`,
        ...localCommand("addons", on ? "disable" : "enable", ...options, "--", name),
        note: "Changes that character's AddOns.txt, as the character screen's AddOns list does. The game must be closed; battlehoned undo puts the old file back.",
        // A plan names no account: with several, the command (which does) is the way.
        plan: ctx.severalAccounts ? null : addonsPlan(who, name, on ? "disabled" : "enabled"),
      },
    ];
  });
}

function rowActions(addon: CheckedAddon, lab: boolean, update: UpdateView | null, ctx: Context): CommandAction[] {
  const name = String(addon.name);
  const path = String(addon.path);
  const actions = characterActions(addon, ctx);
  if (lab) return actions;
  if (update?.available) {
    actions.push(...update.actions);
  } else {
    actions.push({
      label: "Ask GitHub for its latest release",
      ...localCommand("addons", "updates", opt("flavor", ctx.flavor), "--", name),
      note: "Asks only when you run it. Nothing is downloaded or installed. If its TOC names no repository, add --repo OWNER/NAME.",
    });
  }
  const stem = addonBackupStem(ctx.flavor, name);
  // Its folder and every saved-data file `sv list` finds for it, as the
  // local page's backup takes them (never the game's backup copies).
  const files = (ctx.saved ?? []).filter(
    (f) => f.blizzard !== true && f.backup !== true && typeof f.addon === "string" && fold(f.addon) === fold(name) && str(f.path),
  );
  const runnable = files.map((f) => String(f.path)).filter((p) => !PLACEHOLDER.test(p));
  const held = files.length - runnable.length;
  let saved: string;
  if (ctx.saved === null) {
    saved = "No sv list report was synced, so this copy holds the addon's folder only, not its saved settings; Save a copy of all addons keeps every addon's settings.";
  } else if (held) {
    saved = `It holds the folder and ${plural(runnable.length, "saved-settings file")}; ${plural(held, "file")} under your account folder, whose name the site never receives, ${held === 1 ? "is" : "are"} left out. Save a copy of all addons keeps those.`;
  } else if (runnable.length) {
    saved = `It holds the folder and ${plural(runnable.length, "saved-settings file")} the last sync listed for it.`;
  } else {
    saved = "The last sync listed no saved-settings file for it, so it holds the folder only.";
  }
  actions.push({
    label: "Save a copy",
    ...localCommand("profile", "save", ...[path, ...runnable].map((p) => opt("subtree", p)), opt("flavor", ctx.flavor), "--", `${stem}${ctx.stamp}`),
    note: `Keeps a copy in battlehoned's own store; it reads the game folder only. ${saved} The name ends in this page's time (UTC).`,
  });
  actions.push({
    label: "Restore a copy you kept",
    ...localCommand("profile", "list"),
    note: `Lists the copies you kept; this addon's are named ${stem}<date>-<time>. Put one back with the profile apply command, giving that copy's name after --: it shows the plan first, the game must be closed, a snapshot is taken first and battlehoned undo reverses it.`,
  });
  return actions;
}

// ─── issues ─────────────────────────────────────────────────────────────────

export interface IssueItem {
  name: string;
  text: string;
  fix?: CommandAction;
}

export interface IssueGroup {
  id: string;
  heading: string;
  /** What the issue means, in a sentence or two. */
  meaning: string;
  items: IssueItem[];
  after?: string;
  fixes: CommandAction[];
}

export interface IssuesView {
  notes: string[];
  errors: string[];
  summary: string | null;
  groups: IssueGroup[];
}

const REINSTALL =
  "If the addon is installed again it reads this file again, so deleting it loses those settings.";
const UNREAD_LOSS =
  "If the game cannot load such a file either, whatever saved it (an addon, or the game's own interface) finds no saved settings, and most addons then start from their defaults; the game saves what it then holds over the file at the next logout or /reload (not yet confirmed).";
const UNREAD_COPY = "battlehoned snap create keeps a copy of each listed file, and of its .lua.bak, as it is now.";
const UNREAD_TOO_LARGE =
  "battlehoned did not check a file past its limits; that says nothing about whether the game loads it.";
const UNREAD_BACKUP =
  "This is the game's backup copy, which it does not load; it is replaced at a later save (not yet confirmed).";

function madeText(addon: CheckedAddon, clientInterface: number | null): string {
  const tocs = addon.out_of_date === true ? objects(addon.tocs).slice(0, 1) : counted(addon);
  const numbers = [
    ...new Set(tocs.flatMap((t) => (Array.isArray(t.interface_versions) ? t.interface_versions : []).filter((n) => num(n) !== null))),
  ];
  const written = tocs.map((t) => str(t.interface)).filter((v): v is string => v !== null).map(visible);
  const listed = numbers.length ? numbers.map(String) : written;
  const lists = listed.length
    ? `lists ${listed.length === 1 ? "interface" : "interfaces"} ${listed.join(", ")}`
    : "lists another interface";
  const game = clientInterface === null ? "unknown" : String(clientInterface);
  const older = numbers.length > 0 && clientInterface !== null && numbers.every((n) => n < clientInterface);
  return older
    ? `${lists}; this game is ${game}, so the game lists it as out of date.`
    : `${lists}, made for another game version; this game is ${game}.`;
}

function needsText(addon: CheckedAddon): string {
  const missing = texts(addon.missing_dependencies).map(visible);
  const unloadable = texts(addon.unloadable_dependencies).map(visible);
  const parts: string[] = [];
  if (missing.length) {
    parts.push(`needs ${missing.join(", ")}, which ${missing.length === 1 ? "is" : "are"} not installed`);
  }
  if (unloadable.length) {
    parts.push(
      `${parts.length ? "and " : "needs "}${unloadable.join(", ")}, ${
        unloadable.length === 1
          ? "which is installed but cannot load: its folder has no TOC file named after it"
          : "which are installed but cannot load: their folders have no TOC file named after them"
      }`,
    );
  }
  return `${parts.join(" ")}.`;
}

function uncheckedText(addon: CheckedAddon, clientInterface: number | null): string | null {
  if (addon.selection === "no_toc") return "has no TOC file named after its folder, so the game does not load it.";
  const tocs = counted(addon);
  const unread = tocs.find((t) => t.interface_status === "unread");
  if (unread) {
    const why = str(unread.error) ? `: ${visible(String(unread.error))}` : "";
    return `has a TOC file battlehoned could not read${why}.`;
  }
  const bare = tocs.find((t) => t.interface_status === "none");
  if (bare) {
    return bare.partial === true
      ? "has no Interface line in the part of its TOC file battlehoned read."
      : "has no Interface line in its TOC file.";
  }
  if (clientInterface === null) return null;
  return "could not be checked against this game.";
}

function countLine(all: number, current: number, unchecked: number): string {
  if (all === 0) return "No addons are installed.";
  if (current === all) {
    return all === 1 ? "Your one addon is current for this game version." : `All ${grouped(all)} addons are current for this game version.`;
  }
  const left = unchecked ? `; ${grouped(unchecked)} could not be checked.` : ".";
  return `${grouped(current)} of ${grouped(all)} ${all === 1 ? "addon is" : "addons are"} current for this game version${left}`;
}

export function issuesView(r: FlavorReports): IssuesView {
  const flavor = r.flavor;
  const check = r.check?.check;
  const addons = check ? objects(check.addons).filter((a) => str(a.name) && str(a.path)) : null;
  const clientInterface = num(check?.client_interface);
  const view: IssuesView = { notes: [], errors: [], summary: null, groups: [] };
  if (addons === null) {
    view.errors.push("No addons check was synced for this game folder.");
  } else if (clientInterface === null) {
    view.notes.push("battlehoned cannot tell which addons are out of date: it cannot work out this game's interface version.");
  }
  const list = addons ?? [];
  const late = list.filter(isLate);
  const needy = list.filter(needsSomething);
  const current = list.filter(isCurrent);
  const unchecked = list.filter((a) => !isCurrent(a) && !isLate(a));
  if (addons !== null && clientInterface !== null) view.summary = countLine(list.length, current.length, unchecked.length);

  if (late.length) {
    view.groups.push({
      id: "late",
      heading: "Made for another game version",
      meaning:
        "Its TOC file lists an interface other than this game's. The interface is a compatibility label taken from the patch number, not a sign the addon is broken: many such addons still work.",
      items: late.map((a) => ({ name: visible(String(a.name)), text: madeText(a, clientInterface) })),
      after: 'The game skips these unless "Load out of date AddOns" is ticked in its AddOns list (not yet confirmed).',
      fixes: [
        {
          label: "Load out of date addons",
          ...localCommand("cvar", "set", opt("flavor", flavor), "--", "checkAddonVersion", "0"),
          note: "Ticks the game's \"Load out of date AddOns\" box in WTF/Config.wtf. The game must be closed; battlehoned undo puts the old file back.",
        },
      ],
    });
  }
  if (needy.length) {
    view.groups.push({
      id: "needs",
      heading: "Needs an addon that will not load",
      meaning:
        "Its TOC requires another addon (RequiredDeps or Dependencies) that is not installed or cannot load, so the game does not load this one either.",
      items: needy.map((a) => {
        const missing = texts(a.missing_dependencies);
        const first = missing[0];
        const item: IssueItem = { name: visible(String(a.name)), text: needsText(a) };
        if (first) {
          item.fix = {
            label: `Install ${visible(first)} from GitHub`,
            ...localCommand("addons", "install", opt("repo", "OWNER/NAME"), opt("flavor", flavor), "--", first),
            note: `Replace OWNER/NAME with ${visible(first)}'s GitHub repository; if it is not on GitHub, get it where you get your addons. Shows the plan first; nothing in the archive is run.`,
          };
        }
        return item;
      }),
      fixes: [],
    });
  }
  const uncheckedItems = unchecked
    .map((a) => {
      const text = uncheckedText(a, clientInterface);
      return text === null ? null : { name: visible(String(a.name)), text };
    })
    .filter((x): x is IssueItem => x !== null);
  if (uncheckedItems.length) {
    view.groups.push({
      id: "unchecked",
      heading: "Could not be checked",
      meaning: "battlehoned could not compare these with this game's interface, so it cannot say whether the game loads them.",
      items: uncheckedItems,
      fixes: [],
    });
  }
  const partial = list.filter((a) => counted(a).some((t) => t.partial === true));
  if (partial.length) {
    view.groups.push({
      id: "partial",
      heading: "TOC files read in part",
      meaning: "A TOC file too large to read whole was judged by the lines before its file list.",
      items: partial.map((a) => ({
        name: visible(String(a.name)),
        text: "has a TOC file too large to read whole; only the lines before its file list were read, and anything it declares after them was not seen.",
      })),
      fixes: [],
    });
  }

  if (r.unreadable === null) {
    view.errors.push("No list of unreadable saved data was synced for this game folder.");
  } else {
    const unread = objects(r.unreadable.read_failures).filter((f) => str(f.path) && typeof f.reason === "string");
    if (unread.length) {
      const loss = unread.some((f) => f.backup !== true && (f.kind === "refused" || f.kind === "not_opened"));
      view.groups.push({
        id: "unread",
        heading: "Saved data battlehoned could not read",
        meaning:
          "battlehoned reads saved data as data and never runs it, and it is stricter than the game in places, so a file listed here may still load in the game.",
        items: unread.map((f) => ({
          name: visible(String(f.path)),
          text: `${visible(String(f.reason))}.${f.backup === true ? ` ${UNREAD_BACKUP}` : ""}`,
        })),
        after: loss ? `${UNREAD_LOSS} ${UNREAD_COPY}` : unread.some((f) => f.kind === "too_large") ? UNREAD_TOO_LARGE : undefined,
        fixes: loss
          ? [{ label: "Keep a copy of them first", ...localCommand("snap", "create", opt("flavor", flavor)), note: "Reads the game folder only; the copy goes to battlehoned's own store." }]
          : [],
      });
    }
  }

  if (r.orphans === null) {
    view.errors.push("No list of saved data without an addon was synced for this game folder.");
  } else {
    const files = objects(r.orphans.files).filter((f) => str(f.path));
    if (files.length) {
      const removable = new Set<string>();
      view.groups.push({
        id: "orphans",
        heading: "Saved data no installed addon declares",
        meaning:
          "Settings an addon saved, usually one you have since removed. They do nothing while no addon reads them, so removing them only frees space and tidies the folder.",
        items: files.map((f) => {
          const name = str(f.addon);
          let why: string;
          if (addons === null || !name) {
            why = "no installed addon declares it.";
          } else {
            const folder = addons.find((a) => fold(String(a.name)) === fold(name));
            const scope = f.scope === "character" ? "per-character" : "account-wide";
            why = folder
              ? `${visible(String(folder.name))} is installed but does not declare ${scope} saved data.`
              : `no addon named ${visible(name)} is installed.`;
          }
          const size = num(f.size) === null ? "" : ` (${plural(Number(f.size), "byte")})`;
          const previous = f.backup === true ? ", the previous save" : "";
          const item: IssueItem = { name: visible(String(f.path)), text: `${size}${previous}: ${why}`.replace(/^: /, "") };
          if (name !== null && !removable.has(fold(name))) {
            removable.add(fold(name));
            item.fix = {
              label: `Remove ${visible(name)}'s saved data`,
              ...localCommand("sv", "remove-orphans", opt("addon", name), opt("flavor", flavor)),
              note: "Shows the plan first. The game must be closed; a snapshot is taken first and battlehoned undo puts every file back.",
            };
          }
          return item;
        }),
        after: REINSTALL,
        fixes: [
          {
            label: "Remove all of them",
            ...localCommand("sv", "remove-orphans", opt("flavor", flavor)),
            note: "Shows the plan first. The game must be closed; a snapshot is taken first and battlehoned undo puts every file back.",
          },
        ],
      });
    }
  }
  return view;
}

// ─── crashes ────────────────────────────────────────────────────────────────

const CRASH_STATES: Record<string, string> = {
  too_large: "too large to read",
  not_read: "not read",
  not_text: "not text battlehoned can read",
  link: "a link, which battlehoned does not follow",
  not_a_file: "not a file",
  unreadable: "could not be read",
};

export interface CrashItem {
  when: string;
  what: string;
  file: string;
}

export interface CrashesView {
  /** A line that stands instead of the list, or above it. */
  said: string | null;
  error: boolean;
  items: CrashItem[];
  more: string[];
}

export function crashItem(report: CrashFile): CrashItem {
  const time = str(report.time);
  const when = time ? visible(time.replace("T", " ")) : "no date in its name";
  const text = isObj(report.text) ? report.text : null;
  let what: string;
  if (text) {
    const pid = num(text.process_id) ?? num(report.name_process_id);
    const odd = num(text.unclassified) ?? 0;
    const past = num(text.tail_lines) ?? 0;
    what =
      (str(text.exception) ? visible(String(text.exception)) : "no Exception line") +
      (pid === null ? "" : `, process ${pid}`) +
      (odd ? `, ${plural(odd, "line")} battlehoned does not recognise` : "") +
      (past ? `, ${grouped(past)} more ${past === 1 ? "line" : "lines"} past battlehoned's limit, not read` : "");
  } else {
    const state = str(report.state) ?? "";
    what = CRASH_STATES[state] ?? "not read";
    if (str(report.detail)) what += ` (${visible(String(report.detail))})`;
  }
  return { when, what, file: visible(txt(report.file)) };
}

export function crashesView(r: FlavorReports): CrashesView {
  const data = r.crashes?.crashes;
  if (!isObj(data) || !Array.isArray(data.reports)) {
    return { said: "No crash report list was synced for this game folder.", error: true, items: [], more: [] };
  }
  if (data.folder_state === "missing") {
    return { said: "No Errors folder. A crash may not always leave a report here.", error: false, items: [], more: [] };
  }
  if (data.folder_state !== "read") {
    const detail = str(data.folder_detail);
    return {
      said: `battlehoned could not read the Errors folder${detail ? `: ${visible(detail)}` : ""}.`,
      error: true,
      items: [],
      more: [],
    };
  }
  const reports = objects(data.reports).filter((x) => typeof x.file === "string");
  if (!reports.length) {
    return { said: "No reports in Errors/. A crash may not always leave one here.", error: false, items: [], more: [] };
  }
  const more: string[] = [];
  const notRead = num(data.not_read) ?? 0;
  const leftOut = num(data.left_out) ?? 0;
  if (notRead) more.push(`${grouped(notRead)} not read: battlehoned's limit on what it reads from this folder was reached`);
  if (leftOut) more.push(`and ${grouped(leftOut)} older, not read`);
  return {
    said: "The reports the game left in Errors/, newest first. They name no addon, so nothing here ties a crash to one.",
    error: false,
    items: reports.map(crashItem),
    more,
  };
}

// ─── errors and resource use ───────────────────────────────────────────────

export interface ErrorItem {
  count: number;
  where: string;
  message: string;
  seen: string;
  stack: string | null;
}

export interface ErrorGroupView {
  name: string;
  count: number;
  errors: ErrorItem[];
}

export interface UsageItem {
  name: string;
  memory: string;
  peak: string;
  cpu: string | null;
  /** The share of the heaviest addon's memory, 0 to 1, for the bar. */
  share: number;
}

export interface RuntimeView {
  /** Why the errors half has nothing to show: its report was not synced. */
  errorsError: string | null;
  /** Why the usage half has nothing to show: its report was not synced. */
  usageError: string | null;
  groups: ErrorGroupView[];
  errorsSaid: string | null;
  handlerNotes: string[];
  usage: UsageItem[];
  usageSaid: string;
  caveat: string;
}

const HANDLER_WORDS: Record<string, string> = {
  replaced: "replaced later by another addon's",
  missing: "not available in this game",
  "not set": "not set (paused)",
};

function errorItem(error: KeptError): ErrorItem {
  const file = str(error.file);
  const where = file ? `${visible(file)}:${num(error.line) ?? "?"}` : "no file named";
  const chars = texts(error.characters).map(visible);
  const message = str(error.message) ?? "";
  return {
    count: num(error.count) ?? 0,
    where,
    message: visible(message.split("\n")[0] ?? ""),
    seen: `last seen ${fromSeconds(error.last_seen)}${chars.length ? `, on ${chars.join(", ")}` : ""}${error.clipped === true ? "; cut to Battlehoned's limit" : ""}`,
    stack: str(error.stack) ? String(error.stack).split("\n").map(visible).join("\n") : null,
  };
}

function groupView(group: ErrorGroup): ErrorGroupView {
  const addon = str(group.addon);
  return {
    name: addon
      ? `${visible(addon)}${group.interface === true ? " (the game's own interface)" : ""}`
      : "No addon folder named in the message or stack",
    count: num(group.count) ?? 0,
    errors: objects(group.errors).map(errorItem),
  };
}

export function runtimeView(r: FlavorReports): RuntimeView {
  const errors = r.errors?.errors;
  const usage = r.usage?.usage;
  const caveat =
    "Each memory sample may cause a brief stutter (not yet confirmed). scriptProfile costs frame rate while on; turn it off with /console scriptProfile 0 and a /reload.";
  // Each half stands alone: a report missing on one side never hides the other.
  const errorsOk = isObj(errors) && Array.isArray(errors.groups);
  const usageOk = isObj(usage) && Array.isArray(usage.addons);
  const groups = errorsOk ? objects(errors.groups).map(groupView) : [];
  const records = errorsOk ? objects(errors.records) : [];
  let errorsSaid: string | null = null;
  if (errorsOk && !groups.length) {
    errorsSaid = records.some((x) => x.state === "kept")
      ? "No addon errors kept."
      : "No character's saved data holds addon errors yet. battlehoned addon install lab updates the Battlehoned addon; then play, and log out or type /reload.";
  }
  const handlerNotes: string[] = [];
  for (const rec of records) {
    const handler = str(rec.handler);
    if (rec.state === "kept" && handler && handler !== "chained") {
      handlerNotes.push(
        `${visible(txt(rec.character))}: ${
          handler === "refused"
            ? "another addon (BugGrabber, if installed) keeps the error handler; Battlehoned records no errors this session; that addon still shows them."
            : `Battlehoned's error handler was ${HANDLER_WORDS[handler] ?? "not set"}.`
        }`,
      );
    }
  }
  const rows = usageOk ? objects(usage.addons) : [];
  const heaviest = Math.max(1, ...rows.map((row) => num(row.kib) ?? 0));
  let usageSaid: string;
  if (!usageOk) {
    usageSaid = "";
  } else if (!rows.length) {
    usageSaid = usage.on
      ? "Sampling is on; the game writes the samples at the next logout or /reload."
      : "No samples kept. Type /battlehoned resources on in the game, play a few minutes out of combat, and log out or type /reload.";
  } else {
    const cpu =
      usage.cpu === "on"
        ? str(usage.cpu_absent)
          ? "; CPU not sampled: this game gives addons no CPU figures."
          : ""
        : usage.cpu === "off"
          ? "; CPU not sampled: the game's scriptProfile setting was off."
          : "; whether CPU could be sampled is not known.";
    usageSaid = `${plural(num(usage.samples) ?? 0, "sample")} on ${visible(str(usage.character) ?? "")}, to ${fromSeconds(usage.last_at)}${cpu}`;
  }
  return {
    errorsError: errorsOk ? null : "No addons errors report was synced for this game folder.",
    usageError: usageOk ? null : "No addons usage report was synced for this game folder.",
    groups,
    errorsSaid,
    handlerNotes,
    usage: rows.map((row) => {
      const kib = num(row.kib) ?? 0;
      const cpu = num(row.cpu_ms_per_minute);
      return {
        name: visible(str(row.name) ?? ""),
        memory: formatKib(kib),
        peak: formatKib(num(row.peak_kib) ?? 0),
        cpu: cpu === null ? null : `${grouped(cpu)} ms a minute`,
        share: Math.min(1, kib / heaviest),
      };
    }),
    usageSaid,
    caveat,
  };
}

// ─── one game folder ────────────────────────────────────────────────────────

export interface FlavorView {
  flavor: string;
  clientVersion: string | null;
  clientInterface: number | null;
  rows: AddonRow[] | null;
  tableSaid: string | null;
  scanSaid: string | null;
  toolbar: CommandAction[];
  issues: IssuesView;
  updates: UpdateView[] | null;
  updatesAvailable: number;
  crashes: CrashesView;
  runtime: RuntimeView;
  missing: ({ kind: ReportKind } & LocalCommand)[];
  counts: { addons: number; issues: number; flagged: number; errors: number; crashes: number; updates: number };
}

function sourceOf(r: FlavorReports, name: string): { source: string; lab: boolean } {
  const sources = r.list?.sources;
  if (!isObj(sources)) return { source: "", lab: false };
  const folder = objects(sources.folders).find((f) => f.folder === name);
  if (!folder) return { source: "", lab: false };
  if (folder.lab_addon === true) return { source: "battlehoned", lab: true };
  const records = objects(sources.records);
  const claimed = objects(folder.claims)
    .map((c) => records.find((x) => x.manager === c.manager && x.record_id === c.record_id))
    .filter((x) => x !== undefined);
  if (claimed.length) {
    return {
      source: [
        ...new Set(
          claimed.map((x) => {
            const app = visible(str(x.manager) ?? "an addon app");
            const site = x.provider_known !== false && str(x.provider) ? visible(String(x.provider)) : null;
            return site && site !== app ? `${site} (${app})` : app;
          }),
        ),
      ].join(", "),
      lab: false,
    };
  }
  return { source: folder.unclaimed === true ? "By hand or another app" : "", lab: false };
}

function sizeOf(r: FlavorReports, name: string): Pick<AddonRow, "size" | "sizeTitle" | "changed" | "changedTitle"> {
  const size = objects(r.list?.sizes).find((s) => s.folder === name);
  if (!size) return { size: "", sizeTitle: "", changed: "", changedTitle: "" };
  const bytes = num(size.bytes);
  const changed = num(size.changed_ns);
  const when = changed === null ? null : fromNs(changed);
  return {
    size: bytes === null ? "not read" : `${formatSize(bytes)}${size.complete === false ? " or more" : ""}`,
    sizeTitle:
      bytes === null
        ? "battlehoned stopped at its limit of entries before this folder"
        : `${plural(bytes, "byte")} in ${plural(num(size.files) ?? 0, "file")}${size.complete === false ? "; battlehoned could not look at all of it" : ""}`,
    changed: when?.day ?? "",
    changedTitle: when ? `Newest file time on disk: ${when.full}` : "",
  };
}

/** The scan's notes, in their fixed order: [API left out], flags, limits, API. */
function scanNotes(notes: string[]): { noApi: string | null; flags: string | null; limits: string | null; api: string | null } {
  const [flags, limits, api] = notes.length >= 3 ? notes.slice(-3) : [null, null, null];
  return { noApi: notes.length > 3 ? (notes[0] ?? null) : null, flags: flags ?? null, limits: limits ?? null, api: api ?? null };
}

/** The `## X-…` fields of an addon's TOC files, as `addons list` read them. */
function tocFields(r: FlavorReports, name: string): [string, string][] {
  const listed = objects(r.list?.addons).find((a) => a.name === name);
  return objects(listed?.tocs).flatMap((toc) =>
    objects(toc.document?.lines).flatMap((entry): [string, string][] => {
      const line = entry as { kind?: unknown; key?: unknown; value?: unknown };
      const key = str(line.key);
      const value = str(line.value);
      return line.kind === "directive" && key && value ? [[key, value]] : [];
    }),
  );
}

/** `now` stamps the backup names, as the local page stamps them at the click. */
export function flavorView(r: FlavorReports, now: Date = new Date()): FlavorView {
  const stamp = backupStamp(now);
  const flavor = r.flavor;
  const check = r.check?.check;
  const clientInterface = num(check?.client_interface);
  const addons = check ? objects(check.addons).filter((a) => str(a.name) && str(a.path)) : null;
  const accounts = new Set(objects(check?.addons_txt).map((l) => l.account).filter((a) => typeof a === "string"));
  const svList = r.svList;
  const ctx: Context = {
    flavor,
    severalAccounts: accounts.size > 1,
    stamp,
    saved: svList ? objects(svList.files) : null,
  };

  const scan = r.scan?.scan;
  const scanned = isObj(scan) ? objects(scan.addons) : null;
  const apiRead = isObj(scan) && isObj(scan.api) && scan.api.state === "read";
  const notes = scanNotes(texts(r.scan?.notes));

  const updates = r.updates ? objects(r.updates.checks).map((c) => updateView(c, flavor)) : null;

  const rows =
    addons?.map((addon): AddonRow => {
      const name = String(addon.name);
      const { source, lab: labSource } = sourceOf(r, name);
      const lab = labSource || LAB_ADDON.has(fold(name));
      const chips = checkChips(addon, clientInterface);
      const health = scanned?.find((a) => a.name === name) ?? scanned?.find((a) => fold(String(a.name)) === fold(name));
      const scanned1 = health ? scanView(health, apiRead, notes.limits) : null;
      if (scanned1) chips.push(scanned1.chip);
      const update = updates?.find((u) => u.folders.some((f) => fold(f) === fold(name))) ?? null;
      if (update?.available && update.latest) {
        chips.push({ kind: "update", text: "Update available", title: `${update.latest.name} on GitHub; this folder's TOC gives ${update.installed || "no version"}` });
      }
      return {
        name: visible(name),
        links: sourceLinks(name, tocFields(r, name), update?.repoUrl ?? null),
        title: addonTitle(addon),
        path: visible(String(addon.path)),
        version: addonVersion(addon),
        source,
        chips,
        scan: scanned1?.detail ?? null,
        ...sizeOf(r, name),
        update,
        lab,
        actions: rowActions(addon, lab, update, ctx),
      };
    }) ?? null;

  let scanSaid: string | null = null;
  if (scanned) {
    const flagged = scanned.filter((a) => flagCounts(a).length > 0).length;
    let caveat: string | null;
    if (!apiRead) {
      const why = isObj(scan) && isObj(scan.api) ? str(scan.api.reason) : null;
      const said = notes.noApi?.replace(/\s*\(--json says why\)/, "") ?? null;
      caveat = said ? (why ? `${said.replace(/\.$/, "")} (${visible(why)}).` : said) : why ? visible(why) : null;
    } else {
      const flaggedCall = scanned.some((a) => flagCounts(a).some(([k]) => k === "api_not_documented"));
      caveat = flaggedCall ? notes.api : notes.flags;
    }
    scanSaid = `Scanned: ${plural(scanned.length, "addon")}, ${flagged ? `${grouped(flagged)} with flags.` : "nothing flagged."}${caveat ? ` ${visible(caveat)}` : ""}`;
  }

  const toolbar: CommandAction[] = [
    {
      label: "Update all",
      ...localCommand("addons", "update", "--all", opt("flavor", flavor)),
      note: "Asks GitHub, then shows the plan for every addon battlehoned installed whose latest release differs. Pinned addons and ones installed by hand or another app are left alone.",
    },
    {
      label: "Check for updates",
      ...localCommand("addons", "updates", "--all", opt("flavor", flavor)),
      note: "Asks GitHub only when you run it; nothing is downloaded. The next sync brings the answer here.",
    },
    {
      label: "Scan the addons",
      ...localCommand("addons", "scan", opt("flavor", flavor)),
      note: "Reads every addon's Lua and TOC files as text, never runs them. It can take a minute.",
    },
    {
      label: "Save a copy of all addons",
      ...localCommand("profile", "save", "--preset=addons", opt("flavor", flavor), "--", `addons-${flavorSlug(flavor)}-${stamp}`),
      note: "Keeps every addon, AddOns.txt and the addons' saved settings in battlehoned's own store; never the lab-addon. It reads the game folder only.",
    },
    {
      label: "Restore all addons",
      ...localCommand("profile", "list"),
      note: `Lists the copies you kept; copies of every addon from this game folder are named addons-${flavorSlug(flavor)}-<date>-<time>. Put one back with the profile apply command, giving that copy's name after --: it shows the plan first, removes addons installed since the copy and undoes updates since. The game must be closed; battlehoned undo reverses it.`,
    },
  ];

  const issues = issuesView(r);
  const crashes = crashesView(r);
  const runtime = runtimeView(r);
  const missing = (Object.keys(REPORT_COMMANDS) as ReportKey[])
    .filter((k) => r[k] === null)
    .map((k) => ({ kind: REPORT_KIND_OF[k], ...localCommand(...REPORT_COMMANDS[k], opt("flavor", flavor), "--json") }));

  return {
    flavor: visible(flavor),
    clientVersion: str(check?.client_version) ? visible(String(check?.client_version)) : null,
    clientInterface,
    rows,
    tableSaid: rows === null ? "No addons check was synced for this game folder." : rows.length ? null : "No addons are installed.",
    scanSaid,
    toolbar,
    issues,
    updates,
    updatesAvailable: updates?.filter((u) => u.available).length ?? 0,
    crashes,
    runtime,
    missing,
    counts: {
      addons: rows?.length ?? 0,
      issues: issues.groups.reduce((n, g) => n + g.items.length, 0),
      flagged: rows?.filter((row) => row.chips.some((c) => c.kind === "flagged")).length ?? 0,
      errors: runtime.groups.reduce((n, g) => n + g.count, 0),
      crashes: crashes.items.length,
      updates: updates?.filter((u) => u.available).length ?? 0,
    },
  };
}

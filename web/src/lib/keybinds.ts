/**
 * The Keybinds page's mappers (M26-13): the keyboard map, the macros, the
 * macro check, the coach's findings, the macros on no action bar and the
 * cheat sheet, each from the synced reports `binds list`, `binds coach`,
 * `macros list` and `macros check` (M26-11). Pure functions, unit-tested in
 * tests/unit/keybinds.test.ts; nothing here reads a file or the network.
 *
 * As the character page does, the site reimplements no parser and judges
 * nothing itself: every finding is the local report's. What a key holds is
 * the bindings file's line (`binds list`), with the spell the coach found on
 * it (`binds coach`, through the lab-addon's record of the action bars).
 * Every text handed to a page has been through `visible`; a raw text is
 * kept beside it only where an edit or a copy needs it (a key, a command, a
 * macro body), and `copySafe` decides whether it may be copied or edited.
 *
 * The edits the page offers become a proposal (proposal.ts); nothing here
 * or there writes anywhere.
 */

import BINDING_NAMES from "./bindingNames.json";
import type { CharBindsReport } from "@/generated/reports";
import type { PlanRecord } from "./planstate";
import type { BindsCoachReport, BindsReport, CharSpellsReport, MacrosCheckReport, MacrosReport } from "./reports";
import { arr, num, rec, str } from "./character";
import { copySafe, visible } from "./safetext";

/** A list of objects, each read with `rec`. */
function recs(v: unknown): Record<string, unknown>[] {
  return arr(v).map(rec);
}

// ─── keys ────────────────────────────────────────────────────────────────────

/** The modifiers the game writes, in its order; an L or R form is its own. */
export const MODIFIERS = ["ALT", "LALT", "RALT", "CTRL", "LCTRL", "RCTRL", "SHIFT", "LSHIFT", "RSHIFT", "META", "LMETA", "RMETA"];

/** The layers the map draws, one modifier each, as the local Keybinds view. */
export const LAYERS = [
  { id: "none", mod: "", label: "No modifier" },
  { id: "shift", mod: "SHIFT", label: "Shift" },
  { id: "ctrl", mod: "CTRL", label: "Ctrl" },
  { id: "alt", mod: "ALT", label: "Alt" },
] as const;

export type LayerId = (typeof LAYERS)[number]["id"];

/** One key cap: the name the game writes, what the cap says, its width class. */
export interface Cap {
  key: string;
  label: string;
  width?: "w15" | "w2" | "w25" | "w6";
}

function caps(...names: (string | [string, string, Cap["width"]?] | null)[]): (Cap | null)[] {
  return names.map((n) => {
    if (n === null) return null;
    if (typeof n === "string") return { key: n, label: n };
    return n[2] ? { key: n[0], label: n[1], width: n[2] } : { key: n[0], label: n[1] };
  });
}

/**
 * The drawing, in the local view's order (page.js `KB_GROUPS`): groups of
 * rows of caps, a null being a gap. A key the game writes that is not drawn
 * is listed under the map, never dropped.
 */
export const KEY_GROUPS: { id: string; title: string; rows: (Cap | null)[][] }[] = [
  {
    id: "main",
    title: "Keyboard",
    rows: [
      caps(["ESCAPE", "Esc"], null, "F1", "F2", "F3", "F4", null, "F5", "F6", "F7", "F8", null, "F9", "F10", "F11", "F12"),
      caps("`", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "=", ["BACKSPACE", "Backspace", "w2"]),
      caps(["TAB", "Tab", "w15"], "Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P", "[", "]", ["\\", "\\", "w15"]),
      caps(["CAPSLOCK", "Caps", "w2"], "A", "S", "D", "F", "G", "H", "J", "K", "L", ";", "'", ["ENTER", "Enter", "w2"]),
      caps(["Z", "Z", "w25"], "X", "C", "V", "B", "N", "M", ",", ".", "/"),
      caps(["SPACE", "Space", "w6"]),
    ],
  },
  {
    id: "nav",
    title: "Arrows and editing keys",
    rows: [
      caps(["PRINTSCREEN", "PrtSc"], ["SCROLLLOCK", "ScrLk"], ["PAUSE", "Pause"]),
      caps(["INSERT", "Ins"], ["HOME", "Home"], ["PAGEUP", "PgUp"]),
      caps(["DELETE", "Del"], ["END", "End"], ["PAGEDOWN", "PgDn"]),
      caps(null, ["UP", "Up"], null),
      caps(["LEFT", "Left"], ["DOWN", "Down"], ["RIGHT", "Right"]),
    ],
  },
  {
    id: "pad",
    title: "Number pad",
    rows: [
      caps(["NUMLOCK", "Num"], ["NUMPADDIVIDE", "/"], ["NUMPADMULTIPLY", "*"], ["NUMPADMINUS", "-"]),
      caps(["NUMPAD7", "7"], ["NUMPAD8", "8"], ["NUMPAD9", "9"], ["NUMPADPLUS", "+"]),
      caps(["NUMPAD4", "4"], ["NUMPAD5", "5"], ["NUMPAD6", "6"]),
      caps(["NUMPAD1", "1"], ["NUMPAD2", "2"], ["NUMPAD3", "3"]),
      caps(["NUMPAD0", "0", "w2"], ["NUMPADDECIMAL", "."]),
    ],
  },
  {
    id: "mouse",
    title: "Mouse",
    rows: [
      caps(["BUTTON1", "Left button", "w2"], ["BUTTON3", "Middle button", "w2"], ["BUTTON2", "Right button", "w2"]),
      caps(["MOUSEWHEELUP", "Wheel up", "w2"], ["MOUSEWHEELDOWN", "Wheel down", "w2"]),
      caps(["BUTTON4", "Button 4", "w2"], ["BUTTON5", "Button 5", "w2"]),
    ],
  },
];

const DRAWN: Cap[] = KEY_GROUPS.flatMap((g) => g.rows.flatMap((r) => r.filter((c): c is Cap => c !== null)));
const DRAWN_KEYS = new Set(DRAWN.map((c) => c.key));
const DRAWN_ORDER = new Map(DRAWN.map((c, i) => [c.key, i]));

/**
 * A key's modifiers and the key under them, as page.js's `kbSplit`:
 * "CTRL-SHIFT-1" is {mods: ["CTRL", "SHIFT"], base: "1"}; "CTRL--" is
 * {mods: ["CTRL"], base: "-"}.
 */
export function splitKey(key: string): { mods: string[]; base: string } {
  const mods: string[] = [];
  let rest = key;
  for (;;) {
    const at = rest.indexOf("-");
    if (at <= 0 || at === rest.length - 1) break;
    const mod = rest.slice(0, at);
    if (!MODIFIERS.includes(mod)) break;
    mods.push(mod);
    rest = rest.slice(at + 1);
  }
  return { mods, base: rest };
}

/** The layer a key is drawn on, or null when no layer draws it. */
export function layerOf(key: string): LayerId | null {
  const { mods, base } = splitKey(key);
  if (!DRAWN_KEYS.has(base) || mods.length > 1) return null;
  const layer = LAYERS.find((l) => l.mod === (mods[0] ?? ""));
  return layer ? layer.id : null;
}

export function fullKey(layer: LayerId, base: string): string {
  const mod = LAYERS.find((l) => l.id === layer)?.mod ?? "";
  return mod ? `${mod}-${base}` : base;
}

/**
 * Whether a key name is one a proposal may name (the `key` rule of
 * `battlehoned.proposal`, checked again there): modifiers, then one
 * printable non-space ASCII character that is not lower case, `"` or `|`,
 * or an upper-case name such as `F12`. A key outside this (the report's
 * text, shown as codes) is drawn but never offered for a change.
 */
export function proposableKey(key: string): boolean {
  if (key.length === 0 || key.length > 64) return false;
  const { base } = splitKey(key);
  if (/^[A-Z][A-Z0-9]{1,31}$/.test(base)) return true;
  return base.length === 1 && /^[!-~]$/.test(base) && !/[a-z"|]/.test(base);
}

/**
 * Whether a command may be bound by a proposal: a plain upper-case binding
 * command, as the lab-addon's record keeps them. A key bound straight to a
 * spell, an item or a macro ("SPELL Fear") is shown, and may be unbound, but
 * is never offered as a command to bind.
 */
export function bindableCommand(command: string): boolean {
  return /^[A-Z0-9_]{1,128}$/.test(command) && command !== "NONE";
}

// ─── what a key says about the game ──────────────────────────────────────────

/** The mark on a key where the game and the saved file part, with its word; never colour alone. */
export const KEY_MARKS = {
  differs: { sign: "≠", word: "differs", legend: "differs from the game when you last played" },
  updated: { sign: "↻", word: "updated", legend: "updated since you last played" },
} as const;

export function keyMark(row: KeyRow): (typeof KEY_MARKS)[keyof typeof KEY_MARKS] | null {
  if (row.sentSince) return KEY_MARKS.updated;
  return row.gameHeld !== null ? KEY_MARKS.differs : null;
}

const held = (row: KeyRow): string => (row.gameHeld ?? []).map(commandWords).join(" and ");

/**
 * A turned-off key in words. Where the game still held something on it, it is
 * not said to do nothing: only that the saved file turns it off.
 */
export function offWords(row: KeyRow): string {
  if (!row.gameHeld?.length) return TURNED_OFF;
  return row.sentSince
    ? "Turned off in the saved file. A change you sent was applied after you last played."
    : `Turned off in the saved file. The game had ${held(row)} here when you last played.`;
}

/** What the key's detail says beside what it holds; null when there is nothing to add. */
export function keyStory(row: KeyRow): string | null {
  // `offWords` has said it.
  if (row.kind === "cleared" && row.gameHeld?.length) return null;
  if (row.sentSince) return "A change you sent was applied after you last played; this shows what the saved file says now.";
  if (row.gameHeld !== null) {
    const file = row.kind === "cleared" ? "it is turned off" : commandWords(row.command ?? "");
    const had = row.gameHeld.length ? `The game had ${held(row)} here` : "The game did not have this here";
    return `${had} when you last played; the file says ${file}.`;
  }
  return row.inGameOnly ? "Not in the saved file; the game held it when you last played." : null;
}

/** The key as a screen reader says it, after its name. `what` is what is drawn on it. */
export function spokenKey(row: KeyRow | null, what: string): string {
  if (!row) return what || KIND_WORDS.free;
  const mark = keyMark(row);
  const said = row.kind === "cleared" ? offWords(row).replace(/\.$/, "") : what || KIND_WORDS.free;
  if (mark) return `${said}, ${mark.word}`;
  return row.inGameOnly ? `${said}, in game, not in the saved file` : said;
}

// ─── the commands a key may be bound to ──────────────────────────────────────

const GROUPS = ["Action bars", "Pet bar", "Movement", "Targeting", "Interface", "Addons and macros"] as const;
type CommandGroup = (typeof GROUPS)[number];

export function commandGroup(command: string): CommandGroup {
  if (/^(ACTIONBUTTON|MULTIACTIONBAR|ACTIONPAGE|NEXTACTIONPAGE|PREVIOUSACTIONPAGE|SHAPESHIFTBUTTON|MULTICASTACTIONBUTTON)/.test(command)) return "Action bars";
  if (/^(BONUSACTIONBUTTON|PETATTACK)/.test(command)) return "Pet bar";
  if (!Object.hasOwn(BINDING_NAMES, command)) return "Addons and macros";
  if (/^(MOVE|STRAFE|TURN|JUMP|SITORSTAND|TOGGLERUN|TOGGLEAUTORUN|PITCH|FOLLOWTARGET)/.test(command)) return "Movement";
  if (/(^TARGET|^ASSIST|^ATTACKTARGET|^FOCUS|^INTERACT)/.test(command)) return "Targeting";
  return "Interface";
}

/**
 * The bindable commands in groups, each sorted by the words shown with numbers
 * in number order, keeping those whose words hold everything typed. `keep` (the
 * chosen one) stays whatever is typed.
 */
export function commandChoices(
  commands: readonly string[],
  words: (command: string) => string,
  typed = "",
  keep = "",
): { group: CommandGroup; items: { command: string; words: string }[] }[] {
  const wanted = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const order = new Intl.Collator("en", { numeric: true });
  const items = commands
    .map((command) => ({ command, words: words(command) }))
    .filter((c) => c.command === keep || wanted.every((w) => c.words.toLowerCase().includes(w)))
    .sort((a, b) => order.compare(a.words, b.words));
  return GROUPS.map((group) => ({ group, items: items.filter((c) => commandGroup(c.command) === group) })).filter(
    (g) => g.items.length,
  );
}

// ─── what a key holds ────────────────────────────────────────────────────────

export type KeyKind = "spell" | "macro" | "item" | "click" | "button" | "command" | "cleared";

/** Each kind's words, said with its colour so the colour is never the only sign. */
/** A key the file binds to nothing on purpose, in words. */
export const TURNED_OFF = "Turned off: this key does nothing in the game, so it is free to use";

export const KIND_WORDS: Record<KeyKind | "free", string> = {
  spell: "spell",
  macro: "macro",
  item: "item",
  click: "button click",
  button: "action button",
  command: "game or addon command",
  cleared: TURNED_OFF,
  free: "not in the saved file",
};

const BAR_NAMES: Record<string, string> = {
  ACTIONBUTTON: "Action Bar",
  MULTIACTIONBAR1BUTTON: "Action Bar 2 (bottom left)",
  MULTIACTIONBAR2BUTTON: "Action Bar 3 (bottom right)",
  MULTIACTIONBAR3BUTTON: "Action Bar 4 (right)",
  MULTIACTIONBAR4BUTTON: "Action Bar 5 (right, second)",
  MULTIACTIONBAR5BUTTON: "Action Bar 6",
  MULTIACTIONBAR6BUTTON: "Action Bar 7",
  MULTIACTIONBAR7BUTTON: "Action Bar 8",
};
const BUTTON = /^(ACTIONBUTTON|MULTIACTIONBAR[1-7]BUTTON)([1-9]|1[0-2])$/;
const DIRECT = /^(SPELL|ITEM|MACRO) ([\s\S]+)$/;
const CLICK = /^CLICK ([\s\S]+)$/;

const GAME_NAMES: Record<string, string> = BINDING_NAMES;
/** A binding command as the game writes one. */
const BINDING = /^[A-Z0-9]+(_[A-Z0-9]+)*$/;

/** A command the game has no name for, tidied: "QUESTIE_TOGGLE_JOURNEY" is "Questie: toggle journey". */
function tidy(command: string): string {
  const [first = "", ...rest] = command.toLowerCase().split("_");
  const head = first.charAt(0).toUpperCase() + first.slice(1);
  return rest.length ? `${head}: ${rest.join(" ")}` : head;
}

/**
 * A command in words: "Action Bar 2 (bottom left) button 3", the game's own
 * English name of it, or a tidy form of an addon's. Anything that is not a
 * binding command's name is shown as it is.
 */
export function commandWords(command: string): string {
  const m = BUTTON.exec(command);
  if (m?.[1] && m[2]) return `${BAR_NAMES[m[1]] ?? m[1]} button ${m[2]}`;
  if (command === "NONE" || !BINDING.test(command)) return visible(command);
  return (Object.hasOwn(GAME_NAMES, command) ? GAME_NAMES[command] : undefined) ?? tidy(command);
}

/** The command's own name, for a title beside its words; undefined when there are no words for it. */
export function rawName(command: string | null | undefined): string | undefined {
  return command && command !== "NONE" && BINDING.test(command) ? visible(command) : undefined;
}

/** One key and what it holds. `key` and `command` are raw (a proposal names them); the rest are shown. */
export interface KeyRow {
  key: string;
  keyShown: string;
  /** The binding command; null when only the coach names the key (its spell, no command). */
  command: string | null;
  commandShown: string;
  kind: KeyKind;
  /** What the key does, short: the spell or item, else the command in words. */
  what: string;
  /** Where the page read it. */
  from: ("bindings file" | "game" | "coach" | "spellbook")[];
  /** The saved file does not list this key; the game held it at the lab-addon's last save. */
  inGameOnly: boolean;
  /** Where that save and the saved file differ: the commands the game had here (none: nothing). Null when they agree. */
  gameHeld: string[] | null;
  /** A change the site sent for this key was applied after that save. */
  sentSince: boolean;
  /** May a change name this key? */
  editable: boolean;
}

function kindOf(command: string): { kind: KeyKind; what: string } {
  if (command === "NONE") return { kind: "cleared", what: "off" };
  const direct = DIRECT.exec(command);
  if (direct?.[1] && direct[2] !== undefined) {
    const kind = direct[1] === "SPELL" ? "spell" : direct[1] === "ITEM" ? "item" : "macro";
    return { kind, what: visible(direct[2]) };
  }
  const click = CLICK.exec(command);
  if (click?.[1] !== undefined) return { kind: "click", what: `click ${visible(click[1])}` };
  if (BUTTON.test(command)) return { kind: "button", what: commandWords(command) };
  return { kind: "command", what: commandWords(command) };
}

function newRow(key: string, command: string | null, from: KeyRow["from"][number]): KeyRow {
  const k = command === null ? { kind: "spell" as KeyKind, what: "" } : kindOf(command);
  return {
    key,
    keyShown: visible(key),
    command,
    commandShown: command === null ? "" : commandWords(command),
    kind: k.kind,
    what: k.what,
    from: [from],
    inGameOnly: false,
    gameHeld: null,
    sentSince: false,
    editable: proposableKey(key),
  };
}

export interface KeyDifference {
  /** What the saved file binds. */
  file: string;
  /** What the game had on the key at the lab-addon's last save; empty: nothing. */
  held: string[];
  /** The action slot the file's command presses, as `char binds` gives it; null when it presses none it says. */
  slot: number | null;
}

/**
 * The keys where the saved file and the lab-addon's record of the game differ
 * (docs/LAB_PLAN.md §16.4: show both, mark the difference). The keyboard and
 * the spells both ask here.
 */
export function keyDifferences(binds: BindsReport | null, record: CharBindsReport | null): Map<string, KeyDifference> {
  const out = new Map<string, KeyDifference>();
  const rows = recs(rec(record).keys);
  const held = new Map<string, string[]>();
  for (const k of rows) {
    const key = str(k.key);
    const command = str(k.command);
    if (!key || !command || command === "NONE" || !arr(k.sources).includes("record")) continue;
    held.set(key, [...(held.get(key) ?? []), command]);
  }
  if (!held.size) return out;
  for (const b of recs(binds?.bindings)) {
    const key = str(b.key);
    const file = str(b.action);
    if (!key || file === null) continue;
    const had = held.get(key) ?? [];
    // With nothing in the record, only a command the record would list tells us anything.
    if (had.length ? had.includes(file) : !bindableCommand(file)) continue;
    const mine = rows.find((k) => k.key === key && k.command === file);
    out.set(key, { file, held: had, slot: num(mine?.slot) });
  }
  return out;
}

/** A spell's or a macro's name as a binding names it, to compare: a spell's without its "(Rank 2)". */
function target(kind: "SPELL" | "MACRO", name: unknown): string {
  const text = composed(name).toLowerCase();
  return kind === "SPELL" ? text.replace(/\s*\([^()]*\)\s*$/, "").trim() : text;
}

/**
 * The spellbook report without the keys it took from the record where the
 * saved file has since said otherwise, so the spell lists agree with the
 * keyboard. A spell left with no key joins `no_key`.
 */
export function currentSpells(
  report: CharSpellsReport,
  binds: BindsReport | null,
  record: CharBindsReport | null,
): CharSpellsReport {
  const differ = keyDifferences(binds, record);
  const file = new Map(recs(rec(binds).bindings).map((b) => [str(b.key) ?? "", str(b.action) ?? ""]));
  if (!differ.size && !file.size) return report;
  // A key bound straight to a spell or a macro is only ever a bindings file's
  // line, so it stands when the file in force binds the key to that very one.
  const stands = (k: Record<string, unknown>, kind: "SPELL" | "MACRO", name: unknown) => {
    const key = str(k.key) ?? "";
    const slot = num(k.slot);
    if (slot !== null) {
      const d = differ.get(key);
      return !d || slot === d.slot;
    }
    if (!file.size) return true;
    const command = file.get(key) ?? "";
    if (!command.startsWith(`${kind} `)) return false;
    return target(kind, command.slice(kind.length + 1)) === target(kind, name);
  };
  const lost = new Map<string, number>();
  const kept = new Set<string>();
  const spells = recs(report.spells).map((s) => {
    const before = [...recs(s.keys), ...recs(s.macro_keys)];
    const keys = recs(s.keys).filter((k) => stands(k, "SPELL", s.name));
    const macroKeys = recs(s.macro_keys).filter((k) => stands(k, "MACRO", k.macro));
    const name = (str(s.name) ?? "").toLowerCase();
    if (keys.length || macroKeys.length) kept.add(name);
    else if (before.length && s.type === "Spell" && s.passive === false && s.off_spec !== true) {
      lost.set(name, num(s.slot) ?? 0);
    }
    return { ...s, keys, macro_keys: macroKeys };
  });
  for (const name of kept) lost.delete(name);
  return {
    ...report,
    spells: spells.map((s: Record<string, unknown>) =>
      lost.has((str(s.name) ?? "").toLowerCase()) ? { ...s, rank_has_key: false } : s,
    ),
    no_key: [...arr(report.no_key), ...lost.values()],
  } as unknown as CharSpellsReport;
}

/** The keys a plan the site sent changed, for this character, applied after the record was saved. */
export function keysSentSince(
  plans: readonly PlanRecord[],
  character: string | null,
  record: CharBindsReport | null,
): Set<string> {
  const out = new Set<string>();
  const saved = num(rec(record).record_mtime_ns);
  if (saved === null || character === null) return out;
  for (const p of plans) {
    if (p.kind !== "proposal" || p.status !== "applied" || p.body.character !== character) continue;
    if (p.decidedAt === null || Date.parse(p.decidedAt) <= saved / 1e6) continue;
    for (const c of recs(p.body.changes)) {
      const key = str(c.key);
      if (key) out.add(key);
    }
  }
  return out;
}

/**
 * Every key the reports name, by key: the bindings file's lines first (the
 * file the game loads for this character, `binds list`), then the keys the
 * lab-addon saw the game hold (`char binds`, which has the defaults the file
 * leaves out; where both name a key the file's value is shown and the
 * difference marked), then the keys the coach names. A spell the coach found on a key names what it holds; a key
 * only the coach names (its record has it at the client's default, which
 * the file leaves out) is listed with its spell and the command the coach
 * gives, if any.
 */
export function keyRows(
  binds: BindsReport | null,
  coach: BindsCoachReport | null,
  labels: Map<string, { kind: "spell" | "macro"; what: string }> = new Map(),
  record: CharBindsReport | null = null,
  sent: ReadonlySet<string> = new Set(),
): Map<string, KeyRow> {
  const rows = new Map<string, KeyRow>();
  for (const b of recs(binds?.bindings)) {
    const key = str(b.key);
    const action = str(b.action);
    if (!key || action === null) continue;
    rows.set(key, newRow(key, action, "bindings file"));
  }
  for (const k of recs(rec(record).keys)) {
    const key = str(k.key);
    const command = str(k.command);
    if (!key || !command || command === "NONE" || rows.has(key) || !arr(k.sources).includes("record")) continue;
    const row = newRow(key, command, "game");
    row.inGameOnly = k.agreement === "not in a file";
    rows.set(key, row);
  }
  for (const [key, d] of keyDifferences(binds, record)) {
    const row = rows.get(key);
    if (!row) continue;
    row.gameHeld = d.held;
    row.sentSince = sent.has(key);
  }
  const touch = (key: unknown, command: unknown, spell: unknown) => {
    if (typeof key !== "string" || !key) return;
    const cmd = str(command) || null;
    const sp = str(spell) || null;
    let row = rows.get(key);
    if (!row) {
      row = newRow(key, cmd, "coach");
      rows.set(key, row);
    } else if (!row.from.includes("coach")) {
      row.from.push("coach");
    }
    if (row.command === null && cmd !== null) {
      const k = kindOf(cmd);
      row.command = cmd;
      row.commandShown = commandWords(cmd);
      if (!sp) {
        row.kind = k.kind;
        row.what = k.what;
      }
    }
    // The coach reads the record: where the file differs, its spell is not what the key does.
    if (sp && row.gameHeld === null && (row.kind === "button" || row.kind === "spell")) {
      row.kind = "spell";
      row.what = visible(sp);
    }
  };
  // The spellbook record's own keys, last: they name what a button holds, and
  // the default keys the bindings file leaves out.
  const label = () => {
    for (const [key, held] of labels) {
      let row = rows.get(key);
      if (!row) {
        row = newRow(key, null, "spellbook");
        rows.set(key, row);
      } else if (row.kind !== "button" && row.kind !== "spell") {
        continue;
      } else if (!row.from.includes("spellbook")) {
        row.from.push("spellbook");
      }
      row.kind = held.kind;
      row.what = held.what;
    }
  };
  if (!coach) {
    label();
    return rows;
  }
  for (const s of recs(coach.spells)) for (const k of recs(s.keys)) touch(k.key, null, s.spell_name);
  for (const d of recs(coach.duplicate_keys)) for (const k of recs(d.keys)) touch(k.key, d.command, null);
  for (const m of recs(coach.movement_conflicts)) {
    touch(m.key, m.command, null);
    touch(m.movement_key, m.movement_command, null);
  }
  for (const o of recs(coach.modifier_overload)) touch(o.key, o.command, null);
  for (const b of recs(coach.bound_never_cast)) for (const k of recs(b.keys)) touch(k.key, b.command, b.spell_name);
  for (const f of recs(coach.frequent_on_high_cost)) for (const k of recs(f.keys)) touch(k.key, null, f.spell_name);
  label();
  // A key with no command and no spell is no row worth drawing.
  for (const [key, row] of rows) if (row.command === null && !row.what) rows.delete(key);
  return rows;
}

/** The keys no layer draws (a chord of two modifiers, Meta, a left or right modifier, a key not on the drawing). */
export function otherKeys(rows: Map<string, KeyRow>): KeyRow[] {
  return [...rows.values()].filter((r) => layerOf(r.key) === null).sort(byDrawing);
}

function byDrawing(a: KeyRow, b: KeyRow): number {
  const ra = DRAWN_ORDER.get(splitKey(a.key).base) ?? DRAWN.length;
  const rb = DRAWN_ORDER.get(splitKey(b.key).base) ?? DRAWN.length;
  if (ra !== rb) return ra - rb;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** The reports' own name for the character, "<realm folder>/<character folder>" ("1/Sandgraal-Rizzen"), raw; null when none says. */
export function characterSpec(...reports: unknown[]): string | null {
  for (const r of reports) {
    const c = str(rec(r).character);
    if (c) return c;
  }
  return null;
}

/** The character folder the reports are of ("Sandgraal-Rizzen"), from "1/Sandgraal-Rizzen"; null when none says. */
export function characterFolder(...reports: unknown[]): string | null {
  for (const r of reports) {
    const c = str(rec(r).character);
    if (!c) continue;
    const at = c.lastIndexOf("/");
    const folder = at >= 0 ? c.slice(at + 1) : c;
    if (folder) return folder;
  }
  return null;
}

// ─── the bindings report's notes ─────────────────────────────────────────────

/**
 * The notes `binds list` adds, in a player's words: `beside` changes how to
 * read the keys, `how` is a standing caveat. A note this page does not know
 * is shown beside the keys, without its brackets.
 */
export function bindingNotes(notes: unknown): { beside: string[]; how: string[] } {
  const beside: string[] = [];
  const how: string[] = [];
  for (const note of arr(notes)) {
    if (typeof note !== "string") continue;
    if (note.includes("without one it uses the account bindings")) {
      beside.push("This character has no keys of its own here, so it uses your account's.");
      continue;
    }
    const account = note.startsWith("(account bindings");
    if (account) beside.push("These are your account's keys; a character can have its own instead.");
    if (note.includes("binding sync")) {
      how.push("If key binding sync is on in the game, the server can replace your keys when you log in.");
    } else if (!account) {
      // The spec's marker is not shown to a player: said once, in words.
      let marked = false;
      const bare = note
        .replace(/^\((.*)\)$/s, "$1")
        .replace(/\s*\[verify\]/g, () => {
          if (marked) return "";
          marked = true;
          return " (not yet confirmed)";
        });
      beside.push(visible(bare.charAt(0).toUpperCase() + bare.slice(1)));
    }
  }
  return { beside, how };
}

// ─── the cheat sheet ─────────────────────────────────────────────────────────

export interface SheetTable {
  title: string;
  /** `raw`: the binding command's name, where `what` is its words. */
  rows: { cap: string; what: string; raw?: string }[];
}

/**
 * The keys as tables, one per modifier (a left or right one folded into
 * it), then the chords of two or more; each in the drawing's order, cleared
 * keys left out. As page.js's `kbDrawSheet`.
 */
export function cheatSheet(rows: Map<string, KeyRow>): SheetTable[] {
  const labels = new Map(DRAWN.map((c) => [c.key, c.label]));
  const tables: { title: string; mod: string | null }[] = [
    { title: "No modifier", mod: "" },
    { title: "Shift", mod: "SHIFT" },
    { title: "Ctrl", mod: "CTRL" },
    { title: "Alt", mod: "ALT" },
    { title: "Cmd (Meta)", mod: "META" },
    { title: "More than one modifier", mod: null },
  ];
  const tableOf = (mods: string[]): string | null => {
    if (mods.length === 0) return "";
    if (mods.length > 1) return null;
    const one = mods[0] ?? "";
    const side = /^[LR](SHIFT|CTRL|ALT|META)$/.exec(one);
    return side?.[1] ?? one;
  };
  const out: SheetTable[] = [];
  for (const t of tables) {
    const here = [...rows.values()]
      .filter((r) => r.kind !== "cleared" && tableOf(splitKey(r.key).mods) === t.mod)
      .sort(byDrawing)
      .map((r) => {
        const { mods, base } = splitKey(r.key);
        const plain = t.mod !== null && (mods[0] ?? "") === t.mod;
        const raw = r.kind === "command" ? rawName(r.command) : undefined;
        const cap = plain ? visible(labels.get(base) ?? base) : r.keyShown;
        return { cap, what: r.what || r.commandShown, ...(raw ? { raw } : {}) };
      });
    if (here.length) out.push({ title: t.title, rows: here });
  }
  return out;
}

// ─── has a key ───────────────────────────────────────────────────────────────

/**
 * The keys that cast each spell of the spellbook, by name in lower case: a key
 * on its button, a key bound to it, and a key on a macro that casts it (on any
 * of the macro's branches; `char spells` reads them). Any rank counts. Every
 * part of the site that says whether a spell has a key asks here.
 */
export function spellKeys(report: CharSpellsReport | null): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of recs(rec(report).spells)) {
    const name = str(s.name)?.toLowerCase();
    if (!name) continue;
    const keys = [...recs(s.keys), ...recs(s.macro_keys)].map((k) => str(k.key)).filter((k): k is string => k !== null);
    if (keys.length) out.set(name, [...new Set([...(out.get(name) ?? []), ...keys])]);
  }
  return out;
}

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

// ─── macros ──────────────────────────────────────────────────────────────────

export const LENGTH_LIMIT = 255;

export interface MacroFindingView {
  rule: string;
  detail: string;
  line: number | null;
}

export interface MacroView {
  scope: "account" | "character";
  id: string;
  idShown: string;
  name: string;
  nameShown: string;
  /** The body as the macro file has it (lines joined by LF); null when not synced. */
  body: string | null;
  bodyShown: string | null;
  characters: number | null;
  bytes: number | null;
  complete: boolean;
  findings: MacroFindingView[];
  onNoBar: boolean;
  /** Its name and body hold no character, but a line feed, that is shown and not applied: it may be copied and edited. */
  safe: boolean;
  /** A proposal may name it (its id is the plain hex a `VER` line writes). */
  addressable: boolean;
}

function bodyLines(lines: unknown): string[] {
  return arr(lines).filter((l): l is string => typeof l === "string");
}

/** A text's length in code points, as Python's `len` counts it (`macros check`, `proposal.NAME_LIMIT`). */
export function codePoints(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    // A high surrogate followed by a low one is one code point.
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) i += 1;
    }
    n += 1;
  }
  return n;
}

/** A body's length as `macros check` counts it: characters (code points) and UTF-8 bytes. */
export function bodyLength(body: string): { characters: number; bytes: number } {
  return { characters: codePoints(body), bytes: new TextEncoder().encode(body).length };
}

type ScopeName = "account" | "character";
const scopeOf = (v: unknown): ScopeName | null => (v === "account" || v === "character" ? v : null);
const addressKey = (scope: string, id: string) => `${scope}\u0000${id}`;
const addressable = (id: string) => /^[0-9A-F]{1,32}$/.test(id);

/** A finding's macro: its scope and id, or null when the finding names none readable. */
function findingMacro(f: Record<string, unknown>): { scope: ScopeName; id: string } | null {
  const m = rec(f.macro);
  const scope = scopeOf(m.scope);
  const id = str(m.id);
  return scope && id !== null ? { scope, id } : null;
}

function findingView(f: Record<string, unknown>): MacroFindingView {
  return { rule: visible(str(f.rule) ?? ""), detail: visible(str(f.detail) ?? ""), line: num(f.line) };
}

/**
 * The macros: the ones `macros list` read, with their text, then the other
 * scope's ones `macros check` read (name and length; their text is not
 * synced). Each carries its own findings from `macros check`.
 */
export function macroViews(list: MacrosReport | null, check: MacrosCheckReport | null): MacroView[] {
  const findings = new Map<string, MacroFindingView[]>();
  const noBar = new Set<string>();
  for (const f of recs(check?.findings)) {
    const m = findingMacro(f);
    if (!m) continue;
    const at = addressKey(m.scope, m.id);
    const had = findings.get(at) ?? [];
    had.push(findingView(f));
    findings.set(at, had);
    if (f.rule === "not-on-action-bar") noBar.add(at);
  }
  const sizes = new Map<string, Record<string, unknown>>();
  for (const m of recs(check?.macros)) {
    const scope = scopeOf(m.scope);
    const id = str(m.id);
    if (scope && id !== null) sizes.set(addressKey(scope, id), m);
  }
  const out: MacroView[] = [];
  const seen = new Set<string>();
  const listScope = scopeOf(list?.scope);
  for (const m of listScope ? recs(list?.macros) : []) {
    const id = str(m.id);
    if (id === null || !listScope) continue;
    const at = addressKey(listScope, id);
    seen.add(at);
    const lines = bodyLines(m.body_lines);
    const body = lines.join("\n");
    const len = bodyLength(body);
    const name = str(m.name) ?? "";
    const size = sizes.get(at);
    out.push({
      scope: listScope,
      id,
      idShown: visible(id),
      name,
      nameShown: visible(name),
      body,
      // Line by line: a line feed inside a line (never one the file can
      // hold) is shown as a code, not as a line break.
      bodyShown: lines.map(visible).join("\n"),
      characters: num(size?.characters) ?? len.characters,
      bytes: num(size?.bytes) ?? len.bytes,
      complete: m.complete !== false,
      findings: findings.get(at) ?? [],
      onNoBar: noBar.has(at),
      safe: lines.every((l) => copySafe(l)) && copySafe(name),
      addressable: addressable(id),
    });
  }
  for (const [at, m] of sizes) {
    if (seen.has(at)) continue;
    seen.add(at);
    const scope = scopeOf(m.scope) ?? "character";
    const id = str(m.id) ?? "";
    const name = str(m.name) ?? "";
    out.push({
      scope,
      id,
      idShown: visible(id),
      name,
      nameShown: visible(name),
      body: null,
      bodyShown: null,
      characters: num(m.characters),
      bytes: num(m.bytes),
      complete: m.complete !== false,
      findings: findings.get(at) ?? [],
      onNoBar: noBar.has(at),
      safe: copySafe(name),
      addressable: addressable(id),
    });
  }
  // Account macros first, as the game's macro window shows them.
  return out.sort((a, b) => (a.scope === b.scope ? 0 : a.scope === "account" ? -1 : 1));
}

/** The macro check's findings, by macro, and what it could not judge. */
export interface MacroCheckView {
  findings: { scope: string; id: string; name: string; items: MacroFindingView[] }[];
  total: number;
  cannotJudge: string[];
  recordError: string | null;
  notes: string[];
  lengthUnit: string;
}

/** The classes whose pets cast spells the spellbook record does not hold. */
export const PET_CLASSES: ReadonlySet<string> = new Set(["HUNTER", "WARLOCK"]);

export function macroCheckView(check: MacrosCheckReport, petClass = false): MacroCheckView {
  const by = new Map<string, MacroCheckView["findings"][number]>();
  const all = recs(check.findings);
  for (const f of all) {
    const m = findingMacro(f) ?? { scope: "character", id: "" };
    const at = addressKey(m.scope, m.id);
    let group = by.get(at);
    if (!group) {
      group = { scope: m.scope, id: visible(m.id), name: visible(str(f.name) ?? ""), items: [] };
      by.set(at, group);
    }
    const view = findingView(f);
    const pet = petClass && f.rule === "spell-not-in-spellbook" ? /^'(.+?)'/.exec(str(f.detail) ?? "")?.[1] : undefined;
    group.items.push(
      pet ? { ...view, rule: "cannot be checked", detail: `${visible(pet)} is not in your spellbook. It may be your pet's spell, or one you have not learned.` } : view,
    );
  }
  return {
    findings: [...by.values()],
    total: all.length,
    cannotJudge: recs(check.cannot_judge).map((c) => {
      const name = str(c.name);
      const which = name !== null ? `“${visible(name)}”: ` : "";
      return `${which}${visible(str(c.rule) ?? "")}: ${visible(str(c.reason) ?? "")}`;
    }),
    recordError: str(check.record_error) ? visible(check.record_error) : null,
    notes: arr(check.notes)
      .filter((n): n is string => typeof n === "string")
      .map(visible),
    lengthUnit: visible(str(check.length_unit) ?? ""),
  };
}

/** The macros on no action bar the lab-addon recorded, or why that cannot be judged. */
export interface UnusedView {
  macros: { scope: ScopeName; id: string; name: string; nameShown: string; addressable: boolean }[];
  atLeast: number | null;
  cannotJudge: string[];
}

export function unusedView(check: MacrosCheckReport): UnusedView {
  const seen = new Set<string>();
  const macros: UnusedView["macros"] = [];
  for (const f of recs(check.findings)) {
    if (f.rule !== "not-on-action-bar") continue;
    const m = findingMacro(f);
    if (!m) continue;
    const at = addressKey(m.scope, m.id);
    if (seen.has(at)) continue;
    seen.add(at);
    const name = str(f.name) ?? "";
    macros.push({ scope: m.scope, id: m.id, name, nameShown: visible(name), addressable: addressable(m.id) });
  }
  return {
    macros,
    atLeast: num(check.on_no_bar_at_least),
    cannotJudge: recs(check.cannot_judge)
      .filter((c) => c.rule === "not-on-action-bar")
      .map((c) => visible(str(c.reason) ?? "")),
  };
}

// ─── the coach ───────────────────────────────────────────────────────────────

/** One fix's changes, in a proposal's terms, raw: they go into a proposal as they are. */
export interface FixView {
  words: string;
  changes: ({ op: "bind"; key: string; command: string } | { op: "unbind"; key: string })[];
  /** Every key and command of it may go into a proposal. */
  usable: boolean;
}

export interface CoachItem {
  id: string;
  title: string;
  detail: string;
  keys: string[];
  fix: FixView | null;
  noFix: string | null;
  /** For a spell with no key: its casts in the log, every rank together; null when the report gives none. */
  casts?: number | null;
}

export type CoachSectionId =
  | "duplicate-keys"
  | "movement-conflicts"
  | "modifier-overload"
  | "bound-never-cast"
  | "frequent-on-high-cost"
  | "cast-without-bind"
  | "on-unfollowed-page";

export interface CoachSection {
  id: CoachSectionId;
  title: string;
  about: string;
  items: CoachItem[];
}

export interface CoachView {
  sections: CoachSection[];
  findings: number;
  warning: string | null;
  /** The rest of what the warning says, for "How this works". */
  warningDetail: string | null;
  recordError: string | null;
  cannotJudge: string[];
  caveats: string[];
  notes: string[];
  log: string | null;
  casts: number | null;
}

function fixView(fix: unknown): FixView | null {
  if (typeof fix !== "object" || fix === null || Array.isArray(fix)) return null;
  const f = rec(fix);
  const list = arr(f.changes);
  const changes: FixView["changes"] = [];
  let usable = list.length > 0;
  for (const c of list.map(rec)) {
    const key = str(c.key);
    const command = str(c.command);
    if (c.op === "bind" && key !== null && command !== null) {
      changes.push({ op: "bind", key, command });
      usable &&= proposableKey(key) && bindableCommand(command);
    } else if (c.op === "unbind" && key !== null) {
      changes.push({ op: "unbind", key });
      usable &&= proposableKey(key);
    } else {
      usable = false;
    }
  }
  // The coach's key costs are its own arithmetic, not a player's words.
  return { words: visible(str(f.words) ?? "").replace(/ \(cost \d+\)/g, ""), changes, usable };
}

/** "Cast once", "Cast 3 times". */
export function castWords(n: number | null): string {
  if (n === null) return "Cast";
  return n === 1 ? "Cast once" : `Cast ${n} times`;
}

const shownOr = (v: unknown, or = ""): string => visible(str(v) ?? or);
const keysOf = (keys: unknown): string[] =>
  recs(keys)
    .map((k) => str(k.key))
    .filter((k): k is string => k !== null)
    .map(visible);
const noFixOf = (v: unknown): string | null => (str(v) ? visible(str(v) ?? "") : null);
const commandOf = (v: unknown): string => commandWords(str(v) ?? "");

/** A name's letters as one each: macOS can store an accent as a separate mark, as the CLI's `_first_name` allows for. */
const composed = (v: unknown): string => (str(v) ?? "").normalize("NFC");

/** A character's first name as a log writes it ("Name-Realm-"), or null when it is longer than a real name is. */
function firstName(v: unknown): string | null {
  const first = composed(v).split("-", 1)[0] ?? "";
  return /^\p{L}{2,12}$/u.test(first) ? first : null;
}

/** The report's warning about whose casts the combat log holds, in a player's words. */
function logWarning(log: Record<string, unknown>): string | null {
  if (!str(log.warning)) return null;
  const me = firstName(log.character_name);
  if (log.caster_match === "first name shared") {
    const who = me ? `is also called ${me}` : "has the same first name as this one";
    return `Another of your characters ${who}, so what the combat log says you cast may be theirs.`;
  }
  if (log.caster_match === "does not match" && me) {
    const other = firstName(arr(log.casters)[0]) ?? "another character";
    return `The combat log used here has no casts by ${me}, so what it says you cast may be about ${other}.`;
  }
  return "The combat log used here may be another character's, so what it says you cast may be about them.";
}

/** One "<realm folder>/<character folder>" of the report's warning, in words. */
function namesake(spec: string): string {
  const at = spec.indexOf("/");
  const realm = spec.slice(0, Math.max(at, 0));
  const name = spec.slice(at + 1);
  if (!/^\p{L}{2,12}(-\p{L}{2,12})?$/u.test(name)) return "another character";
  if (!realm || realm.length > 32) return name;
  return /^\d+$/.test(realm) ? `${name} (realm folder ${realm})` : `${name} on ${visible(realm)}`;
}

/**
 * What the warning says beyond the short sentence: which of the player's
 * characters share the first name, or how many logs were looked through. The
 * report holds these only in its sentence; null when it says neither.
 */
function logWarningDetail(log: Record<string, unknown>): string | null {
  const warning = composed(log.warning);
  const me = firstName(log.character_name) ?? "this character";
  const shared = /^(.+?) also ha(?:s|ve) the first name /.exec(warning)?.[1];
  if (log.caster_match === "first name shared" && shared) {
    return `Also with that first name: ${shared.split(", ").map(namesake).join(", ")}.`;
  }
  const several = /^none of the (\d+) combat logs read has casts by /.exec(warning)?.[1];
  if (several) return `None of the ${several} combat logs read has casts by ${me}, so the newest one is used.`;
  if (warning.startsWith("the newest combat log, the only one read,")) {
    return `Only the newest combat log was read, and it has no casts by ${me}.`;
  }
  return null;
}

/**
 * The coach's findings, each section the local view's "What the coach
 * found": the layout findings (judged from the record alone) first, then
 * the ones judged from the combat log.
 */
export function coachView(coach: BindsCoachReport, keyed: Map<string, string[]> = new Map()): CoachView {
  const section = (
    id: CoachSectionId,
    title: string,
    about: string,
    list: unknown,
    item: (r: Record<string, unknown>) => Omit<CoachItem, "id" | "fix" | "noFix">,
    noFix: (r: Record<string, unknown>) => string | null = (r) => noFixOf(r.no_fix),
  ): CoachSection => ({
    id,
    title,
    about,
    items: recs(list).map((r, i) => ({ id: `${id}-${i}`, ...item(r), fix: fixView(r.fix), noFix: noFix(r) })),
  });
  const casts = (r: Record<string, unknown>) => castWords(num(r.casts));
  const keysFor = (r: Record<string, unknown>) => keyed.get((str(r.spell_name) ?? "").toLowerCase()) ?? [];
  // The coach does not read macros: what a key on one casts is not "without a key".
  const unkeyed = (list: unknown) => recs(list).filter((r) => keysFor(r).length === 0);
  // Nor is it hard to reach when another of its keys is within reach.
  const hard = recs(coach.frequent_on_high_cost).filter(
    (r) =>
      !keysFor(r).some((k) => {
        const c = keyCost(coach, k);
        return c !== null && c.cost < c.high;
      }),
  );
  // The log lists each rank of a spell alone.
  const castsOf = new Map<string, number>();
  for (const c of recs(coach.cast_without_bind)) {
    const name = str(c.spell_name);
    const n = num(c.casts);
    if (name && n !== null) castsOf.set(name, (castsOf.get(name) ?? 0) + n);
  }
  const sections: CoachSection[] = [
    section("duplicate-keys", "Duplicate keys", "One action button on two or more keys.", coach.duplicate_keys, (d) => ({
      title: commandOf(d.command),
      detail: shownOr(d.detail),
      keys: keysOf(d.keys),
    })),
    section(
      "movement-conflicts",
      "Movement conflicts",
      "A button on a modifier with a key that moves you: while the modifier is held, you stop moving.",
      coach.movement_conflicts,
      (m) => ({ title: `${shownOr(m.key)}: ${commandOf(m.command)}`, detail: shownOr(m.detail), keys: keysOf([m]) }),
    ),
    section(
      "modifier-overload",
      "Modifier overload",
      "A button on a key that needs two or more modifiers held at once.",
      coach.modifier_overload,
      (o) => ({ title: `${shownOr(o.key)}: ${commandOf(o.command)}`, detail: shownOr(o.detail), keys: keysOf([o]) }),
    ),
    section(
      "bound-never-cast",
      "Keys whose spells were not cast",
      "A key on a spell the combat log never shows you casting.",
      coach.bound_never_cast,
      (b) => ({
        title: str(b.spell_name) ? shownOr(b.spell_name) : `spell ${num(b.spell_id) ?? "?"}`,
        detail: `on ${commandOf(b.command)}`,
        keys: keysOf(b.keys),
      }),
    ),
    section(
      "frequent-on-high-cost",
      "Cast often, on a hard key",
      "A spell you cast often, on a key that costs a reach or a modifier.",
      hard,
      (f) => ({
        title: shownOr(f.spell_name),
        detail: `${casts(f)} (${Math.round((num(f.share) ?? 0) * 100)}% of your casts), and its easiest key is a stretch`,
        keys: keysOf(f.keys),
      }),
    ),
    section(
      "cast-without-bind",
      "Cast with no key",
      "A spell you cast from its button with the mouse: no key reaches it.",
      unkeyed(coach.cast_without_bind),
      (c) => ({
        title: shownOr(c.spell_name),
        detail: `${casts(c)}. ${arr(c.slots).length ? "It is on a button with no key" : "It is on no action bar"}`,
        keys: [],
        casts: num(c.casts) === null ? null : (castsOf.get(str(c.spell_name) ?? "") ?? num(c.casts)),
      }),
      (c) =>
        !str(c.no_fix)
          ? null
          : arr(c.slots).length
            ? "Give that button a key once in the game's Key Bindings; then it can be moved."
            : "Put it on an action bar in the game first.",
    ),
    section(
      "on-unfollowed-page",
      "On a bar page the coach does not follow",
      "Not counted as having no key.",
      unkeyed(coach.on_unfollowed_page),
      (o) => ({
        title: shownOr(o.spell_name),
        detail: `${casts(o)}. It is on a bar page shown only by a form, stance, stealth or page turn, which is not checked`,
        keys: [],
      }),
    ),
  ];
  // A page the coach does not follow offers no fix.
  const last = sections[sections.length - 1];
  if (last) for (const item of last.items) item.fix = null;
  const cannot = recs(coach.cannot_judge).map((c) => `${shownOr(c.report)}: ${shownOr(c.reason)}`);
  if (str(coach.layout_cannot_judge)) cannot.push(`layout: ${shownOr(coach.layout_cannot_judge)}`);
  const log = rec(coach.log);
  return {
    sections,
    findings: sections.reduce((n, s) => n + s.items.length, 0),
    warning: logWarning(log),
    warningDetail: logWarningDetail(log),
    recordError: str(coach.record_error) ? shownOr(coach.record_error) : null,
    cannotJudge: cannot,
    caveats: arr(coach.caveats)
      .filter((n): n is string => typeof n === "string")
      .map(visible),
    notes: arr(coach.notes)
      .filter((n): n is string => typeof n === "string")
      // The local web app it names was removed (ADR-0055).
      .map((n) => visible(n.replace(/: the Keybinds view of battlehoned ui turns it into changes you check and confirm\./, "."))),
    log: str(log.file) ? shownOr(log.file) : null,
    casts: num(rec(log.counts).mine),
  };
}

/**
 * The layer the modifiers now held ask the keyboard to show: Shift, Ctrl or
 * Alt alone. Two or more, or Cmd/Meta, is a shortcut, not a layer: null.
 */
export function heldLayer(e: { shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): LayerId | null {
  if (e.metaKey) return null;
  const held: LayerId[] = [];
  if (e.shiftKey) held.push("shift");
  if (e.ctrlKey) held.push("ctrl");
  if (e.altKey) held.push("alt");
  return held.length === 1 ? (held[0] ?? null) : null;
}

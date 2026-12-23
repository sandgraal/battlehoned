/**
 * The Keybinds page's edits as a proposal file (M26-13, ADR-0050 decision 9
 * and its amendments of 2026-12-14): the TOML document `battlehoned.proposal`
 * reads, the one `battlehoned char proposal --file` checks and `battlehoned binds coach
 * --apply` (`macros fix --apply` when only macros change) checks, plans and
 * writes through `guard`, with a snapshot first.
 *
 * The site never writes to the player's machine: the player downloads the
 * file and runs the command. Nothing here is a validator either: the
 * checks below only keep the page from offering a file the local check is
 * sure to refuse for its shape. The local tool checks every change against
 * the character's own data (its record's commands, spellbook and macros).
 *
 * The shape (proposal.py's docstring):
 *
 *     character = "Name-Realm"
 *
 *     [[change]]
 *     op = "bind"           # key, command
 *     op = "unbind"         # key
 *     op = "macro set"      # scope, id, body
 *     op = "macro add"      # scope, name, body
 *     op = "macro remove"   # scope, id
 *
 * `web/fixtures/proposal/proposal.schema.json` is the JSON Schema of this
 * document, generated from a Pydantic model of `proposal.OPS` by
 * `lab/core/tests/test_web_proposal_m26_13.py`; `tests/unit/proposal.test.ts`
 * checks this module's output against it.
 */

import { BATTLEHONED } from "./command";
import { bindableCommand, codePoints, LENGTH_LIMIT, proposableKey } from "./keybinds";
import { copySafe, visible } from "./safetext";
import { posixWord, quoteCommand } from "./shellquote";

export type Scope = "account" | "character";

/** One edit, with what the page shows about it (`name`: the macro's name, for the words only). */
export type Change =
  | { op: "bind"; key: string; command: string }
  | { op: "unbind"; key: string }
  | { op: "macro set"; scope: Scope; id: string; body: string; name: string }
  | { op: "macro add"; scope: Scope; name: string; body: string }
  | { op: "macro remove"; scope: Scope; id: string; name: string };

/** Each op's fields, in the order the file writes them: `proposal.OPS`. */
export const OP_FIELDS = {
  bind: ["key", "command"],
  unbind: ["key"],
  "macro set": ["scope", "id", "body"],
  "macro add": ["scope", "name", "body"],
  "macro remove": ["scope", "id"],
} as const satisfies Record<Change["op"], readonly string[]>;

/** At most this many changes in one proposal (`proposal.MAX_CHANGES`). */
export const MAX_CHANGES = 500;
/** A macro name's limit (`proposal.NAME_LIMIT`). */
export const NAME_LIMIT = 16;

export interface ProposalDocument {
  character: string;
  change: Record<string, string>[];
}

/** The document a set of changes makes, for one character folder. */
export function proposalDocument(character: string, changes: Change[]): ProposalDocument {
  return {
    character,
    change: changes.map((c) => {
      const entry: Record<string, string> = { op: c.op };
      for (const field of OP_FIELDS[c.op]) entry[field] = (c as unknown as Record<string, string>)[field] ?? "";
      return entry;
    }),
  };
}

/** A TOML basic string: the text exactly, with the escapes TOML reads back (page.js `kbToml`). */
export function tomlString(text: string): string {
  let out = '"';
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (c < 0x20 || c === 0x7f) out += `\\u${c.toString(16).toUpperCase().padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

/** The document as the proposal file's text: its character, then one [[change]] each, in order. */
export function proposalToml(doc: ProposalDocument): string {
  const lines = [
    "# A battlehoned proposal, made on the Keybinds page. Nothing is changed until you apply it",
    "# on your computer, with the game closed: battlehoned checks it against your character first.",
    `character = ${tomlString(doc.character)}`,
  ];
  for (const entry of doc.change) {
    lines.push("", "[[change]]");
    for (const [field, value] of Object.entries(entry)) lines.push(`${field} = ${tomlString(value)}`);
  }
  return `${lines.join("\n")}\n`;
}

// ─── edits ───────────────────────────────────────────────────────────────────

function sameTarget(a: Change, b: Change): boolean {
  if ("key" in a && "key" in b) return a.key === b.key;
  if ((a.op === "macro set" || a.op === "macro remove") && (b.op === "macro set" || b.op === "macro remove")) {
    return a.scope === b.scope && a.id === b.id;
  }
  return false;
}

/**
 * The changes with `change` added: a later change to the same key or the
 * same macro replaces the earlier one (a proposal may change each once:
 * the `conflict` rule). A new macro is always added.
 */
export function withChange(changes: Change[], change: Change): Change[] {
  return [...changes.filter((c) => !sameTarget(c, change)), change];
}

export function withoutChange(changes: Change[], change: Change): Change[] {
  return changes.filter((c) => c !== change);
}

/** The change to a key, if any. */
export function keyChange(changes: Change[], key: string): Change | null {
  return changes.find((c) => "key" in c && c.key === key) ?? null;
}

/** The command a key would hold with the changes so far: null for none. */
export function effectiveCommand(current: string | null, changes: Change[], key: string): string | null {
  const c = keyChange(changes, key);
  if (c) return c.op === "bind" ? c.command : null;
  return current !== null && current !== "NONE" ? current : null;
}

/**
 * A swap of two keys' commands, as changes: each key is bound to the other's
 * command, or unbound when the other has none. Null when either key may not
 * be named, either command may not be bound, or neither has a command.
 */
export function swapChanges(
  changes: Change[],
  a: { key: string; command: string | null; known?: boolean },
  b: { key: string; command: string | null; known?: boolean },
): Change[] | null {
  if (a.key === b.key || !proposableKey(a.key) || !proposableKey(b.key)) return null;
  // A key that holds something whose command is not synced is never treated as empty.
  if (commandUnknown(a, changes) || commandUnknown(b, changes)) return null;
  const ca = effectiveCommand(a.command, changes, a.key);
  const cb = effectiveCommand(b.command, changes, b.key);
  if (ca === null && cb === null) return null;
  if ((ca !== null && !bindableCommand(ca)) || (cb !== null && !bindableCommand(cb))) return null;
  let out = changes;
  out = withChange(out, cb === null ? { op: "unbind", key: a.key } : { op: "bind", key: a.key, command: cb });
  out = withChange(out, ca === null ? { op: "unbind", key: b.key } : { op: "bind", key: b.key, command: ca });
  return out;
}

/**
 * Whether a key is bound to something whose command the synced reports do
 * not give (the coach found a spell on it; its line is not in the bindings
 * file), with no change of the player's on it yet. Such a key is never
 * swapped, unbound or overwritten by a copy: the page cannot say what it
 * would move or lose. `known: false` marks one; a key no report names is
 * `known` (empty).
 */
export function commandUnknown(k: { key: string; command: string | null; known?: boolean }, changes: Change[]): boolean {
  return k.known === false && k.command === null && keyChange(changes, k.key) === null;
}

/** The words for a key `commandUnknown` refuses. */
export const UNKNOWN_COMMAND_WORDS = "this key's command isn't synced yet";

// ─── what the page refuses before the local check ────────────────────────────

/**
 * Why a change cannot go into the file, in words, or null. These are the
 * shape rules of `battlehoned.proposal` the page can see for itself; the
 * local check applies every rule again, with the character's own data.
 */
export function changeProblem(c: Change): string | null {
  if ("key" in c && !proposableKey(c.key)) return `${visible(c.key)} is not a key name the game writes`;
  if (c.op === "bind" && !bindableCommand(c.command)) return `${visible(c.command)} is not a binding command`;
  if (c.op === "macro add") {
    const n = codePoints(c.name);
    if (n < 1 || n > NAME_LIMIT) return `a macro name is 1 to ${NAME_LIMIT} characters; this one is ${n}`;
    if (!copySafe(c.name) || c.name.includes('"')) return 'a macro name may not hold a control character or "';
  }
  if (c.op === "macro set" || c.op === "macro add") {
    if (!copySafe(c.body, { allowNewlines: true })) {
      return "the text holds a character the game reads as a control (only line breaks are allowed)";
    }
    const lines = c.body.split("\n");
    if (lines.some((l) => l === "END" || /^VER\s+[0-9]/.test(l))) return "a line may not be END or start with VER";
    const n = codePoints(c.body);
    if (n > LENGTH_LIMIT) return `the text is ${n} characters, over the game's ${LENGTH_LIMIT}`;
  }
  return null;
}

/** Every problem, by the change's place in the list. */
export function proposalProblems(character: string | null, changes: Change[]): { index: number | null; text: string }[] {
  const out: { index: number | null; text: string }[] = [];
  if (!character) out.push({ index: null, text: "the reports do not say which character folder they are of" });
  else if (!copySafe(character) || character.includes("/")) {
    out.push({ index: null, text: "the character folder's name holds characters a proposal cannot name" });
  }
  if (changes.length > MAX_CHANGES) out.push({ index: null, text: `more than ${MAX_CHANGES} changes in one proposal` });
  changes.forEach((c, i) => {
    const p = changeProblem(c);
    if (p) out.push({ index: i, text: p });
  });
  return out;
}

// ─── the file and the command ────────────────────────────────────────────────

/** The file's name: the character folder, plain ASCII, then "-keybinds.toml". */
export function proposalFileName(character: string): string {
  const plain = character.normalize("NFKD").replace(/[^A-Za-z0-9-]+/g, "").replace(/^-+|-+$/g, "");
  return `${plain || "character"}-keybinds.toml`;
}

/**
 * Whether the reports' `<realm folder>/<character folder>` value
 * ("1/Sandgraal-Rizzen"), which names one character even when two share a
 * name, may go into a command as `--character`. Only letters, digits, space
 * and `_ . / -` are allowed (a letter may be any script's: "Zoë"). Anything
 * else (a quote of any kind, `$`, a backtick, a control or format
 * character), a leading `-`, or no value is refused, never quoted.
 */
function characterAllowed(spec: string | null): spec is string {
  return !!spec && !spec.startsWith("-") && /^[\p{L}\p{N}_./ -]+$/u.test(spec);
}

/**
 * The `--character` value for a POSIX shell: as it is, or single-quoted
 * when it holds a space (`shellquote.posixWord`). Null when refused
 * (`characterAllowed`).
 */
export function characterArgument(spec: string | null): string | null {
  return characterAllowed(spec) ? posixWord(spec) : null;
}

/** One shell's check and apply commands. */
export interface ApplyCommands {
  check: string;
  apply: string;
}

/**
 * The commands that check and apply the file, as the local Keybinds view
 * picks them: `binds coach --apply` when a key changes, `macros fix --apply`
 * when only macros do. Both check the proposal, show the plan and ask before
 * writing; `char proposal --file` only checks. Each names the character
 * (`--character`): without it, `char proposal` checks the character whose
 * lab-addon file was written last. `check` and `apply` are for a POSIX
 * shell, `powershell` holds the same two for PowerShell (M26-19). Null when
 * the reports name no character the commands can carry.
 */
export function applyCommands(
  changes: Change[],
  fileName: string,
  characterSpec: string | null,
): (ApplyCommands & { powershell: ApplyCommands }) | null {
  if (!characterAllowed(characterSpec)) return null;
  const keys = changes.some((c) => "key" in c);
  const check = [...BATTLEHONED, "char", "proposal", "--file", fileName, "--character", characterSpec];
  const apply = [...BATTLEHONED, ...(keys ? ["binds", "coach"] : ["macros", "fix"]), "--apply", fileName, "--character", characterSpec];
  return {
    check: quoteCommand("posix", check),
    apply: quoteCommand("posix", apply),
    powershell: { check: quoteCommand("powershell", check), apply: quoteCommand("powershell", apply) },
  };
}

// ─── copying another character's keys ───────────────────────────────────────

/**
 * What a copy may bind: a command one of this character's keys holds. The
 * lab-addon records only the commands that hold a key, and the local check
 * refuses a bind to any other, even a default bar's button; the synced
 * reports name no more than that.
 */
export function canCopyCommand(command: string, rows: Map<string, { command: string | null }>): boolean {
  if (!bindableCommand(command)) return false;
  for (const r of rows.values()) if (r.command === command) return true;
  return false;
}

/** One line of another character's bindings file, as its `binds list` gives it. */
export interface TheirBinding {
  key: string;
  action: string;
}

export interface CopyResult {
  changes: Change[];
  /** Keys changed to match theirs. */
  made: number;
  /** Their keys left as they are here: a command this character's reports do not name, or one bound straight to a spell, item, macro or click. */
  left: number;
  /** Keys here that run a spell, item, macro or click bound straight to the key: never changed by a copy. */
  kept: number;
}

/**
 * Their keys as changes, as the local view's "Copy their keys": each key
 * their bindings file names goes to the same command here. A key that here
 * holds a spell, item, macro or click bound straight to it is left alone,
 * and so is a key of theirs whose command is not one this character's
 * reports name (a change may bind only a command the character's own record
 * lists; the local check refuses any other). Keys their file does not name
 * are not touched: the file leaves out the keys at the game's defaults.
 */
export function copyKeys(
  changes: Change[],
  mine: Map<string, { command: string | null }>,
  theirs: TheirBinding[],
): CopyResult {
  let out = changes;
  let made = 0;
  let left = 0;
  let kept = 0;
  const seen = new Set<string>();
  for (const b of theirs) {
    if (seen.has(b.key)) continue;
    seen.add(b.key);
    if (!proposableKey(b.key)) {
      left += 1;
      continue;
    }
    const want = b.action === "NONE" ? null : b.action;
    if (want !== null && !canCopyCommand(want, mine)) {
      left += 1;
      continue;
    }
    const here = mine.get(b.key);
    if (here && commandUnknown({ key: b.key, command: here.command, known: here.command !== null }, out)) {
      // Bound here to something the reports do not name: never overwritten.
      kept += 1;
      continue;
    }
    const now = effectiveCommand(here?.command ?? null, out, b.key);
    if (now === want) continue;
    if (now !== null && !bindableCommand(now)) {
      kept += 1;
      continue;
    }
    out = withChange(out, want === null ? { op: "unbind", key: b.key } : { op: "bind", key: b.key, command: want });
    made += 1;
  }
  return { changes: out, made, left, kept };
}

/** A change in words, shown. */
export function changeWords(c: Change, commandWords: (command: string) => string = visible): string {
  if (c.op === "bind") return `Bind ${visible(c.key)} to ${commandWords(c.command)}`;
  if (c.op === "unbind") return `Unbind ${visible(c.key)}`;
  const which = `${c.scope} macro “${visible(c.name)}”`;
  if (c.op === "macro set") return `Change the ${which}`;
  if (c.op === "macro add") return `Add a new ${which}`;
  return `Remove the ${which}`;
}

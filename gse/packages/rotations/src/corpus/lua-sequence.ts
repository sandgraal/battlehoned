/**
 * A focused parser for the GSE "RegisterAddon" Lua sequence table — the
 * `MacroVersions` blueprint shared as `sequences_manifest.lua` (and the
 * per-spec `gse/*.lua` tables) in community GSE3 addon packages. This is the
 * only shareable form of a GSE macro on GitHub: the raw `!GSE3!` export
 * strings people post are overwhelmingly `!GSE3!+` ChaCha20-DRM envelopes,
 * which `@gse/core` refuses and which we never produce or strip (AGENTS.md;
 * ADR-0012/0013). The Lua table is plain data, attributable to its author,
 * and is what we ingest.
 *
 * This is not a general Lua interpreter. It reads the restricted value subset
 * these files use — tables, short strings (`"…"`/`'…'`), long strings
 * (`[[…]]`), numbers, and `true`/`false`/`nil` — with `--` line and `--[[…]]`
 * block comments skipped. It never evaluates anything, so a `/run …` line or a
 * Lua `PreMacro` block is carried verbatim as text, exactly as the author
 * wrote it. Nothing here reads combat state or claims a sequence reacts to it;
 * a `/run` blob that reads auras is preserved as a string and, in the model,
 * lands in a macro block the compiler and validator can measure.
 *
 * The adapter (`luaSequenceToModel`) maps a parsed table into the `@gse/core`
 * `Sequence` model so every corpus entry decodes, validates and round-trips
 * through the same gate as the editor and the wizard.
 */
import {
  type ActionBlock,
  EMITTED_GSE_VERSION,
  type GseBlock,
  type LoopBlock,
  type MetaData,
  type Sequence,
  type StepFunction,
  type Version,
} from "@gse/core";

/** A parsed Lua value: string, number, boolean, nil (`null`) or a table. */
export type LuaValue = string | number | boolean | null | LuaTable;

/**
 * A parsed Lua table, order-preserving. `entries` keeps every field in source
 * order; `key` is `null` for a positional (array-part) entry, a `number` for a
 * `[n]=` entry, or a `string` for an `Ident=`/`["k"]=` entry.
 */
export interface LuaTable {
  readonly kind: "table";
  readonly entries: ReadonlyArray<{ key: string | number | null; value: LuaValue }>;
}

const isTable = (v: LuaValue | undefined): v is LuaTable =>
  typeof v === "object" && v !== null && (v as LuaTable).kind === "table";

/** The value of a named field, or `undefined`. */
function field(table: LuaTable, name: string): LuaValue | undefined {
  for (const entry of table.entries) if (entry.key === name) return entry.value;
  return undefined;
}

/** The positional (array-part) values of a table, in order. */
function positional(table: LuaTable): LuaValue[] {
  return table.entries.filter((e) => e.key === null).map((e) => e.value);
}

/** The integer-keyed (`[n]=`) entries of a table, ascending. */
function integerEntries(table: LuaTable): Array<{ index: number; value: LuaValue }> {
  return table.entries
    .filter((e): e is { key: number; value: LuaValue } => typeof e.key === "number")
    .map((e) => ({ index: e.key, value: e.value }))
    .sort((a, b) => a.index - b.index);
}

/** A syntax error naming the byte offset, so a malformed source is caught, not guessed at. */
export class LuaParseError extends Error {
  constructor(message: string, pos: number) {
    super(`${message} (at offset ${pos})`);
    this.name = "LuaParseError";
  }
}

class Cursor {
  constructor(
    readonly src: string,
    public pos = 0,
  ) {}

  eof(): boolean {
    return this.pos >= this.src.length;
  }

  peek(offset = 0): string {
    return this.src[this.pos + offset] ?? "";
  }

  /** Skip whitespace, `--` line comments and `--[[ … ]]` block comments. */
  skipTrivia(): void {
    for (;;) {
      const c = this.peek();
      if (c === " " || c === "\t" || c === "\r" || c === "\n") {
        this.pos += 1;
        continue;
      }
      if (c === "-" && this.peek(1) === "-") {
        this.pos += 2;
        if (this.peek() === "[" && this.peek(1) === "[") {
          this.pos += 2;
          const end = this.src.indexOf("]]", this.pos);
          this.pos = end === -1 ? this.src.length : end + 2;
        } else {
          const nl = this.src.indexOf("\n", this.pos);
          this.pos = nl === -1 ? this.src.length : nl + 1;
        }
        continue;
      }
      return;
    }
  }
}

/** Parse a Lua manifest, returning every `Sequences["Name"] = { … }` table by name, in order. */
export function parseSequencesManifest(src: string): Array<{ name: string; table: LuaTable }> {
  const out: Array<{ name: string; table: LuaTable }> = [];
  const assignment = /Sequences\s*\[\s*"([^"]+)"\s*\]\s*=\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = assignment.exec(src)) !== null) {
    const cursor = new Cursor(src, match.index + match[0].length - 1); // at the `{`
    const table = parseTable(cursor);
    out.push({ name: match[1] ?? "", table });
  }
  if (out.length === 0) throw new LuaParseError('no Sequences["…"] = { … } assignment found', 0);
  return out;
}

function parseValue(c: Cursor): LuaValue {
  c.skipTrivia();
  const ch = c.peek();
  if (ch === "{") return parseTable(c);
  if (ch === '"' || ch === "'") return parseShortString(c);
  if (ch === "[" && (c.peek(1) === "[" || c.peek(1) === "=")) return parseLongString(c);
  if (ch === "-" || (ch >= "0" && ch <= "9")) return parseNumber(c);
  if (/[A-Za-z_]/.test(ch)) return parseKeyword(c);
  throw new LuaParseError(`unexpected character ${JSON.stringify(ch)}`, c.pos);
}

function parseTable(c: Cursor): LuaTable {
  if (c.peek() !== "{") throw new LuaParseError("expected {", c.pos);
  c.pos += 1;
  const entries: Array<{ key: string | number | null; value: LuaValue }> = [];
  for (;;) {
    c.skipTrivia();
    if (c.eof()) throw new LuaParseError("unterminated table", c.pos);
    if (c.peek() === "}") {
      c.pos += 1;
      return { kind: "table", entries };
    }
    entries.push(parseField(c));
    c.skipTrivia();
    if (c.peek() === "," || c.peek() === ";") c.pos += 1;
  }
}

function parseField(c: Cursor): { key: string | number | null; value: LuaValue } {
  const ch = c.peek();
  // `[key] = value`
  if (ch === "[" && c.peek(1) !== "[" && c.peek(1) !== "=") {
    c.pos += 1;
    const key = parseValue(c);
    c.skipTrivia();
    if (c.peek() !== "]") throw new LuaParseError("expected ] in [key]", c.pos);
    c.pos += 1;
    c.skipTrivia();
    if (c.peek() !== "=") throw new LuaParseError("expected = after [key]", c.pos);
    c.pos += 1;
    if (typeof key !== "string" && typeof key !== "number") {
      throw new LuaParseError("table key must be a string or number", c.pos);
    }
    return { key, value: parseValue(c) };
  }
  // `Ident = value` — only when an `=` follows the identifier; otherwise positional.
  if (/[A-Za-z_]/.test(ch)) {
    const save = c.pos;
    const ident = readIdentifier(c);
    c.skipTrivia();
    if (c.peek() === "=" && c.peek(1) !== "=") {
      c.pos += 1;
      return { key: ident, value: parseValue(c) };
    }
    c.pos = save; // not a keyed field; parse as a positional value (keyword)
  }
  return { key: null, value: parseValue(c) };
}

function readIdentifier(c: Cursor): string {
  const start = c.pos;
  while (/[A-Za-z0-9_]/.test(c.peek())) c.pos += 1;
  return c.src.slice(start, c.pos);
}

function parseKeyword(c: Cursor): LuaValue {
  const ident = readIdentifier(c);
  if (ident === "true") return true;
  if (ident === "false") return false;
  if (ident === "nil") return null;
  throw new LuaParseError(`unexpected bareword ${JSON.stringify(ident)}`, c.pos);
}

function parseShortString(c: Cursor): string {
  const quote = c.peek();
  c.pos += 1;
  let out = "";
  for (;;) {
    if (c.eof()) throw new LuaParseError("unterminated string", c.pos);
    const ch = c.peek();
    if (ch === "\\") {
      const next = c.peek(1);
      const map: Record<string, string> = {
        n: "\n",
        t: "\t",
        r: "\r",
        '"': '"',
        "'": "'",
        "\\": "\\",
      };
      out += map[next] ?? next;
      c.pos += 2;
      continue;
    }
    if (ch === quote) {
      c.pos += 1;
      return out;
    }
    out += ch;
    c.pos += 1;
  }
}

function parseLongString(c: Cursor): string {
  if (c.peek() !== "[") throw new LuaParseError("expected [ opening long string", c.pos);
  c.pos += 1;
  let level = 0;
  while (c.peek() === "=") {
    level += 1;
    c.pos += 1;
  }
  if (c.peek() !== "[") throw new LuaParseError("malformed long-string opener", c.pos);
  c.pos += 1;
  const close = `]${"=".repeat(level)}]`;
  const end = c.src.indexOf(close, c.pos);
  if (end === -1) throw new LuaParseError("unterminated long string", c.pos);
  let body = c.src.slice(c.pos, end);
  if (body.startsWith("\r\n")) body = body.slice(2);
  else if (body.startsWith("\n")) body = body.slice(1); // Lua strips one leading newline
  c.pos = end + close.length;
  return body;
}

function parseNumber(c: Cursor): number {
  const start = c.pos;
  if (c.peek() === "-") c.pos += 1;
  while (/[0-9.eExXa-fA-F+]/.test(c.peek())) c.pos += 1;
  const text = c.src.slice(start, c.pos);
  const value = Number(text);
  if (Number.isNaN(value)) throw new LuaParseError(`invalid number ${JSON.stringify(text)}`, start);
  return value;
}

// --- mapping the parsed table into the @gse/core Sequence model ------------

const KNOWN_STEP_FUNCTIONS = new Set<StepFunction>([
  "Priority",
  "Sequential",
  "Random",
  "ReversePriority",
]);

/** Every string in a Lua value that is (or contains) macro lines. */
function stringLines(value: LuaValue | undefined): string[] {
  if (value === undefined) return [];
  if (typeof value === "string") return value.length === 0 ? [] : [value];
  if (isTable(value)) {
    // KeyPress/PreMacro/PostMacro/KeyRelease are array-part string tables.
    return positional(value).filter((v): v is string => typeof v === "string");
  }
  return [];
}

/** A macro-type Action block carrying one line of macro (or `/run`, or a Lua blob) verbatim. */
function macroBlock(line: string): ActionBlock {
  return { Type: "Action", type: "macro", macro: line };
}

/** A Priority/… Loop over the body lines, children integer-keyed beside the config keys. */
function loopBlock(lines: readonly string[], stepFunction: StepFunction): LoopBlock {
  const children = lines.map(macroBlock);
  const numbered = Object.fromEntries(children.map((child, i) => [String(i + 1), child]));
  return { Type: "Loop", StepFunction: stepFunction, ...numbered } as LoopBlock;
}

/**
 * How the MacroVersions blueprint maps to one `@gse/core` Version:
 * - `StepFunction` is applied to a Loop block wrapping the body — never to the
 *   Version, because GSE ignores a version-level StepFunction (validator rule
 *   `W_VERSION_STEPFUNCTION_IGNORED`; `Storage.lua` CompileTemplate).
 * - `KeyPress`/`KeyRelease` become the Version's inert `KeyPress`/`KeyRelease`
 *   (GSE2 carry-over; modelled for a lossless round trip, never compiled).
 * - `PreMacro`/`PostMacro` and the array-part (`Main` or positional) lines
 *   become macro-type Action blocks: PreMacro before the loop, the body inside
 *   it, PostMacro after. A `PreMacro` written as a raw Lua string lands in one
 *   macro block verbatim, so the compiler measures it and the validator can
 *   flag it (typically over the 255-character block limit).
 */
function versionFromLua(vt: LuaTable): Version {
  const keyPress = stringLines(field(vt, "KeyPress"));
  const keyRelease = stringLines(field(vt, "KeyRelease"));
  const preMacro = stringLines(field(vt, "PreMacro"));
  const postMacro = stringLines(field(vt, "PostMacro"));

  const mainField = field(vt, "Main");
  const body =
    mainField !== undefined
      ? stringLines(mainField)
      : positional(vt).filter((v): v is string => typeof v === "string");

  const rawStep = field(vt, "StepFunction");
  const stepFunction =
    typeof rawStep === "string" && KNOWN_STEP_FUNCTIONS.has(rawStep as StepFunction)
      ? (rawStep as StepFunction)
      : "Sequential";

  const actions: GseBlock[] = [
    ...preMacro.map(macroBlock),
    loopBlock(body, stepFunction),
    ...postMacro.map(macroBlock),
  ];

  const version: Version = { Actions: actions };
  if (keyPress.length > 0) version.KeyPress = keyPress;
  if (keyRelease.length > 0) version.KeyRelease = keyRelease;
  return version;
}

/** The result of mapping one parsed Lua sequence table into the model. */
export interface MappedSequence {
  /** The `Sequences["…"]` key from the manifest. */
  name: string;
  /** The `@gse/core` model, ready to `encode`, `decode`, `validate`. */
  sequence: Sequence;
}

/**
 * Map a parsed `Sequences["Name"] = { … }` table into a `@gse/core` Sequence.
 * The result carries the author verbatim; the caller pairs it with a
 * provenance row. Nothing here asserts or implies combat-state reactivity.
 */
export function luaSequenceToModel(name: string, table: LuaTable): MappedSequence {
  const specId = field(table, "SpecID");
  const author = field(table, "Author");
  const help = field(table, "Help");
  const mv = field(table, "MacroVersions");
  if (!isTable(mv)) throw new LuaParseError(`${name} has no MacroVersions table`, 0);

  const versionTables = integerEntries(mv);
  if (versionTables.length === 0) throw new LuaParseError(`${name} has no MacroVersions[n]`, 0);

  const versions: Record<string, Version> = {};
  for (const { index, value } of versionTables) {
    if (!isTable(value))
      throw new LuaParseError(`${name} MacroVersions[${index}] is not a table`, 0);
    versions[String(index)] = versionFromLua(value);
  }
  const defaultKey = versionTables[0]?.index ?? 1;

  const metaData: MetaData = {
    Name: name,
    ...(typeof author === "string" ? { Author: author } : {}),
    ...(typeof specId === "number" ? { SpecID: specId } : {}),
    ...(typeof help === "string" ? { Help: help } : {}),
    Default: defaultKey,
    GSEVersion: EMITTED_GSE_VERSION,
  };

  return { name, sequence: { MetaData: metaData, Versions: versions } };
}

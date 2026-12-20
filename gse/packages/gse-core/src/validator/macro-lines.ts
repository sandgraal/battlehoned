/**
 * A structural reading of WoW macro text for the validator: slash command,
 * `;`-separated clauses, `[…]` conditional groups and the payload of each
 * clause. `docs/MACRO_CONVENTIONS.md` §1 (commands) and §2 (conditionals,
 * units) are the whitelists; nothing here evaluates a conditional — that is
 * the game client's job at click time — and nothing here reads combat state.
 *
 * GSE's own line handling (`GSE.CompileMacroText`) is mirrored by
 * `compiler/macro-text.ts`; this scanner sees the same lines.
 */
import { splitLines } from "../compiler/macro-text";

/** §1 slash command whitelist, without the slash, lowercase. */
export const COMMAND_WHITELIST: ReadonlySet<string> = new Set([
  // Casting and items
  "cast",
  "spell",
  "castsequence",
  "castrandom",
  "use",
  "userandom",
  "stopcasting",
  "cancelqueuedspell",
  "cancelaura",
  "cancelform",
  "startattack",
  "stopattack",
  // Targeting
  "target",
  "targetenemy",
  "targetfriend",
  "targetlasttarget",
  "cleartarget",
  "stopspelltarget",
  "focus",
  "clearfocus",
  "assist",
  // Pet
  "petattack",
  "petfollow",
  "petstay",
  "petpassive",
  "petdefensive",
  "petassist",
  "petautocaston",
  "petautocastoff",
  "petmoveto",
  // Equipment and movement
  "equip",
  "equipslot",
  "dismount",
  "leavevehicle",
  // Flow and UI
  "click",
  "stopmacro",
  "swapactionbar",
  "changeactionbar",
  "script",
]);

/** Chat commands (§1): restricted in combat, a warning inside a sequence body rather than unknown. */
export const CHAT_COMMANDS: ReadonlySet<string> = new Set([
  "say",
  "s",
  "yell",
  "y",
  "emote",
  "e",
  "em",
  "me",
  "party",
  "p",
  "raid",
  "r",
  "raidwarning",
  "rw",
  "guild",
  "g",
  "officer",
  "o",
  "whisper",
  "w",
  "tell",
  "t",
  "reply",
  "instance",
  "i",
  "bg",
  "battleground",
  "join",
  "channel",
]);

/** Commands whose payload names spells: `/cast`-family. */
export const CAST_COMMANDS: ReadonlySet<string> = new Set([
  "cast",
  "spell",
  "castsequence",
  "castrandom",
]);

/** Commands whose payload names items or slots: `/use`-family. */
export const USE_COMMANDS: ReadonlySet<string> = new Set(["use", "userandom"]);

/** §2 conditional names (the part before `:`), lowercase; every one accepts a `no` prefix. */
export const CONDITIONAL_WHITELIST: ReadonlySet<string> = new Set([
  // Target-evaluated
  "exists",
  "help",
  "harm",
  "dead",
  "party",
  "raid",
  "unithasvehicleui",
  // Player state
  "combat",
  "channeling",
  "stealth",
  "mounted",
  "flying",
  "flyable",
  "advflyable",
  "swimming",
  "indoors",
  "outdoors",
  "resting",
  "petbattle",
  "pvpcombat",
  "canexitvehicle",
  "group",
  "form",
  "stance",
  "spec",
  "known",
  "pet",
  "equipped",
  "worn",
  // UI and input
  "mod",
  "modifier",
  "button",
  "btn",
  "actionbar",
  "bar",
  "bonusbar",
  "extrabar",
  "overridebar",
  "possessbar",
  "shapeshift",
  "vehicleui",
  "cursor",
]);

/** §2 units: the fixed names, then `party1-4`, `raid1-40`, `arena1-3`, `boss1-5`. */
const UNIT_NAMES: ReadonlySet<string> = new Set([
  "player",
  "target",
  "focus",
  "mouseover",
  "pet",
  "none",
  "cursor",
  "targettarget",
  "focustarget",
]);
const NUMBERED_UNIT = /^(?:party[1-4]|raid(?:[1-9]|[1-3][0-9]|40)|arena[1-3]|boss[1-5])$/;

export function isWhitelistedUnit(unit: string): boolean {
  const lower = unit.toLowerCase();
  return UNIT_NAMES.has(lower) || NUMBERED_UNIT.test(lower);
}

/** One `name[:value]`, `noname` or `@unit` inside a bracket group. */
export interface Conditional {
  /** The token as written, trimmed. */
  raw: string;
  /** The conditional name without its `no` prefix and `:value`, lowercase; `"@"` for a unit. */
  name: string;
  negated: boolean;
  value?: string;
  /** The unit named by `@unit` or `target=unit`. */
  unit?: string;
}

/** One `[…]` group: its conditionals are ANDed. Adjacent groups are ORed. */
export interface ConditionalGroup {
  raw: string;
  conditionals: Conditional[];
}

/** One `;`-separated alternative: its OR groups and the payload after them. */
export interface Clause {
  groups: ConditionalGroup[];
  /** Text after the last bracket group, trimmed. */
  payload: string;
  /** `[` opened and never closed, or a bracket group that could not be read. */
  malformed?: string;
}

export type ScannedLine =
  | { kind: "blank" | "comment" | "directive" | "variable"; index: number; raw: string }
  /** Text with no leading `/`: WoW sends it to chat. */
  | { kind: "text"; index: number; raw: string }
  | {
      kind: "command";
      index: number;
      raw: string;
      /** Without the slash, lowercase. */
      command: string;
      clauses: Clause[];
    };

const BRACKET_GROUP = /^\s*\[([^\]]*)\]/;

function parseConditional(raw: string): Conditional {
  const token = raw.trim();
  if (token.startsWith("@")) return { raw: token, name: "@", negated: false, unit: token.slice(1) };
  const lower = token.toLowerCase();
  if (lower.startsWith("target=")) {
    return { raw: token, name: "@", negated: false, unit: token.slice("target=".length) };
  }
  const colon = lower.indexOf(":");
  let name = colon < 0 ? lower : lower.slice(0, colon);
  const value = colon < 0 ? undefined : token.slice(colon + 1);
  let negated = false;
  if (name.startsWith("no") && name.length > 2 && !CONDITIONAL_WHITELIST.has(name)) {
    name = name.slice(2);
    negated = true;
  }
  const conditional: Conditional = { raw: token, name, negated };
  if (value !== undefined) conditional.value = value;
  return conditional;
}

function parseClause(text: string): Clause {
  const groups: ConditionalGroup[] = [];
  let rest = text;
  let malformed: string | undefined;
  for (;;) {
    const match = BRACKET_GROUP.exec(rest);
    if (match === null) break;
    const inner = match[1] ?? "";
    groups.push({
      raw: match[0].trim(),
      conditionals: inner
        .split(",")
        .map((token) => token.trim())
        .filter((token) => token !== "")
        .map(parseConditional),
    });
    rest = rest.slice(match[0].length);
  }
  const payload = rest.trim();
  if (payload.startsWith("[")) malformed = payload;
  const clause: Clause = { groups, payload: malformed === undefined ? payload : "" };
  if (malformed !== undefined) clause.malformed = malformed;
  return clause;
}

const COMMAND_LINE = /^\/([^\s[]*)\s*(.*)$/;

/** Read one line. `index` is 1-based, for messages. */
export function scanLine(raw: string, index: number): ScannedLine {
  const trimmed = raw.replace(/^\s+/, "");
  if (trimmed === "") return { kind: "blank", index, raw };
  if (trimmed.startsWith("--")) return { kind: "comment", index, raw };
  if (trimmed.startsWith("#")) return { kind: "directive", index, raw };
  if (trimmed.startsWith("=")) return { kind: "variable", index, raw };
  const match = COMMAND_LINE.exec(trimmed);
  if (match === null) return { kind: "text", index, raw };
  const command = (match[1] ?? "").toLowerCase();
  const rest = match[2] ?? "";
  const clauses = rest.split(";").map(parseClause);
  return { kind: "command", index, raw, command, clauses };
}

/** Read a whole macro body, one entry per line. */
export function scanMacroText(text: string): ScannedLine[] {
  return splitLines(text).map((line, index) => scanLine(line, index + 1));
}

// ---------------------------------------------------------------------------
// Payload items: what a cast- or use-family clause names
// ---------------------------------------------------------------------------

export type PayloadItem =
  | { kind: "id"; raw: string; id: number; bang: boolean }
  | { kind: "item-link"; raw: string; id?: number }
  | { kind: "spell-link"; raw: string; id?: number }
  | { kind: "null"; raw: string }
  | { kind: "name"; raw: string; name: string; bang: boolean };

/** `reset=…` on a `/castsequence`, split at `/`. */
export interface ResetSpec {
  raw: string;
  parts: string[];
}

export interface CastSequencePayload {
  reset?: ResetSpec;
  items: PayloadItem[];
}

const RESET_PREFIX = /^reset=(\S*)\s*/i;
const ITEM_LINK = /\|Hitem:(\d+)/;
const SPELL_LINK = /\|Hspell:(\d+)/;

export function parsePayloadItem(raw: string): PayloadItem | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return undefined;
  const itemLink = ITEM_LINK.exec(trimmed);
  if (itemLink !== null) {
    const id = Number(itemLink[1]);
    return Number.isSafeInteger(id)
      ? { kind: "item-link", raw: trimmed, id }
      : { kind: "item-link", raw: trimmed };
  }
  const spellLink = SPELL_LINK.exec(trimmed);
  if (spellLink !== null) {
    const id = Number(spellLink[1]);
    return Number.isSafeInteger(id)
      ? { kind: "spell-link", raw: trimmed, id }
      : { kind: "spell-link", raw: trimmed };
  }
  if (trimmed.toLowerCase() === "null") return { kind: "null", raw: trimmed };
  const bang = trimmed.startsWith("!");
  const body = bang ? trimmed.slice(1).trim() : trimmed;
  if (/^\d+$/.test(body) && Number.isSafeInteger(Number(body))) {
    return { kind: "id", raw: trimmed, id: Number(body), bang };
  }
  return { kind: "name", raw: trimmed, name: body, bang };
}

function splitItems(list: string): PayloadItem[] {
  return list
    .split(",")
    .map(parsePayloadItem)
    .filter((item): item is PayloadItem => item !== undefined);
}

/** The spells a `/castsequence` clause names, with its `reset=` spec. */
export function parseCastSequence(payload: string): CastSequencePayload {
  const match = RESET_PREFIX.exec(payload);
  if (match === null) return { items: splitItems(payload) };
  const raw = match[1] ?? "";
  return {
    reset: { raw, parts: raw.split("/").filter((part) => part !== "") },
    items: splitItems(payload.slice(match[0].length)),
  };
}

/**
 * What a cast- or use-family clause names: one item for `/cast`, `/spell`
 * and `/use`; a comma list for `/castsequence`, `/castrandom` and
 * `/userandom`. `/use <bag> <slot>` is two numbers and is not an item id.
 */
export function payloadItemsOf(command: string, payload: string): PayloadItem[] {
  switch (command) {
    case "castsequence":
      return parseCastSequence(payload).items;
    case "castrandom":
    case "userandom":
      return splitItems(payload);
    case "use": {
      if (/^\d+\s+\d+$/.test(payload.trim())) return [];
      const item = parsePayloadItem(payload);
      return item === undefined ? [] : [item];
    }
    default: {
      const item = parsePayloadItem(payload);
      return item === undefined ? [] : [item];
    }
  }
}

/** Every group has a non-negated `name` conditional — the clause cannot fire without it. */
export function gatedBy(clause: Clause, name: string, negated = false): boolean {
  return (
    clause.groups.length > 0 &&
    clause.groups.every((group) =>
      group.conditionals.some((c) => c.name === name && c.negated === negated),
    )
  );
}

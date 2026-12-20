/**
 * The rule walk — one Sequence, Macro or Variable at a time.
 *
 * Everything here is structural and out of combat: the shape of the model,
 * the text of its macro lines, the facts the caller passed about a spell
 * (whether it triggers the global cooldown, what role a template gives it).
 * No rule reads or claims to read combat state; GSE cannot, and neither can
 * this file.
 */
import type { CompileOptions, GseObject } from "../index";
import { scanDependencies } from "../index";
import { compileMacroText, isMacroTextBody } from "../compiler/macro-text";
import {
  BLOCK_TYPES,
  CONTEXT_KEYS,
  LIMITS,
  checkSpecId,
  integerKeys,
  isKnownBlockType,
  isKnownSecureButtonType,
  isKnownStepFunction,
  type Sequence,
  type Version,
} from "../schema";
import { VERSION_LEVEL_RULES } from "./catalogue";
import type { Finding, SpellFacts, ValidationContext, ValidatorSeams } from "./index";
import {
  CAST_COMMANDS,
  CHAT_COMMANDS,
  COMMAND_WHITELIST,
  CONDITIONAL_WHITELIST,
  USE_COMMANDS,
  gatedBy,
  isWhitelistedUnit,
  parseCastSequence,
  payloadItemsOf,
  scanMacroText,
  type Clause,
  type PayloadItem,
  type ScannedLine,
} from "./macro-lines";
import type { Emit, Emitter, Where } from "./sink";

type Rec = Record<string, unknown>;

/** GSE's minimum `GSEVersion` for a GSE3 import (`docs/GSE_FORMAT.md` §1.8): strictly above 3200. */
const GSEVERSION_FLOOR = 3200;

/** §4 `W_PRIORITY_TOO_LONG`: more children than this in one Priority loop. */
const PRIORITY_CHILD_LIMIT = 15;

/** §4 `W_GCD_IN_REPEAT`: a Repeat whose Interval is at most this starves the rotation. */
const REPEAT_STARVE_INTERVAL = 2;

/** The spell tags `W_INTERRUPT_IN_BODY` covers (§4, §5.4). */
const REACTIVE_TAGS: ReadonlySet<string> = new Set([
  "interrupt",
  "defensive",
  "external",
  "raid-cooldown",
]);

// ---------------------------------------------------------------------------
// Lua semantics the walk depends on (the compiler keeps its own copies)
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Rec {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `GSE.isEmpty`: nil, `""`, or a table with nothing in it. */
function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === "object") return Object.keys(value).length === 0;
  return false;
}

function isLuaTruthy(value: unknown): boolean {
  return value !== undefined && value !== null && value !== false;
}

/** `tonumber`: a number, or a numeric string; anything else is NaN. */
function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return Number.NaN;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
  }
  return Number.NaN;
}

/** `ipairs` over a Loop's integer keys: `1, 2, …` up to the first gap. */
function contiguousChildCount(block: Rec): number {
  let count = 0;
  for (let index = 1; ; index += 1) {
    const child = block[String(index)];
    if (!Object.hasOwn(block, String(index)) || child === undefined || child === null) return count;
    count += 1;
  }
}

// ---------------------------------------------------------------------------
// What one walk collects for the rules that need the whole model
// ---------------------------------------------------------------------------

/** A `/click <name>` line, for `E_CLICK_INTO_MACRO_BLOCKS` at Collection level. */
export interface ClickSite {
  /** The clicked button or sequence name, first token of the payload. */
  target: string;
  /** Where the line sits, as the finding should carry it. */
  where: Where;
}

/** Everything a walk found that a later, wider check may need. */
export interface WalkScan {
  clicks: ClickSite[];
  /** `"Versions.1 block 2"` for every macro-type Action or Repeat block. */
  macroBlocks: string[];
  /** A `/castsequence` named spell ids while `level`/`knownSpells` were absent (`W_NO_LEVEL_CONTEXT`). */
  levelChecksSkipped: boolean;
}

export function emptyScan(): WalkScan {
  return { clicks: [], macroBlocks: [], levelChecksSkipped: false };
}

interface Walk {
  ctx: ValidationContext;
  sink: Emitter;
  emit: Emit;
  scan: WalkScan;
}

function walkOf(ctx: ValidationContext, sink: Emitter, scan: WalkScan): Walk {
  return { ctx, sink, emit: sink.emit, scan };
}

function spellFacts(ctx: ValidationContext, id: number): SpellFacts | undefined {
  return ctx.spells?.get(id);
}

function spellLabel(ctx: ValidationContext, id: number): string {
  const facts = spellFacts(ctx, id);
  return facts === undefined ? `spell ${id}` : `${facts.name} (${id})`;
}

const hasLevelContext = (ctx: ValidationContext): boolean =>
  ctx.level !== undefined && ctx.knownSpells !== undefined;

// ---------------------------------------------------------------------------
// Macro lines
// ---------------------------------------------------------------------------

interface LineSite {
  where: Where;
  line: ScannedLine;
  /** The line is part of a sequence's rotation body (an Action or Repeat block), not a stub macro. */
  body: boolean;
  /** The block is a Repeat with this effective Interval; `undefined` elsewhere. */
  repeatInterval?: number;
}

const lineRef = (site: LineSite): string => `line ${site.line.index} (${site.line.raw.trim()})`;

function checkConditionals(clause: Clause, site: LineSite, walk: Walk): void {
  const { emit } = walk;
  if (clause.malformed !== undefined) {
    emit(
      "E_UNKNOWN_CONDITIONAL",
      site.where,
      `${lineRef(site)}: the conditional text ${JSON.stringify(clause.malformed)} is not a closed [ … ] group.`,
      "Close every conditional group with ] and separate conditions with commas.",
    );
  }
  for (const group of clause.groups) {
    for (const conditional of group.conditionals) {
      if (conditional.name === "@") {
        const unit = conditional.unit ?? "";
        if (!isWhitelistedUnit(unit)) {
          emit(
            "E_UNKNOWN_CONDITIONAL",
            site.where,
            `${lineRef(site)}: @${unit} is not a unit WoW macros accept (docs/MACRO_CONVENTIONS.md §2).`,
            "Use one of @player, @target, @focus, @mouseover, @pet, @none, @cursor, @party1-4, @raid1-40, @arena1-3, @boss1-5, @targettarget or @focustarget.",
          );
        }
        continue;
      }
      if (conditional.name === "talent") {
        emit(
          "E_TALENT_COND",
          site.where,
          `${lineRef(site)}: [${conditional.raw}] — the talent conditional was removed in patch 10.0 and never matches.`,
          "Use [known:<spell id>] on the line, or an If block whose variable checks IsSpellKnown().",
        );
        continue;
      }
      if (!CONDITIONAL_WHITELIST.has(conditional.name)) {
        emit(
          "E_UNKNOWN_CONDITIONAL",
          site.where,
          `${lineRef(site)}: [${conditional.raw}] is not a conditional WoW macros accept. Macro conditionals cannot express cooldowns, buffs, health, resources or enemy count (docs/MACRO_CONVENTIONS.md §2).`,
          "Remove the conditional, or use one from the §2 whitelist.",
        );
      }
    }
  }
}

/** Body rules for one spell id a `/cast`-family clause names. */
function checkCastSpell(item: PayloadItem, clause: Clause, site: LineSite, walk: Walk): void {
  if (item.kind !== "id") return;
  const { ctx, emit } = walk;
  const facts = spellFacts(ctx, item.id);
  if (facts === undefined) return;
  const label = `${facts.name} (${item.id})`;
  const tags = facts.tags ?? [];
  if (site.body && tags.some((tag) => REACTIVE_TAGS.has(tag))) {
    emit(
      "W_INTERRUPT_IN_BODY",
      site.where,
      `${lineRef(site)}: ${label} is tagged ${tags.filter((tag) => REACTIVE_TAGS.has(tag)).join(", ")}. In the rotation body it is attempted whenever its step comes up, which spends it whether or not that was the moment you wanted it.`,
      "Move it to its own keybind or a modifier-gated line, and keep the body to the rotation (docs/MACRO_CONVENTIONS.md §5.4).",
    );
  }
  if (site.body && tags.includes("major-cooldown") && !gatedBy(clause, "combat")) {
    emit(
      "W_COOLDOWN_NO_COMBAT",
      site.where,
      `${lineRef(site)}: ${label} is a major cooldown with no [combat] conditional, so the line is attempted out of combat too, for example while the sequence is being pressed before a pull.`,
      `Write /cast [combat] ${item.id}${tags.includes("toggle") ? " (keep the ! prefix)" : ""} so the game only attempts it in combat (docs/MACRO_CONVENTIONS.md §5.3).`,
    );
  }
  if (site.body && tags.includes("toggle") && !item.bang) {
    emit(
      "W_TOGGLE_NO_BANG",
      site.where,
      `${lineRef(site)}: ${label} is a toggle. Without ! a second press while it is active turns it off.`,
      `Write /cast !${item.id} so repeated presses never cancel it.`,
    );
  }
  if (
    site.body &&
    ctx.channellingSpec === true &&
    facts.gcd === false &&
    !gatedBy(clause, "channeling", true)
  ) {
    emit(
      "W_CHANNEL_NO_NOCHANNELING",
      site.where,
      `${lineRef(site)}: ${label} is off the global cooldown and this spec channels. Without [nochanneling] the line can clip a channel that is in progress.`,
      `Write /cast [nochanneling] ${item.id} on off-GCD lines in a channelling spec.`,
    );
  }
  if (
    site.body &&
    site.repeatInterval !== undefined &&
    site.repeatInterval <= REPEAT_STARVE_INTERVAL &&
    facts.gcd === true
  ) {
    emit(
      "W_GCD_IN_REPEAT",
      site.where,
      `${lineRef(site)}: ${label} triggers the global cooldown and this Repeat re-injects it every ${site.repeatInterval} step${site.repeatInterval === 1 ? "" : "s"}, so it competes with the rotation's own GCD abilities and starves them.`,
      "Keep Repeat blocks to off-GCD lines (/startattack, trinkets, pet commands), or raise Interval to 3 or more.",
    );
  }
}

function checkCastSequence(clause: Clause, site: LineSite, walk: Walk): void {
  const { ctx, emit } = walk;
  const parsed = parseCastSequence(clause.payload);
  if (parsed.reset !== undefined && parsed.reset.parts.some((part) => /^\d+$/.test(part))) {
    emit(
      "W_RESET_SECONDS",
      site.where,
      `${lineRef(site)}: reset=${parsed.reset.raw} counts seconds since the last press, and a GSE sequence is pressed continuously, so this reset never fires.`,
      "Use reset=combat (GSE also resets to step 1 on leaving combat via InbuiltVariables.Combat), or drop the reset.",
    );
  }
  if (parsed.items.some((item) => item.kind === "null")) {
    emit(
      "W_NULL_TERMINATOR",
      site.where,
      `${lineRef(site)}: "null" as a castsequence terminator is a name the game tries to cast; the sequence parks on it until the reset condition is met.`,
      "Remove the null entry and end the list on the last real spell.",
    );
  }
  const ids = parsed.items.filter(
    (item): item is PayloadItem & { kind: "id" } => item.kind === "id",
  );
  if (ids.length === 0) return;
  if (!hasLevelContext(ctx)) {
    walk.scan.levelChecksSkipped = true;
  } else {
    const known = ctx.knownSpells ?? new Set<number>();
    for (const item of ids) {
      if (known.has(item.id)) continue;
      emit(
        "E_CASTSEQ_UNKNOWN_SPELL",
        site.where,
        `${lineRef(site)}: ${spellLabel(ctx, item.id)} is not known at level ${ctx.level}. /castsequence retries the same entry until it succeeds, so the sequence stalls on it; a plain /cast of an unlearned spell is skipped.`,
        `Use plain /cast ${item.id} lines (optionally [known:${item.id}]) instead of /castsequence while levelling (docs/MACRO_CONVENTIONS.md §5.7).`,
      );
    }
  }
  const generators = new Map<string, number>();
  const spenders = new Map<string, number>();
  for (const item of ids) {
    const resource = spellFacts(ctx, item.id)?.resource;
    if (resource === undefined) continue;
    (resource.role === "generator" ? generators : spenders).set(resource.kind, item.id);
  }
  for (const [kind, generator] of generators) {
    const spender = spenders.get(kind);
    if (spender === undefined) continue;
    emit(
      "E_CASTSEQ_GEN_SPENDER",
      site.where,
      `${lineRef(site)}: ${spellLabel(ctx, generator)} builds ${kind} and ${spellLabel(ctx, spender)} spends it in the same /castsequence. When the spender is not castable the sequence parks on it instead of building.`,
      "Put the generator and the spender on separate /cast lines in a Priority loop, and keep /castsequence to spells that are always castable in order (docs/MACRO_CONVENTIONS.md §5.6).",
    );
    break;
  }
}

function checkCastClause(command: string, clause: Clause, site: LineSite, walk: Walk): void {
  const { ctx, emit } = walk;
  const items = payloadItemsOf(command, clause.payload);
  for (const item of items) {
    if (
      item.kind === "item-link" ||
      (item.kind === "id" && (item.id === 13 || item.id === 14 || ctx.items?.has(item.id) === true))
    ) {
      const what =
        item.kind === "item-link"
          ? "an item link"
          : item.id === 13 || item.id === 14
            ? `trinket slot ${item.id}`
            : `item ${ctx.items?.get(item.id)?.name ?? ""} (${item.id})`.replace("  ", " ");
      emit(
        "E_ITEM_VIA_CAST",
        site.where,
        `${lineRef(site)}: /${command} with ${what}. /cast resolves a name or id to a spell; the item is never used.`,
        `Write /use ${item.kind === "item-link" ? "<item link>" : item.id} for items and trinket slots.`,
      );
      continue;
    }
    if (item.kind === "name") {
      emit(
        "W_SPELL_NAME",
        site.where,
        `${lineRef(site)}: "${item.name}" is a spell name. Names break across locales and talent renames; GSE stores ids.`,
        "Use the spell id instead of the name.",
      );
      continue;
    }
    checkCastSpell(item, clause, site, walk);
  }
  if (command === "castsequence") checkCastSequence(clause, site, walk);
}

function checkUseClause(command: string, clause: Clause, site: LineSite, walk: Walk): void {
  const { ctx, emit } = walk;
  for (const item of payloadItemsOf(command, clause.payload)) {
    if (item.kind === "id" && ctx.spells?.has(item.id) === true) {
      emit(
        "E_SPELL_VIA_USE",
        site.where,
        `${lineRef(site)}: /${command} with ${spellLabel(ctx, item.id)}, a spell id. /use resolves to an item; the spell is never cast.`,
        `Write /cast ${item.id} for a spell.`,
      );
      continue;
    }
    if (item.kind === "id" && (item.id === 13 || item.id === 14)) {
      if (site.body && ctx.channellingSpec === true && !gatedBy(clause, "channeling", true)) {
        emit(
          "W_CHANNEL_NO_NOCHANNELING",
          site.where,
          `${lineRef(site)}: trinket slot ${item.id} is used off the global cooldown and this spec channels. Without [nochanneling] the line can clip a channel that is in progress.`,
          `Write /use [nochanneling] ${item.id}.`,
        );
      }
    }
  }
}

/** The command-level rules for one scanned command line. */
function checkCommandLine(site: LineSite, walk: Walk): void {
  const { emit } = walk;
  const { line } = site;
  if (line.kind !== "command") return;
  const { command } = line;
  if (CHAT_COMMANDS.has(command) || /^\d+$/.test(command)) {
    emit(
      "W_CHAT_IN_BODY",
      site.where,
      `${lineRef(site)}: /${command} is a chat command. The game restricts chat from macros in combat, and every press of the sequence repeats it.`,
      "Remove the chat line, or keep it in a separate macro the player presses on purpose.",
    );
    return;
  }
  if (!COMMAND_WHITELIST.has(command)) {
    emit(
      "E_UNKNOWN_COMMAND",
      site.where,
      `${lineRef(site)}: /${command} is not a slash command the validator knows (docs/MACRO_CONVENTIONS.md §1).`,
      "Check the spelling against the §1 whitelist; the game silently ignores an unknown command.",
    );
    return;
  }
  for (const clause of line.clauses) checkConditionals(clause, site, walk);
  if (command === "targetenemy") {
    emit(
      "W_TARGETENEMY",
      site.where,
      `${lineRef(site)}: /targetenemy changes the player's target on every press, which takes targets away from tanks and marks in group content.`,
      "Make auto-targeting an opt-in, or gate it: /targetenemy [noharm][dead].",
    );
  }
  if (command === "click") {
    const target = (line.clauses[line.clauses.length - 1]?.payload ?? "").split(/\s+/)[0] ?? "";
    if (target !== "") walk.scan.clicks.push({ target, where: site.where });
  }
  for (const clause of line.clauses) {
    if (CAST_COMMANDS.has(command)) checkCastClause(command, clause, site, walk);
    else if (USE_COMMANDS.has(command)) checkUseClause(command, clause, site, walk);
  }
}

/** Every line rule over one macro body. `where` is the block or the model position the findings carry. */
export function checkMacroLines(
  text: string,
  where: Where,
  walk: Walk,
  options: { body: boolean; repeatInterval?: number },
): void {
  for (const line of scanMacroText(text)) {
    const site: LineSite = { where, line, body: options.body };
    if (options.repeatInterval !== undefined) site.repeatInterval = options.repeatInterval;
    if (line.kind === "text") {
      walk.emit(
        "W_CHAT_IN_BODY",
        where,
        `${lineRef(site)}: a line without a leading / is sent to chat by the game.`,
        "Start every line with a slash command, or remove the line.",
      );
      continue;
    }
    checkCommandLine(site, walk);
  }
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

/** `buildAction`'s reading of an Action or Repeat's secure-button type (`Storage.lua:2373-2449`). */
function effectiveSecureType(block: Rec): string {
  let type = block["type"];
  if (type === "spell" && isEmpty(block["spell"])) type = "macro";
  if (!isEmpty(type)) return String(type);
  if (!isEmpty(block["macro"])) return "macro";
  if (!isEmpty(block["item"])) return "item";
  if (!isEmpty(block["action"])) return "pet";
  if (!isEmpty(block["toy"])) return "toy";
  if (!isEmpty(block["spell"])) return "spell";
  return "macro";
}

/** The Repeat branch's Interval reading (`Storage.lua:2626-2641`, mirrored by the compiler). */
function repeatIntervalOf(block: Rec): number {
  let interval = block["Interval"];
  if (isEmpty(interval)) interval = isEmpty(block["Repeat"]) ? 2 : block["Repeat"];
  const parsed = toNumber(interval);
  return Number.isNaN(parsed) ? 2 : Math.max(0, parsed);
}

const BLOCK_TYPES_LOWER = BLOCK_TYPES.map((type) => type.toLowerCase());

/** `E_TYPE_CASE`: the reason, or `undefined` when `Type` and `type` are each in their own key. */
function typeCaseProblem(block: Rec): string | undefined {
  const blockType = block["Type"];
  const secureType = block["type"];
  if (typeof secureType === "string" && isKnownBlockType(secureType)) {
    return `type ${JSON.stringify(secureType)} names a block kind. Block kinds go in Type (capital T); the lowercase type is the secure-button kind (macro, spell, item, pet, toy).`;
  }
  if (typeof blockType === "string" && !isKnownBlockType(blockType)) {
    if (isKnownSecureButtonType(blockType)) {
      return `Type ${JSON.stringify(blockType)} names a secure-button kind. That belongs in the lowercase type; Type (capital T) is the block kind (Action, Repeat, Pause, Loop, If, Embed).`;
    }
    if (BLOCK_TYPES_LOWER.includes(blockType.toLowerCase())) {
      return `Type ${JSON.stringify(blockType)} differs from a block kind only by case; GSE compares it exactly and compiles nothing for it.`;
    }
  }
  return undefined;
}

interface Parent {
  stepFunction: string | undefined;
}

function walkBlock(
  block: unknown,
  blockPath: string,
  parent: Parent | undefined,
  walk: Walk,
  versionKey: number,
): void {
  const { emit } = walk;
  const where: Where = { blockPath, versionKey };
  if (!isRecord(block)) return; // the compiler reports W_UNKNOWN_BLOCK_TYPE for it
  const typeCase = typeCaseProblem(block);
  if (typeCase !== undefined) {
    emit(
      "E_TYPE_CASE",
      where,
      `Block ${blockPath}: ${typeCase}`,
      "Set Type to the block kind and type to the secure-button kind, each with its own spelling.",
    );
  }
  const blockType = block["Type"];
  if (!isKnownBlockType(blockType)) {
    if (typeCase === undefined) {
      emit(
        "W_UNKNOWN_BLOCK_TYPE",
        where,
        `Block ${blockPath} has ${blockType === undefined ? "no Type" : `the unknown Type ${JSON.stringify(blockType)}`}; GSE compiles nothing for it. It is kept verbatim (a GSE release may have added it — see /patch-day gse).`,
        "Use one of Action, Repeat, Pause, Loop, If or Embed.",
      );
    }
    return;
  }
  switch (blockType) {
    case "Action":
    case "Repeat":
      walkAction(block, blockType, where, walk);
      return;
    case "Pause":
      walkPause(block, where, parent, walk);
      return;
    case "Loop":
      walkLoop(block, blockPath, where, walk, versionKey);
      return;
    case "If": {
      for (const branch of ["1", "2"] as const) {
        const children = block[branch];
        if (!Array.isArray(children)) continue;
        children.forEach((child, index) => {
          walkBlock(child, `${blockPath}.${branch}.${index + 1}`, undefined, walk, versionKey);
        });
      }
      return;
    }
    case "Embed":
      return;
  }
}

function walkAction(block: Rec, blockType: "Action" | "Repeat", where: Where, walk: Walk): void {
  const { emit } = walk;
  const blockPath = where.blockPath ?? "";
  const rawType = block["type"];
  if (
    !isEmpty(rawType) &&
    !isKnownSecureButtonType(rawType) &&
    typeCaseProblem(block) === undefined
  ) {
    emit(
      "W_UNKNOWN_SECURE_TYPE",
      where,
      `Block ${blockPath} has the secure-button type ${JSON.stringify(rawType)}, which is not one of macro, spell, item, pet or toy. It is kept verbatim.`,
      "Use one of the five known secure-button types.",
    );
  }
  const effective = effectiveSecureType(block);
  const pointer = [block["unit"], block["target"]].find(
    (value) => typeof value === "string" && /^@?cursor$/i.test(value),
  );
  if ((effective === "spell" || effective === "item") && pointer !== undefined) {
    emit(
      "E_CURSOR_ON_STRUCTURED_BLOCK",
      where,
      `Block ${blockPath} is a ${effective} block targeting ${String(pointer)}. A secure ${effective} button has no @cursor unit; the cast waits for a manual placement.`,
      `Use a macro block instead: /${effective === "item" ? "use" : "cast"} [@cursor] ${String(block[effective] ?? "<id>")}.`,
    );
  }
  const isRepeat = blockType === "Repeat" || !isEmpty(block["Interval"]);
  const repeatInterval = isRepeat ? repeatIntervalOf(block) : undefined;
  const macro = block["macro"];
  const macrotext = block["macrotext"];
  let body: string | undefined;
  if (typeof macro === "string" && isMacroTextBody(macro)) body = macro;
  else if (typeof macrotext === "string") body = macrotext;
  if (effective === "macro") {
    walk.scan.macroBlocks.push(`Versions.${where.versionKey ?? "?"} block ${blockPath}`);
  }
  if (body !== undefined) {
    const options: { body: boolean; repeatInterval?: number } = { body: true };
    if (repeatInterval !== undefined) options.repeatInterval = repeatInterval;
    checkMacroLines(compileMacroText(body).join("\n"), where, walk, options);
    return;
  }
  if (effective === "spell") {
    const id = toNumber(block["spell"]);
    if (!Number.isNaN(id)) {
      const clause: Clause = { groups: [], payload: String(id) };
      const line: ScannedLine = {
        kind: "command",
        index: 1,
        raw: `/cast ${id}`,
        command: "cast",
        clauses: [clause],
      };
      const site: LineSite = { where, line, body: true };
      if (repeatInterval !== undefined) site.repeatInterval = repeatInterval;
      checkCastSpell({ kind: "id", raw: String(id), id, bang: false }, clause, site, walk);
    }
  }
}

function walkPause(block: Rec, where: Where, parent: Parent | undefined, walk: Walk): void {
  const { emit } = walk;
  const blockPath = where.blockPath ?? "";
  const ms = block["MS"];
  if (!isEmpty(ms) && ms !== "GCD" && ms !== "~~GCD~~") {
    const rate = walk.ctx.clickRateMs ?? LIMITS.defaultClickRateMs;
    const requested = toNumber(ms);
    const clicks = Number.isNaN(requested) ? undefined : Math.ceil(requested / rate);
    emit(
      "W_PAUSE_MS",
      where,
      `Pause ${blockPath} is expressed in MS. GSE currently reads any numeric MS as 1000 ms (Storage.lua Pause branch), so the game's click count differs from the one intended.`,
      clicks === undefined
        ? `Replace MS with Clicks: ceil(MS / ${rate} ms click rate).`
        : `Replace MS ${JSON.stringify(ms)} with Clicks ${clicks}: ceil(${requested} / ${rate} ms) = ${clicks} clicks at this click rate.`,
    );
  }
  if (parent?.stepFunction === "Priority" || parent?.stepFunction === "ReversePriority") {
    emit(
      "W_PAUSE_IN_PRIORITY",
      where,
      `Pause ${blockPath} sits inside a ${parent.stepFunction} loop. It counts as one child of the loop and expands to its clicks at every position it lands in, which multiplies the compiled steps.`,
      "Move the Pause outside the Priority loop, or into a Sequential loop around it.",
    );
  }
}

function walkLoop(
  block: Rec,
  blockPath: string,
  where: Where,
  walk: Walk,
  versionKey: number,
): void {
  const { emit } = walk;
  const stepFunction = block["StepFunction"];
  const known = isKnownStepFunction(stepFunction);
  if (!known && !isEmpty(stepFunction)) {
    emit(
      "W_UNKNOWN_STEP_FUNCTION",
      where,
      `Loop ${blockPath} has the unknown StepFunction ${JSON.stringify(stepFunction)}; GSE runs it as Sequential. It is kept verbatim.`,
      "Use Sequential, Priority, ReversePriority or Random.",
    );
  }
  const repeat = toNumber(block["Repeat"]);
  if (stepFunction === "Random" && repeat > 1) {
    emit(
      "W_RANDOM_REPEAT",
      where,
      `Loop ${blockPath} is Random with Repeat ${repeat}: GSE empties its child list during the first repetition, so the other ${repeat - 1} emit nothing.`,
      "Set Repeat to 1, or nest this Random Loop inside a Sequential Loop that repeats.",
    );
  }
  const childCount = contiguousChildCount(block);
  if (
    (stepFunction === "Priority" || stepFunction === "ReversePriority") &&
    childCount > PRIORITY_CHILD_LIMIT
  ) {
    emit(
      "W_PRIORITY_TOO_LONG",
      where,
      `Loop ${blockPath} is ${stepFunction} over ${childCount} children, which compiles to ${(childCount * (childCount + 1)) / 2} steps (n(n+1)/2). Past ${PRIORITY_CHILD_LIMIT} children the later entries are reached so rarely that they add steps without adding casts.`,
      `Keep a Priority loop to ${PRIORITY_CHILD_LIMIT} children or fewer; split the rest into a second loop or another version.`,
    );
  }
  const parent: Parent = { stepFunction: known ? stepFunction : "Sequential" };
  for (const index of integerKeys(block)) {
    if (index < 1) continue;
    walkBlock(block[String(index)], `${blockPath}.${index}`, parent, walk, versionKey);
  }
}

// ---------------------------------------------------------------------------
// Versions and the Sequence
// ---------------------------------------------------------------------------

function withVersion(finding: Finding, versionKey: number): Finding {
  const copy: Finding = { ...finding, versionKey };
  if (VERSION_LEVEL_RULES.has(finding.ruleId)) delete copy.blockPath;
  return copy;
}

export interface VersionResult {
  stepCount: number;
  blockLengths: Record<string, number>;
}

function walkVersion(
  version: Rec,
  versionKey: number,
  walk: Walk,
  compile: NonNullable<ValidatorSeams["compileVersion"]>,
): VersionResult {
  const { ctx, emit, sink } = walk;
  const options: CompileOptions = { versionKey };
  if (ctx.clickRateMs !== undefined) options.clickRateMs = ctx.clickRateMs;
  if (ctx.resolveEmbed !== undefined) options.resolveEmbed = ctx.resolveEmbed;
  const compiled = compile(version as Version, options);
  for (const finding of compiled.findings) sink.raw(withVersion(finding, versionKey));
  const versionWhere: Where = { versionKey };
  if (compiled.stepCount > LIMITS.compiledSteps) {
    emit(
      "E_STEPS_255",
      versionWhere,
      `Version ${versionKey} compiles to ${compiled.stepCount} steps; GSE allows ${LIMITS.compiledSteps}. Beyond that the game fails with a Lua "function or expression too complex" error.`,
      "Shorten Priority loops (n children compile to n(n+1)/2 steps), lower Repeat counts, or move Pause blocks out of Priority loops.",
    );
  }
  if (compiled.stepCount === 0) {
    emit(
      "E_EMPTY_VERSION",
      versionWhere,
      `Version ${versionKey} compiles to no steps: GSE has nothing to run when this version is selected.`,
      "Add at least one Action block, or remove the version and any MetaData route that points at it.",
    );
  }
  for (const [blockPath, length] of Object.entries(compiled.blockLengths)) {
    if (length > LIMITS.blockCharacters) {
      emit(
        "E_BLOCK_255",
        { blockPath, versionKey },
        `Block ${blockPath} compiles to ${length} characters of macro text; WoW allows ${LIMITS.blockCharacters} per macro and GSE reports "One or more MacroBlocks are over 255 characters".`,
        "Split the block into two Action blocks, or shorten its lines (ids are shorter than names).",
      );
    }
  }
  for (const pause of compiled.pauses) {
    if (pause.clicks === 0) {
      emit(
        "W_PAUSE_NOOP",
        { blockPath: pause.blockPath, versionKey },
        `Pause ${pause.blockPath} expands to one click or fewer; GSE inserts click steps only above 1, so this Pause emits nothing.`,
        "Set Clicks to 2 or more, or remove the Pause.",
      );
    }
  }
  const stepFunction = version["StepFunction"];
  if (!isEmpty(stepFunction)) {
    emit(
      "W_VERSION_STEPFUNCTION_IGNORED",
      versionWhere,
      `The version-level StepFunction ${JSON.stringify(stepFunction)} is ignored: GSE wraps Actions in a Loop with Repeat 1 and no StepFunction (Storage.lua CompileTemplate), so the top level always runs Sequentially once.`,
      "Put the Actions inside a Loop block and set its StepFunction instead.",
    );
  }
  for (const key of ["KeyPress", "KeyRelease"] as const) {
    if (!isEmpty(version[key])) {
      emit(
        "W_KEYPRESS_LEGACY",
        { versionKey, path: `Versions.${versionKey}.${key}` },
        `Version ${versionKey} carries ${key}. It is GSE2 carry-over that GSE3 keeps but never compiles; nothing in it runs.`,
        "Move the lines into a Repeat block (Interval 1–2 for every-click lines) and clear the field.",
      );
    }
  }
  const actions = version["Actions"];
  if (Array.isArray(actions)) {
    actions.forEach((block, index) =>
      walkBlock(block, String(index + 1), undefined, walk, versionKey),
    );
  }
  const inbuilt = version["InbuiltVariables"];
  if (isRecord(inbuilt)) {
    for (const [variable, slot] of [
      ["Trinket1", 13],
      ["Trinket2", 14],
    ] as const) {
      if (!isLuaTruthy(inbuilt[variable])) continue;
      const uses = trinketUses(version, slot);
      for (const blockPath of uses) {
        emit(
          "W_TRINKET_DOUBLE_INJECT",
          { blockPath, versionKey },
          `InbuiltVariables.${variable} already makes GSE inject /use ${slot} into this version, and block ${blockPath} uses slot ${slot} as well; the trinket line runs twice per step.`,
          `Turn off InbuiltVariables.${variable} or remove the /use ${slot} line.`,
        );
      }
    }
  }
  return { stepCount: compiled.stepCount, blockLengths: compiled.blockLengths };
}

/** Block paths in `version` whose macro text uses trinket `slot`. */
function trinketUses(version: Rec, slot: 13 | 14): string[] {
  const hits: string[] = [];
  const visit = (block: unknown, blockPath: string): void => {
    if (!isRecord(block)) return;
    if (block["Type"] === "Loop") {
      for (const index of integerKeys(block)) visit(block[String(index)], `${blockPath}.${index}`);
      return;
    }
    if (block["Type"] === "If") {
      for (const branch of ["1", "2"] as const) {
        const children = block[branch];
        if (Array.isArray(children))
          children.forEach((child, index) => visit(child, `${blockPath}.${branch}.${index + 1}`));
      }
      return;
    }
    const macro = block["macro"];
    const text =
      typeof macro === "string" && isMacroTextBody(macro)
        ? macro
        : typeof block["macrotext"] === "string"
          ? block["macrotext"]
          : undefined;
    if (text === undefined) return;
    for (const line of scanMacroText(text)) {
      if (line.kind !== "command" || !USE_COMMANDS.has(line.command)) continue;
      for (const clause of line.clauses) {
        if (
          payloadItemsOf(line.command, clause.payload).some(
            (item) => item.kind === "id" && item.id === slot,
          )
        ) {
          hits.push(blockPath);
          return;
        }
      }
    }
  };
  const actions = version["Actions"];
  if (Array.isArray(actions)) actions.forEach((block, index) => visit(block, String(index + 1)));
  return hits;
}

function dependencyBucketsMissing(
  declared: unknown,
  referenced: { Variables: string[]; Sequences: string[]; Macros: string[] },
): { absent: boolean; missing: string[] } {
  const missing: string[] = [];
  const absent = declared === undefined || declared === null;
  for (const bucket of ["Variables", "Sequences", "Macros"] as const) {
    const listed =
      isRecord(declared) && Array.isArray(declared[bucket]) ? (declared[bucket] as unknown[]) : [];
    for (const name of referenced[bucket]) {
      if (!listed.includes(name)) missing.push(`${bucket}: ${name}`);
    }
  }
  return { absent, missing };
}

function checkDependencies(model: GseObject, declared: unknown, where: Where, walk: Walk): void {
  const referenced = scanDependencies(model);
  const { absent, missing } = dependencyBucketsMissing(declared, referenced);
  if (missing.length === 0) return;
  walk.emit(
    "W_NO_DEPENDENCIES",
    where,
    absent
      ? `Dependencies is absent while ${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} referenced. Without it GSE cannot tell what to load with this object.`
      : `Dependencies does not list ${missing.join(", ")}, which ${missing.length === 1 ? "is" : "are"} referenced. GSE loads only what is listed.`,
    "Let the export populate Dependencies from scanDependencies(), or list every referenced variable, embedded sequence and macro.",
  );
}

export interface SequenceResult {
  stepCount: Record<string, number>;
  blockLengths: Record<string, Record<string, number>>;
}

/** Every rule that reads one Sequence. Findings go to `sink`; `scan` collects what the Collection rules need. */
export function walkSequence(
  sequence: Sequence,
  ctx: ValidationContext,
  sink: Emitter,
  scan: WalkScan,
  compile: NonNullable<ValidatorSeams["compileVersion"]>,
): SequenceResult {
  const walk = walkOf(ctx, sink, scan);
  const { emit } = walk;
  const model = sequence as unknown as Rec;
  const metaData = isRecord(model["MetaData"]) ? model["MetaData"] : {};
  const versions = isRecord(model["Versions"]) ? model["Versions"] : {};

  const specId = checkSpecId(metaData["SpecID"]);
  if (specId !== null) {
    emit(
      "E_SPECID_INVALID",
      { path: "MetaData.SpecID" },
      specId.message,
      "Set SpecID to the spec id, the class id 1–13, or 0 for every class.",
    );
  }
  const gseVersion = metaData["GSEVersion"];
  if (typeof gseVersion !== "number" || !(gseVersion > GSEVERSION_FLOOR)) {
    emit(
      "E_GSEVERSION",
      { path: "MetaData.GSEVersion" },
      gseVersion === undefined || gseVersion === null
        ? "MetaData.GSEVersion is missing; GSE refuses a GSE3 import without a numeric GSEVersion above 3200."
        : `MetaData.GSEVersion is ${typeof gseVersion === "string" ? JSON.stringify(gseVersion) : String(gseVersion)}; GSE needs a number above ${GSEVERSION_FLOOR} to import a GSE3 string.`,
      "Set GSEVersion to the numeric version of the GSE release targeted, e.g. 3300.",
    );
  }
  for (const key of [...CONTEXT_KEYS, "Default"] as const) {
    const route = metaData[key];
    if (route === undefined || route === null) continue;
    if (
      typeof route === "number" &&
      Number.isInteger(route) &&
      Object.hasOwn(versions, String(route))
    )
      continue;
    emit(
      "E_VERSION_ROUTE_MISSING",
      { path: `MetaData.${key}` },
      `MetaData.${key} points at version ${typeof route === "string" ? JSON.stringify(route) : String(route)}, which does not exist; Versions has ${integerKeys(versions).join(", ") || "no versions"}. GSE finds nothing to run in that context.`,
      `Point ${key} at an existing version key, or remove it so Default applies.`,
    );
  }
  if (!isEmpty(metaData["Checksum"]) && ctx.source !== "import") {
    emit(
      "W_CHECKSUM_PRESENT",
      { path: "MetaData.Checksum" },
      "MetaData.Checksum is set on a sequence this tool authored. A checksum can only be computed in the game client, and a wrong one shows a tamper warning on import.",
      "Remove Checksum; the encoder never writes one.",
    );
  }
  checkDependencies(sequence, metaData["Dependencies"], { path: "MetaData.Dependencies" }, walk);

  const result: SequenceResult = { stepCount: {}, blockLengths: {} };
  for (const key of integerKeys(versions)) {
    const version = versions[String(key)];
    if (!isRecord(version)) continue;
    const compiled = walkVersion(version, key, walk, compile);
    result.stepCount[String(key)] = compiled.stepCount;
    result.blockLengths[String(key)] = compiled.blockLengths;
  }
  return result;
}

/** The line rules over a Macro object's `text`. The sink's scope names the member. */
export function walkMacro(macro: Rec, ctx: ValidationContext, sink: Emitter, scan: WalkScan): void {
  const walk = walkOf(ctx, sink, scan);
  const text = macro["text"];
  if (typeof text !== "string") return;
  checkMacroLines(text, { path: "text" }, walk, { body: false });
}

/** `W_NO_DEPENDENCIES` over a Variable object. The sink's scope names the member. */
export function walkVariable(
  variable: Rec,
  ctx: ValidationContext,
  sink: Emitter,
  scan: WalkScan,
): void {
  const walk = walkOf(ctx, sink, scan);
  checkDependencies(
    variable as unknown as GseObject,
    variable["Dependencies"],
    { path: "Dependencies" },
    walk,
  );
}

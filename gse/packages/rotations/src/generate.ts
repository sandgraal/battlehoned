/**
 * The deterministic generator (M4-02): a rotation template, a character level
 * and the player's habits become a validated GSE bundle. This is the headless
 * core the AIO wizard (M4-01, the modal) drives; nothing here touches the DOM,
 * the network or the clock, so the same inputs produce a byte-identical bundle.
 *
 * The whole levelling strategy is that a spell-type step firing an unlearned
 * spell is *skipped* by the secure button, exactly as a plain `/cast` of an
 * unlearned spell is (`docs/MACRO_CONVENTIONS.md` §5; AGENTS.md, "degrade
 * gracefully while levelling"). So the body is spell-type steps and never a
 * `/castsequence`, which would stall forever on an unlearned spell. Level lines
 * above the chosen level are dropped and recorded so the UI can say "unlocks at
 * 34"; talent lines are kept and labelled, because a `/cast` of a talent the
 * character has not taken is skipped, not stalled.
 *
 * GSE cannot read combat state — buffs, cooldowns, resources, health or enemy
 * count — so nothing generated here reacts to any of it. A template is an order
 * and an intent; the guide says so in words.
 *
 * The gate (AGENTS.md hard invariant): every emitted sequence is encoded with
 * `@gse/core` and passes its validator, with the compiled step count and the
 * per-block lengths in the report. Integer keys stay integers; no `!GSE3!+`, no
 * `Checksum`, no legacy string is ever produced.
 */
import {
  type ActionBlock,
  EMITTED_GSE_VERSION,
  encode,
  type GseBlock,
  type LoopBlock,
  type MetaData,
  type RepeatBlock,
  type Sequence,
  type SpellResolver,
  validate,
  type ValidationReport,
  type Version,
} from "@gse/core";

import {
  type AoeLine,
  type CooldownLine,
  type EveryClickLine,
  MIN_TEMPLATE_LEVEL,
  type RotationTemplate,
  type StubLine,
  stubLineText,
  type Unlock,
} from "./schema";
import { unlockLabel } from "./spell-data";

/**
 * The play habits the generator applies (`docs/IMPLEMENTATION_PLAN.md`
 * §"Data flow, wizard"). Every field is a plain switch: none of it is combat
 * state the sequence reads.
 */
export interface GenerationHabits {
  /**
   * The cooldown setting. When on, each `behindCooldownSetting` cooldown line
   * is appended to every route's Priority loop behind its gate, and each
   * `behindCooldownSetting` stub line is emitted. When off, they are left out.
   */
  cooldowns: boolean;
  /**
   * AoE strategy. When the template has an AoE variant, `true` makes it the
   * sequence's default version; the single-target version is always present
   * too, so the player can switch. No effect when the template has no AoE
   * variant (its AoE, if any, is a held stub modifier).
   */
  aoe: boolean;
  /** Include `pet`-role lines. When false, they are left out of body and stub. */
  pet: boolean;
  /**
   * Auto-target. Recorded in the guide; these three templates carry their own
   * auto-attack line (`/startattack`) and express no separate auto-target line,
   * so it changes no block today (M4-01 layers a target line when a template
   * asks for one).
   */
  autoTarget: boolean;
}

/** Everything the generator needs. `resolver` is `@gse/wow-data` at `template.gameVersion`. */
export interface GenerationInput {
  template: RotationTemplate;
  level: number;
  habits: GenerationHabits;
  resolver: SpellResolver;
}

/** A line the generator dropped because its level unlock is above the chosen level. */
export interface DroppedLine {
  /** Which template group the line came from. */
  group: "priority" | "aoe" | "cooldowns" | "stub";
  /** The line's index in that group, as authored. */
  index: number;
  spellId: number;
  /** The DB2 learn level the line unlocks at. */
  unlockLevel: number;
  /** The player-facing label, e.g. "unlocks at level 34". */
  label: string;
}

/**
 * The bundle's report: the `@gse/core` `ValidationReport` (errors, warnings,
 * per-version compiled `stepCount` and `blockLengths`, `exportLength`) plus the
 * level lines the generator dropped. The step count and block lengths are the
 * compiled totals `compileVersion` returns — the M3-03F item-2 decision — never
 * the Priority-loop count alone.
 */
export interface GenerationReport extends ValidationReport {
  drops: DroppedLine[];
}

/** The wizard output (`docs/IMPLEMENTATION_PLAN.md` §5, "Bundle"). Not stored as such. */
export interface Bundle {
  /** The decoded GSE sequence model — the `body` of a would-be Revision. */
  sequence: Sequence;
  /** The `!GSE3!` export string, encoded through `@gse/core`. */
  encoded: string;
  /** The optional stub `/macro`, present only when the template has stub lines. */
  stubMacro?: string;
  /** The activation guide: import, keybind, click rate, cooldown reasons, drops, step counts. */
  guide: string[];
  report: GenerationReport;
}

/** The integer `Versions` key of the single-target route. */
const ST_VERSION = 1;
/** The integer `Versions` key of the AoE route, when present. */
const AOE_VERSION = 2;

/** GSE's default Repeat interval for a sequence's Repeat block (`Storage.lua` `buildAction`). */
const REPEAT_INTERVAL = 2;

/** WoW's limit on one macro's text, re-checked against the real sequence name. */
const MACRO_TEXT_LIMIT = 255;

const isLevelUnlock = (unlock: Unlock | undefined): unlock is { kind: "level"; level: number } =>
  unlock?.kind === "level";

/** Whether a line survives the level filter: a talent line always, a level line at or below `level`. */
function keptAtLevel(unlock: Unlock | undefined, level: number): boolean {
  return !isLevelUnlock(unlock) || unlock.level <= level;
}

interface KeptLine<T> {
  line: T;
  index: number;
}

/**
 * Split a group into the lines the character can reach at `level` and the level
 * lines above it, recording each drop (with its authored index and its "unlocks
 * at level N" label). A line `skip` leaves out — a `pet` line when the player has
 * no pet — is neither kept nor recorded as a level drop.
 */
function filterByLevel<T extends { spellId: number; unlock?: Unlock | undefined }>(
  lines: readonly T[],
  level: number,
  group: DroppedLine["group"],
  drops: DroppedLine[],
  skip: (line: T) => boolean = () => false,
): KeptLine<T>[] {
  const kept: KeptLine<T>[] = [];
  lines.forEach((line, index) => {
    if (skip(line)) return;
    if (keptAtLevel(line.unlock, level)) {
      kept.push({ line, index });
    } else if (isLevelUnlock(line.unlock)) {
      drops.push({
        group,
        index,
        spellId: line.spellId,
        unlockLevel: line.unlock.level,
        label: unlockLabel(line.unlock),
      });
    }
  });
  return kept;
}

/** A spell-type body step: the secure button casts the id, and skips it when unlearned. */
function spellBlock(spellId: number): ActionBlock {
  return { Type: "Action", type: "spell", spell: spellId };
}

/** A gated cooldown step, appended after the body: `/cast [<gate>] <id>`, a macro-type block. */
function cooldownBlock(line: CooldownLine): ActionBlock {
  const gate = line.gate === undefined ? "" : `[${line.gate}] `;
  return { Type: "Action", type: "macro", macro: `/cast ${gate}${line.spellId}` };
}

/** An `everyClick` line as the sequence's Repeat block, injected every `Interval + 1` steps. */
function repeatBlock(line: EveryClickLine): RepeatBlock {
  return { Type: "Repeat", type: "macro", macro: line.line, Interval: REPEAT_INTERVAL };
}

/**
 * A Priority loop over the ordered body steps, with the gated cooldowns appended
 * after it. The children are integer-keyed map entries (`[1]`, `[2]`, …) beside
 * the string config keys, exactly as GSE stores a Loop; built functionally so
 * no key is ever assigned by dynamic bracket into a model object (ADR-0011).
 */
function priorityLoop(bodyIds: readonly number[], cooldowns: readonly CooldownLine[]): LoopBlock {
  const children: GseBlock[] = [...bodyIds.map(spellBlock), ...cooldowns.map(cooldownBlock)];
  const numbered = Object.fromEntries(children.map((child, i) => [String(i + 1), child]));
  return { Type: "Loop", StepFunction: "Priority", ...numbered } as LoopBlock;
}

/** The Actions of one route: the Repeat blocks, then the Priority loop. */
function routeActions(
  everyClick: readonly EveryClickLine[],
  bodyIds: readonly number[],
  cooldowns: readonly CooldownLine[],
): GseBlock[] {
  return [...everyClick.map(repeatBlock), priorityLoop(bodyIds, cooldowns)];
}

/**
 * The AoE body order from the single-target order: a `swapFor` line replaces its
 * spell in place; a line without one moves to the top and leaves its
 * single-target position (`templates/README.md`, "Variants").
 */
function aoeBodyIds(stIds: readonly number[], aoe: readonly KeptLine<AoeLine>[]): number[] {
  let ids = [...stIds];
  const toTop: number[] = [];
  for (const { line } of aoe) {
    if (line.swapFor !== undefined) {
      ids = ids.includes(line.swapFor)
        ? ids.map((id) => (id === line.swapFor ? line.spellId : id))
        : [...ids, line.spellId];
    } else {
      ids = ids.filter((id) => id !== line.spellId);
      toTop.push(line.spellId);
    }
  }
  return [...toTop, ...ids];
}

/** The stub `/macro`: `#showtooltip`, each emitted stub line, then `/click <name>`. */
function buildStubMacro(stub: readonly StubLine[], sequenceName: string): string {
  return ["#showtooltip", ...stub.map(stubLineText), `/click ${sequenceName}`].join("\n");
}

/** The display for a spell id: its name from the resolver, or the bare id. */
function display(resolver: SpellResolver, spellId: number): string {
  return resolver.nameOf(spellId) ?? String(spellId);
}

/**
 * Generate a validated bundle, or `null` when the character is below the
 * template's floor (an Initial spec gets no bundle).
 *
 * @throws TypeError when the template carries no `minTemplateLevel` (it is not a
 *   shippable template); the generator needs the floor and a per-line `unlock`.
 */
export function generateBundle(input: GenerationInput): Bundle | null {
  const { template, level, habits, resolver } = input;
  const floor = template.minTemplateLevel;
  if (floor === undefined) {
    throw new TypeError(
      `generateBundle needs a shippable template with minTemplateLevel (${MIN_TEMPLATE_LEVEL} or more)`,
    );
  }
  // Floor: a character below minTemplateLevel is on an Initial spec — no bundle.
  if (level < floor) return null;

  const drops: DroppedLine[] = [];

  const skipPet = (line: { role: string }): boolean => !habits.pet && line.role === "pet";
  const priorityKept = filterByLevel(template.priority, level, "priority", drops, skipPet);
  const aoeKept = filterByLevel(template.aoe, level, "aoe", drops, skipPet);
  const cooldownsKept = filterByLevel(template.cooldowns, level, "cooldowns", drops);
  const stubKept = filterByLevel(template.stub, level, "stub", drops, skipPet);

  // Cooldowns and stub cooldown lines follow the cooldown setting.
  const emittedCooldowns = cooldownsKept
    .map(({ line }) => line)
    .filter((line) => habits.cooldowns || !line.behindCooldownSetting);
  const emittedStub = stubKept
    .map(({ line }) => line)
    .filter((line) => habits.cooldowns || !line.behindCooldownSetting);

  const stIds = priorityKept.map(({ line }) => line.spellId);
  const hasAoeVariant = aoeKept.length > 0;

  const stVersion: Version = {
    Actions: routeActions(template.everyClick, stIds, emittedCooldowns),
    Label: "Single Target",
  };
  const aoeVersion: Version | undefined = hasAoeVariant
    ? {
        Actions: routeActions(template.everyClick, aoeBodyIds(stIds, aoeKept), emittedCooldowns),
        Label: "AoE",
      }
    : undefined;
  const versions: Record<string, Version> = {
    [String(ST_VERSION)]: stVersion,
    ...(aoeVersion !== undefined ? { [String(AOE_VERSION)]: aoeVersion } : {}),
  };

  const defaultVersion = hasAoeVariant && habits.aoe ? AOE_VERSION : ST_VERSION;
  const name = `AIO-${template.specId}`;
  const metaData: MetaData = {
    Name: name,
    Author: "GSE-Architect wizard",
    SpecID: template.specId,
    Default: defaultVersion,
    // The encoder writes these export-managed fields into the emitted bytes; the
    // model carries them too so the validator grades exactly what ships.
    GSEVersion: EMITTED_GSE_VERSION,
  };
  const sequence: Sequence = { MetaData: metaData, Versions: versions };

  const knownSpells = resolver.knownAt(template.specId, level);
  const report = validate(sequence, {
    gameVersion: template.gameVersion,
    level,
    knownSpells,
    clickRateMs: template.clickRate,
    source: "wizard",
  });
  const encoded = encode("sequence", sequence);

  const stubMacro = emittedStub.length > 0 ? buildStubMacro(emittedStub, name) : undefined;

  const guide = buildGuide({
    template,
    habits,
    resolver,
    report,
    drops,
    emittedCooldowns,
    emittedStub,
    hasAoeVariant,
    defaultVersion,
    stubMacro,
  });

  return {
    sequence,
    encoded,
    ...(stubMacro !== undefined ? { stubMacro } : {}),
    guide,
    report: { ...report, drops },
  };
}

interface GuideInput {
  template: RotationTemplate;
  habits: GenerationHabits;
  resolver: SpellResolver;
  report: ValidationReport;
  drops: readonly DroppedLine[];
  emittedCooldowns: readonly CooldownLine[];
  emittedStub: readonly StubLine[];
  hasAoeVariant: boolean;
  defaultVersion: number;
  stubMacro: string | undefined;
}

/**
 * The activation guide: how to import and bind, the compiled step counts and
 * block lengths, the dropped lines, the excluded spells, the cooldown reasons,
 * and — for an Alt-gated route — how long Alt may be held before a gated
 * cooldown fires, computed from the compiled step count (M3-03F items 1 and 2).
 * No line here claims the sequence reacts to combat state.
 */
function buildGuide(input: GuideInput): string[] {
  const { template, habits, resolver, report, drops, emittedCooldowns, emittedStub } = input;
  const clickRate = template.clickRate;
  const guide: string[] = [];

  guide.push(
    `Import this string into GSE (Sequences → Import), then bind the sequence "AIO-${template.specId}" to one key.`,
  );
  // docs/MACRO_CONVENTIONS.md §5.8 items 3–4: set the click rate to match the
  // key repeater; leave ActionButtonUseKeyDown at its default (it selects
  // cast-on-key-down vs on-release — it does not create auto-repeat), setting it
  // to false only for an Actionbar Override bind.
  guide.push(
    `Set GSE's MS Click Rate to ${clickRate} ms to match your key repeater. Leave ActionButtonUseKeyDown at its default; set it to false only if you bind the macro through an Actionbar Override.`,
  );
  if (habits.autoTarget) {
    guide.push("Auto-target is on: target an enemy before you start holding the key.");
  }

  // Compiled step count and block lengths, per route.
  for (const [key, steps] of Object.entries(report.stepCount)) {
    const label = key === String(AOE_VERSION) ? "AoE" : "Single Target";
    const lengths = report.blockLengths[key] ?? {};
    const longest = Object.values(lengths).reduce((max, len) => Math.max(max, len), 0);
    guide.push(
      `${label} route: ${steps} compiled steps, longest block ${longest} of ${MACRO_TEXT_LIMIT} characters.`,
    );
  }

  // Alt-hold latency (M3-03F item 1), from the compiled step count (item 2).
  if (habits.cooldowns && emittedCooldowns.length > 0) {
    const stSteps = report.stepCount[String(ST_VERSION)] ?? 0;
    const seconds = ((stSteps * clickRate) / 1000).toFixed(1);
    guide.push(
      `Gated cooldowns sit at the lowest priority: hold Alt for up to ${stSteps} clicks (about ${seconds} seconds at ${clickRate} ms per click) before the loop reaches them. Hold Alt across the pull rather than tapping it.`,
    );
    for (const line of emittedCooldowns) {
      guide.push(`${display(resolver, line.spellId)} (hold Alt): ${line.reason}`);
    }
  }

  // Held stub modifiers.
  for (const line of emittedStub) {
    guide.push(`${display(resolver, line.spellId)} (${line.gate}): ${line.reason}`);
  }

  // Dropped level lines, so the UI can show "unlocks at N".
  for (const drop of drops) {
    guide.push(
      `${display(resolver, drop.spellId)} ${drop.label}; it returns to the rotation then.`,
    );
  }

  // Excluded spells the sequence must never press.
  for (const line of template.excluded) {
    guide.push(`${display(resolver, line.spellId)} is left out: ${line.why}`);
  }

  // The template's own activation notes, verbatim — except the pre-M1-05
  // Alt-hold latency note, whose click figure M4-02 recomputes from the compiled
  // total above and prints itself (M3-03F items 1 and 2, templates/README.md
  // "Alt-hold latency"). Suppressing it keeps one authoritative figure in the
  // guide instead of two that disagree.
  for (const note of template.activationNotes) {
    if (ALT_HOLD_LATENCY.test(note.text)) continue;
    guide.push(note.text);
  }

  return guide;
}

/** The template's pre-M1-05 Alt-hold latency sentence, which M4-02 recomputes and replaces. */
const ALT_HOLD_LATENCY = /hold Alt for up to \d+ clicks/i;

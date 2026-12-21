import type { Finding, SpellResolver } from "@gse/core";
import {
  type DroppedLine,
  generateBundle,
  type GenerationHabits,
  LEVEL_CAP,
  macroPressedIds,
  MIN_TEMPLATE_LEVEL,
  ROLES,
  type RotationTemplate,
  type RotationTemplateInput,
  ShippableTemplateSchema,
  TAGS,
  type Unlock,
} from "@gse/rotations";
import type { SpecSpell } from "@gse/wow-data";
import { z } from "zod";

import type { ToolDefinition } from "./anthropic";
import { findCombatStateClaims } from "./honesty";

/**
 * The drafting gate (M5-05): the model proposes a rotation template for a
 * spec, and this module decides what of it is grounded, what ships as a
 * verify draft, and what is refused.
 *
 * The model's contribution is the *order* — which spells, in what priority,
 * with what role, and a citation per line saying where that position comes
 * from. Everything factual is taken from `@gse/wow-data` at the request's
 * game version, never from the model's memory:
 *
 * - a `spellId` must be one the game data lists for the spec (its class's
 *   baseline rows plus its own spec rows, `spellsForSpec`); any other id —
 *   another class's spell, a fabricated id, or a talent-tree spell the data
 *   does not carry at this version — is refused as `not_in_game_data`;
 * - a spell the data learns at a level gets that level as its unlock. The
 *   model may state the level it believes; a statement the data contradicts
 *   refuses the line (`unlock_contradicted`), it never overrides the data;
 * - a spell the data lists with no fixed learn level (talent- or
 *   passive-gated) has no unlock evidence in `@gse/wow-data`. The model may
 *   assert the talent node it sits on; the line is kept as a talent unlock
 *   marked `talent_node_unconfirmed` and `verify: true` with the node named in
 *   its reason, because the data cannot confirm it. Without a node claim the
 *   line is refused (`no_unlock_evidence`). A node claim on a spell the data
 *   does learn at a level is a contradiction and refused.
 *
 * A draft with any refused line is `rejected` as a whole: the model is told
 * every reason and resubmits. A grounded draft is built into a template with
 * `provenance: "verify"` and `verify: true` on every line, the citation as the
 * line's `note`, and app-authored `author`, `sources` and `notes` that say what
 * it is — then it must pass `ShippableTemplateSchema` and `generateBundle`
 * with no validator errors at the floor, the level cap and the requested
 * level, or it is `invalid` with the reasons. Nothing here writes a template
 * file, applies anything, or produces an export string: a draft is data the
 * response carries for review (owner ticket M0-04). `applied` is a literal
 * `false` on every draft so the contract is visible in the JSON.
 */

export const MAX_DRAFT_PRIORITY_LINES = 30;
export const MAX_DRAFT_AOE_LINES = 15;
export const MAX_DRAFT_COOLDOWN_LINES = 8;
export const MAX_DRAFT_EXCLUDED_LINES = 20;
export const MAX_DRAFT_EVERY_CLICK_LINES = 4;
export const MAX_DRAFT_CITATION_CHARS = 500;
export const MAX_DRAFT_REASON_CHARS = 500;
export const MAX_DRAFT_RATIONALE_CHARS = 4000;
/** WoW's limit on one macro's text; the template schema re-checks it. */
const MAX_EVERY_CLICK_CHARS = 255;

/** The gates a drafted cooldown line may carry: a key the player holds, in combat. */
export const DRAFT_COOLDOWN_GATES = [
  "mod:alt,combat",
  "mod:ctrl,combat",
  "mod:shift,combat",
] as const;

const SPELL_ID = z.number().int().positive().max(2_147_483_647);
const NODE_ID = z.number().int().positive().max(2_147_483_647);
const LEVEL = z.number().int().min(1).max(200);
const CITATION = z.string().min(1).max(MAX_DRAFT_CITATION_CHARS);
const REASON = z.string().min(1).max(MAX_DRAFT_REASON_CHARS);

/** What the model may say about how a spell unlocks. At most one; the data decides. */
const unlockClaimShape = {
  unlockLevel: LEVEL.optional(),
  traitNodeId: NODE_ID.optional(),
};
const ONE_UNLOCK_CLAIM = {
  message: "state unlockLevel or traitNodeId, not both",
  path: ["traitNodeId"],
};
const oneClaim = (line: { unlockLevel?: number; traitNodeId?: number }): boolean =>
  line.unlockLevel === undefined || line.traitNodeId === undefined;

const DraftPriorityLineSchema = z
  .object({
    spellId: SPELL_ID,
    role: z.enum(ROLES),
    tags: z.array(z.enum(TAGS)).max(TAGS.length).default([]),
    citation: CITATION,
    ...unlockClaimShape,
  })
  .refine(oneClaim, ONE_UNLOCK_CLAIM);

const DraftAoeLineSchema = z
  .object({
    spellId: SPELL_ID,
    role: z.enum(ROLES),
    swapFor: SPELL_ID.optional(),
    citation: CITATION,
    ...unlockClaimShape,
  })
  .refine(oneClaim, ONE_UNLOCK_CLAIM);

const DraftCooldownLineSchema = z
  .object({
    spellId: SPELL_ID,
    gate: z.enum(DRAFT_COOLDOWN_GATES).default("mod:alt,combat"),
    reason: REASON,
    citation: CITATION,
    ...unlockClaimShape,
  })
  .refine(oneClaim, ONE_UNLOCK_CLAIM);

const DraftExcludedLineSchema = z.object({
  spellId: SPELL_ID,
  why: REASON,
  citation: CITATION,
});

/** The `propose_template` tool's arguments, as the model must supply them. */
export const ProposeTemplateArgsSchema = z.object({
  rationale: z.string().max(MAX_DRAFT_RATIONALE_CHARS).default(""),
  everyClick: z
    .array(z.string().min(1).max(MAX_EVERY_CLICK_CHARS))
    .max(MAX_DRAFT_EVERY_CLICK_LINES)
    .default([]),
  priority: z.array(DraftPriorityLineSchema).min(1).max(MAX_DRAFT_PRIORITY_LINES),
  aoe: z.array(DraftAoeLineSchema).max(MAX_DRAFT_AOE_LINES).default([]),
  cooldowns: z.array(DraftCooldownLineSchema).max(MAX_DRAFT_COOLDOWN_LINES).default([]),
  excluded: z.array(DraftExcludedLineSchema).max(MAX_DRAFT_EXCLUDED_LINES).default([]),
});
type ProposeTemplateArgs = z.infer<typeof ProposeTemplateArgsSchema>;

const LINE_SCHEMA_FOR_MODEL = {
  spellId: {
    type: "integer",
    description: "A spell id from the request's spell table. No other id is accepted.",
  },
  citation: {
    type: "string",
    description:
      "Where this position comes from: the guide, APL or reasoning you rely on, in one or two sentences. Shown to the reviewer as the line's note.",
  },
  unlockLevel: {
    type: "integer",
    description:
      "Optional: the level you believe the spell is learned at. The app takes the level from the game data; a value the data contradicts refuses the line.",
  },
  traitNodeId: {
    type: "integer",
    description:
      "Only for a spell the table marks as having no fixed learn level: the talent-tree node it sits on. The app cannot confirm it; the line ships marked verify with the node in its reason.",
  },
};

export const PROPOSE_TEMPLATE_TOOL: ToolDefinition = {
  name: "propose_template",
  description:
    "Submit a rotation template draft for the spec in the request: the single-target priority in order, optional AoE swaps, gated burst cooldowns and excluded spells, each line a spell id from the request's spell table with a citation. The app grounds every id and unlock in its game data, refuses the whole draft if any line is not confirmed, builds the template, and validates it with the template schema and the generator. Nothing is shipped by this call: the result is a verify-flagged draft for human review.",
  input_schema: {
    type: "object",
    properties: {
      rationale: {
        type: "string",
        description:
          "How the order was chosen and what was left out, for the reviewer. One or two paragraphs.",
      },
      everyClick: {
        type: "array",
        items: { type: "string" },
        description:
          "Optional raw macro lines for the sequence's Repeat block, e.g. /startattack. Ids only, never names.",
      },
      priority: {
        type: "array",
        description: "The single-target body, highest value first. At least one line.",
        items: {
          type: "object",
          properties: {
            spellId: LINE_SCHEMA_FOR_MODEL.spellId,
            role: { type: "string", enum: [...ROLES] },
            tags: { type: "array", items: { type: "string", enum: [...TAGS] } },
            citation: LINE_SCHEMA_FOR_MODEL.citation,
            unlockLevel: LINE_SCHEMA_FOR_MODEL.unlockLevel,
            traitNodeId: LINE_SCHEMA_FOR_MODEL.traitNodeId,
          },
          required: ["spellId", "role", "citation"],
        },
      },
      aoe: {
        type: "array",
        description:
          "The AoE variant as changes to priority: a line with swapFor replaces that priority spell in place; a line without swapFor goes to the top.",
        items: {
          type: "object",
          properties: {
            spellId: LINE_SCHEMA_FOR_MODEL.spellId,
            role: { type: "string", enum: [...ROLES] },
            swapFor: { type: "integer", description: "A priority spell id this replaces." },
            citation: LINE_SCHEMA_FOR_MODEL.citation,
            unlockLevel: LINE_SCHEMA_FOR_MODEL.unlockLevel,
            traitNodeId: LINE_SCHEMA_FOR_MODEL.traitNodeId,
          },
          required: ["spellId", "role", "citation"],
        },
      },
      cooldowns: {
        type: "array",
        description:
          "Burst cooldowns kept out of the body behind a modifier the player holds, appended after the body when the cooldown setting is on.",
        items: {
          type: "object",
          properties: {
            spellId: LINE_SCHEMA_FOR_MODEL.spellId,
            gate: { type: "string", enum: [...DRAFT_COOLDOWN_GATES] },
            reason: {
              type: "string",
              description: "Why it is gated, in words the player reads.",
            },
            citation: LINE_SCHEMA_FOR_MODEL.citation,
            unlockLevel: LINE_SCHEMA_FOR_MODEL.unlockLevel,
            traitNodeId: LINE_SCHEMA_FOR_MODEL.traitNodeId,
          },
          required: ["spellId", "reason", "citation"],
        },
      },
      excluded: {
        type: "array",
        description:
          "Spells a one-button sequence must never press (interrupts, hard defensives, externals), each with why.",
        items: {
          type: "object",
          properties: {
            spellId: LINE_SCHEMA_FOR_MODEL.spellId,
            why: { type: "string" },
            citation: LINE_SCHEMA_FOR_MODEL.citation,
          },
          required: ["spellId", "why", "citation"],
        },
      },
    },
    required: ["rationale", "priority"],
  },
};

/** The template groups a drafted spell line lands in. */
export type DraftGroup = "everyClick" | "priority" | "aoe" | "cooldowns" | "excluded";

/** Why a drafted line is not confirmed by the game data. */
export type UngroundedReason = "not_in_game_data" | "unlock_contradicted" | "no_unlock_evidence";

/**
 * A line the game data does not confirm. `spellId` is the integer the model
 * gave (bounded by the argument schema); `groundedLevel` is what the data
 * says when the model's unlock claim contradicts it (`null` when the data
 * fixes no learn level).
 */
export interface UngroundedLine {
  readonly group: DraftGroup;
  readonly index: number;
  readonly spellId: number;
  readonly reason: UngroundedReason;
  readonly groundedLevel?: number | null;
}

/** How a drafted line's facts were grounded. */
export type LineGrounding = "confirmed" | "talent_node_unconfirmed";

/** One drafted line as the response shows it: the model's order and citation, the data's facts. */
export interface DraftLine {
  readonly group: Exclude<DraftGroup, "everyClick">;
  readonly index: number;
  readonly spellId: number;
  /** The spell's name from `@gse/wow-data` at the game version. */
  readonly name: string;
  /** The unlock the template carries; `null` on an excluded line. */
  readonly unlock: Unlock | null;
  readonly grounding: LineGrounding;
  /** The model's citation. Untrusted text, shown as text. */
  readonly citation: string;
  readonly verify: true;
  readonly verifyReason: string;
}

/** The generator's report for the drafted template at one level. No export string. */
export interface DraftBundleReport {
  readonly level: number;
  readonly errors: Finding[];
  readonly warnings: Finding[];
  readonly stepCount: Record<string, number>;
  readonly blockLengths: Record<string, Record<string, number>>;
  readonly exportLength: number;
  readonly drops: DroppedLine[];
}

/**
 * A draft, in one of three states:
 *
 * - `valid`: every line grounded, the template passes `ShippableTemplateSchema`
 *   and `generateBundle` reports no errors at every checked level. Carries the
 *   template (every line `verify: true`), the line report and the bundle
 *   reports.
 * - `invalid`: every line grounded, but the template schema (`stage:
 *   "schema"`) or the generator's validator (`stage: "bundle"`) refused it.
 *   Carries the reasons; the template only when the schema accepted it.
 * - `rejected`: the argument was not a draft, or a line was not confirmed by
 *   the game data. Carries the reasons and the ungrounded lines; no template.
 *
 * `applied` is always `false`. A draft is reviewed by a human before it ships.
 */
export type Draft =
  | {
      readonly status: "valid";
      readonly applied: false;
      readonly template: RotationTemplate;
      readonly lines: DraftLine[];
      readonly bundles: DraftBundleReport[];
      readonly rationale: string;
    }
  | {
      readonly status: "invalid";
      readonly applied: false;
      readonly stage: "schema" | "bundle";
      readonly template: RotationTemplate | null;
      readonly lines: DraftLine[];
      readonly bundles: DraftBundleReport[];
      readonly reasons: string[];
      readonly rationale: string;
    }
  | {
      readonly status: "rejected";
      readonly applied: false;
      readonly reasons: string[];
      readonly ungrounded: UngroundedLine[];
      readonly rationale: string;
    };

export interface DraftContext {
  readonly specId: number;
  /** A display name from `@gse/wow-data`, e.g. "Retribution Paladin". */
  readonly specName: string;
  readonly gameVersion: string;
  /** Every spell the game data lists for the spec at the version, by id: the only ids a draft may use. */
  readonly spells: ReadonlyMap<number, SpecSpell>;
  readonly resolver: SpellResolver;
  /** The player's level, when given: the bundle is checked there too. */
  readonly level?: number;
  readonly clickRateMs?: number;
}

/** The habits the draft is generated with: everything on, so every line is exercised. */
const CHECK_HABITS: GenerationHabits = { cooldowns: true, aoe: true, pet: true, autoTarget: false };

export const DRAFT_AUTHOR = "GSE-Architect AI draft (M5-05)";

/** Zod issues as `path: message`; the offending values are never echoed. */
function issueReasons(error: z.ZodError): string[] {
  return error.issues
    .slice(0, 20)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** A refusal in words the model can act on. */
function ungroundedReason(line: UngroundedLine): string {
  const where = `${line.group}[${line.index}] spell ${line.spellId}`;
  switch (line.reason) {
    case "not_in_game_data":
      return `${where}: not in the game data for this spec at this version; use only ids from the request's spell table`;
    case "unlock_contradicted":
      return line.groundedLevel === null
        ? `${where}: the game data fixes no learn level for it, so unlockLevel cannot be confirmed; give its traitNodeId or leave it out`
        : `${where}: the game data learns it at level ${line.groundedLevel}, which contradicts the claim; state that level, or no level, and no traitNodeId`;
    case "no_unlock_evidence":
      return `${where}: the game data fixes no learn level for it; give the traitNodeId it sits on (it ships marked verify) or leave it out`;
  }
}

interface Grounded {
  readonly unlock: Unlock;
  readonly grounding: LineGrounding;
}

/**
 * Ground one spell line's unlock in the data: the learn level when the data
 * fixes one, else the model's talent node marked unconfirmed. `undefined`
 * with a reason when the line is refused.
 */
function groundUnlock(
  row: SpecSpell,
  claim: { unlockLevel?: number | undefined; traitNodeId?: number | undefined },
): { grounded: Grounded } | { reason: UngroundedReason } {
  if (row.level !== null) {
    if (claim.traitNodeId !== undefined) return { reason: "unlock_contradicted" };
    if (claim.unlockLevel !== undefined && claim.unlockLevel !== row.level) {
      return { reason: "unlock_contradicted" };
    }
    return { grounded: { unlock: { kind: "level", level: row.level }, grounding: "confirmed" } };
  }
  if (claim.unlockLevel !== undefined) return { reason: "unlock_contradicted" };
  if (claim.traitNodeId === undefined) return { reason: "no_unlock_evidence" };
  return {
    grounded: {
      unlock: { kind: "talent", traitNodeId: claim.traitNodeId },
      grounding: "talent_node_unconfirmed",
    },
  };
}

function verifyReasonFor(row: SpecSpell, grounded: Grounded, gameVersion: string): string {
  if (grounded.grounding === "confirmed") {
    return `model-drafted (M5-05): the position and the citation are the model's; the id and learn level ${row.level} are from @gse/wow-data ${gameVersion}; confirm the order in game`;
  }
  const node = grounded.unlock.kind === "talent" ? grounded.unlock.traitNodeId : 0;
  return `model-drafted (M5-05): talent node ${node} is the model's claim, unconfirmed; @gse/wow-data ${gameVersion} fixes no learn level for spell ${row.spellId} and holds no trait-node data; confirm against DB2 before shipping`;
}

const EXCLUDED_VERIFY_REASON = (gameVersion: string): string =>
  `model-drafted (M5-05): the exclusion and its reason are the model's; the id is from @gse/wow-data ${gameVersion}`;

/**
 * The `activationNotes` entry every template with an Alt-gated sequence line
 * carries (`packages/rotations/templates/README.md`, "Alt pause"): GSE's own
 * click handling, cited to its source.
 */
const ALT_PAUSE_NOTE = {
  text: "The cooldowns in this sequence are gated on Alt. With GSE's option to pause the sequence while Alt is held switched on, a click presses nothing while Alt is held, so those lines never press: turn that option off for Alt. A change to that option needs a reload.",
  provenance: "author" as const,
  source: "Storage.lua@942d137#L2873-L2880",
  note: "The click handling that presses nothing while a pause modifier is held is Storage.lua@942d137 L2873-L2880; the reload caveat is L2756-L2763.",
};

/** The levels a draft is generated at: the floor, the requested level (when at or above it) and the cap. */
function checkLevels(floor: number, context: DraftContext): number[] {
  const cap = LEVEL_CAP[context.gameVersion];
  const levels = new Set<number>([floor]);
  if (context.level !== undefined && context.level >= floor) levels.add(context.level);
  if (cap !== undefined && cap >= floor) levels.add(cap);
  return [...levels].sort((a, b) => a - b);
}

function trimBundleReport(
  level: number,
  bundle: NonNullable<ReturnType<typeof generateBundle>>,
): DraftBundleReport {
  return {
    level,
    errors: bundle.report.errors,
    warnings: bundle.report.warnings,
    stepCount: bundle.report.stepCount,
    blockLengths: bundle.report.blockLengths,
    exportLength: bundle.report.exportLength,
    drops: bundle.report.drops,
  };
}

/**
 * Turn a raw `propose_template` argument into a {@link Draft}. Never throws
 * on model-shaped input; every failure is data with reasons the model can act
 * on and the reviewer can read.
 */
export function buildDraft(rawArgs: unknown, context: DraftContext): Draft {
  const args = ProposeTemplateArgsSchema.safeParse(rawArgs);
  if (!args.success) {
    return {
      status: "rejected",
      applied: false,
      reasons: issueReasons(args.error).map((reason) => `propose_template argument ${reason}`),
      ungrounded: [],
      rationale: "",
    };
  }
  const draft: ProposeTemplateArgs = args.data;
  const { rationale } = draft;
  const { gameVersion } = context;

  // Ground every id and unlock. The row is the data's; the model only chose it.
  const ungrounded: UngroundedLine[] = [];
  const lines: DraftLine[] = [];
  const rowOf = (spellId: number): SpecSpell | undefined => context.spells.get(spellId);

  draft.everyClick.forEach((text, index) => {
    for (const spellId of macroPressedIds(text)) {
      if (rowOf(spellId) === undefined) {
        ungrounded.push({ group: "everyClick", index, spellId, reason: "not_in_game_data" });
      }
    }
  });

  type SpellGroup = Exclude<DraftGroup, "everyClick" | "excluded">;
  type SpellEntry = {
    spellId: number;
    citation: string;
    unlockLevel?: number | undefined;
    traitNodeId?: number | undefined;
  };
  const groundGroup = <T extends SpellEntry>(
    group: SpellGroup,
    entries: readonly T[],
  ): (Grounded & { row: SpecSpell; entry: T })[] => {
    const out: (Grounded & { row: SpecSpell; entry: T })[] = [];
    entries.forEach((entry, index) => {
      const row = rowOf(entry.spellId);
      if (row === undefined) {
        ungrounded.push({ group, index, spellId: entry.spellId, reason: "not_in_game_data" });
        return;
      }
      const result = groundUnlock(row, entry);
      if ("reason" in result) {
        ungrounded.push({
          group,
          index,
          spellId: entry.spellId,
          reason: result.reason,
          groundedLevel: row.level,
        });
        return;
      }
      const { grounded } = result;
      lines.push({
        group,
        index,
        spellId: row.spellId,
        name: row.name,
        unlock: grounded.unlock,
        grounding: grounded.grounding,
        citation: entry.citation,
        verify: true,
        verifyReason: verifyReasonFor(row, grounded, gameVersion),
      });
      out.push({ ...grounded, row, entry });
    });
    return out;
  };

  const priority = groundGroup("priority", draft.priority);
  const aoe = groundGroup("aoe", draft.aoe);
  const cooldowns = groundGroup("cooldowns", draft.cooldowns);
  draft.excluded.forEach((entry, index) => {
    const row = rowOf(entry.spellId);
    if (row === undefined) {
      ungrounded.push({
        group: "excluded",
        index,
        spellId: entry.spellId,
        reason: "not_in_game_data",
      });
      return;
    }
    lines.push({
      group: "excluded",
      index,
      spellId: row.spellId,
      name: row.name,
      unlock: null,
      grounding: "confirmed",
      citation: entry.citation,
      verify: true,
      verifyReason: EXCLUDED_VERIFY_REASON(gameVersion),
    });
  });

  if (ungrounded.length > 0) {
    return {
      status: "rejected",
      applied: false,
      reasons: ungrounded.map(ungroundedReason),
      ungrounded,
      rationale,
    };
  }

  // The floor: the lowest level a priority line unlocks at, never below the
  // minimum. A draft with no level line at all is refused by the schema.
  const levelUnlocks = priority
    .map(({ unlock }) => (unlock.kind === "level" ? unlock.level : undefined))
    .filter((level): level is number => level !== undefined);
  const minTemplateLevel =
    levelUnlocks.length === 0
      ? MIN_TEMPLATE_LEVEL
      : Math.max(MIN_TEMPLATE_LEVEL, Math.min(...levelUnlocks));

  const verifyLine = (grounded: Grounded & { row: SpecSpell }) => ({
    provenance: "verify" as const,
    verify: true,
    verifyReason: verifyReasonFor(grounded.row, grounded, gameVersion),
  });
  const altGated = cooldowns.some(({ entry }) => entry.gate.startsWith("mod:alt"));

  const input: RotationTemplateInput = {
    specId: context.specId,
    gameVersion,
    author: DRAFT_AUTHOR,
    sources: [
      "model: propose_template draft (M5-05) — the order, roles and per-line citations are the model's and are not checked against any source",
      `db2: @gse/wow-data ${gameVersion} (spell ids, names and learn levels; the grounding gate refuses any id or level it does not confirm)`,
    ],
    status: "draft",
    clickRate: context.clickRateMs ?? 250,
    minTemplateLevel,
    everyClick: draft.everyClick.map((line) => ({
      line,
      provenance: "verify" as const,
      verify: true,
      verifyReason: `model-drafted (M5-05): a raw Repeat line the model proposed; confirm it belongs in every click`,
    })),
    priority: priority.map((grounded) => ({
      spellId: grounded.row.spellId,
      role: grounded.entry.role,
      tags: grounded.entry.tags,
      unlock: grounded.unlock,
      note: grounded.entry.citation,
      ...verifyLine(grounded),
    })),
    aoe: aoe.map((grounded) => ({
      spellId: grounded.row.spellId,
      role: grounded.entry.role,
      ...(grounded.entry.swapFor === undefined ? {} : { swapFor: grounded.entry.swapFor }),
      unlock: grounded.unlock,
      note: grounded.entry.citation,
      ...verifyLine(grounded),
    })),
    cooldowns: cooldowns.map((grounded) => ({
      spellId: grounded.row.spellId,
      gate: grounded.entry.gate,
      behindCooldownSetting: true,
      reason: grounded.entry.reason,
      unlock: grounded.unlock,
      note: grounded.entry.citation,
      ...verifyLine(grounded),
    })),
    stub: [],
    excluded: draft.excluded.map((entry) => ({
      spellId: entry.spellId,
      why: entry.why,
      note: entry.citation,
      provenance: "verify" as const,
      verify: true,
      verifyReason: EXCLUDED_VERIFY_REASON(gameVersion),
    })),
    opener: null,
    activationNotes: altGated ? [ALT_PAUSE_NOTE] : [],
    notes: [
      `Model-drafted (M5-05) for ${context.specName} (spec ${context.specId}) at ${gameVersion}: a verify draft for review, not a shipped template. Every line is provenance "verify" with verify: true; nothing here has been checked in game (owner ticket M0-04). Spell ids and learn levels are from @gse/wow-data; talent-node claims are the model's and unconfirmed. GSE cannot read cooldowns, resources, buffs, health or enemy count: this is an order, not a decision.`,
      ...(rationale === "" ? [] : [`Model rationale: ${rationale}`]),
    ].join("\n\n"),
  };

  const parsed = ShippableTemplateSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "invalid",
      applied: false,
      stage: "schema",
      template: null,
      lines,
      bundles: [],
      reasons: issueReasons(parsed.error).map((reason) => `template ${reason}`),
      rationale,
    };
  }
  const template = parsed.data;

  const bundles: DraftBundleReport[] = [];
  const bundleErrors: string[] = [];
  for (const level of checkLevels(minTemplateLevel, context)) {
    let bundle: ReturnType<typeof generateBundle>;
    try {
      bundle = generateBundle({
        template,
        level,
        habits: CHECK_HABITS,
        resolver: context.resolver,
      });
    } catch (error) {
      bundleErrors.push(
        `level ${level}: the generator failed (${error instanceof Error ? error.name : "error"})`,
      );
      continue;
    }
    if (bundle === null) {
      bundleErrors.push(`level ${level}: below the template's floor, no bundle`);
      continue;
    }
    const report = trimBundleReport(level, bundle);
    bundles.push(report);
    for (const finding of report.errors) {
      const where = [
        finding.versionKey === undefined ? null : `version ${finding.versionKey}`,
        finding.blockPath === undefined ? null : `block ${finding.blockPath}`,
      ]
        .filter((part) => part !== null)
        .join(" ");
      bundleErrors.push(
        `level ${level}: ${finding.ruleId}${where === "" ? "" : ` at ${where}`}: ${finding.message}`,
      );
    }
  }
  if (bundleErrors.length > 0) {
    return {
      status: "invalid",
      applied: false,
      stage: "bundle",
      template,
      lines,
      bundles,
      reasons: bundleErrors,
      rationale,
    };
  }

  return { status: "valid", applied: false, template, lines, bundles, rationale };
}

/** Every piece of model text in a draft, for the honesty lint. */
export function draftText(draft: Draft): string {
  const parts = [draft.rationale];
  if (draft.status === "rejected") return parts.join("\n\n");
  for (const line of draft.lines) parts.push(line.citation);
  if (draft.template !== null) {
    for (const line of draft.template.cooldowns) parts.push(line.reason);
    for (const line of draft.template.excluded) parts.push(line.why);
  }
  return parts.join("\n\n");
}

/**
 * What the model is told after a `propose_template` call: the outcome, the
 * reasons, and the honesty flags so it can reword a claim GSE cannot honour.
 * No template JSON and no export string go back — the model has no use for
 * them.
 */
export function draftToolResult(draft: Draft): { content: string; isError: boolean } {
  switch (draft.status) {
    case "rejected":
      return {
        content: JSON.stringify({
          status: "rejected",
          message:
            draft.ungrounded.length > 0
              ? "The draft names a spell or an unlock the game data does not confirm. It was discarded; fix every line listed and call propose_template again."
              : "The draft was not in the expected shape and was discarded.",
          reasons: draft.reasons,
          ungrounded: draft.ungrounded,
        }),
        isError: true,
      };
    case "invalid":
      return {
        content: JSON.stringify({
          status: "invalid",
          stage: draft.stage,
          message:
            draft.stage === "schema"
              ? "Every line was grounded, but the template schema refused the draft. Fix the reasons and call propose_template again."
              : "Every line was grounded and the template parsed, but the generated sequence failed the validator. Fix the errors and call propose_template again.",
          reasons: draft.reasons,
        }),
        isError: true,
      };
    case "valid": {
      const unconfirmed = draft.lines
        .filter((line) => line.grounding === "talent_node_unconfirmed")
        .map((line) => ({ group: line.group, spellId: line.spellId, unlock: line.unlock }));
      const honestyFlags = findCombatStateClaims(draftText(draft));
      return {
        content: JSON.stringify({
          status: "valid",
          message:
            "The draft is grounded, parses as a shippable template and generates a valid sequence at every checked level. It is shown to the reviewer as a verify draft; nothing is shipped." +
            (honestyFlags.length > 0
              ? " Some of your wording claims the sequence reacts to combat state, which GSE cannot do; those sentences are flagged to the reviewer. Resubmit with honest wording if you can."
              : ""),
          unconfirmedTalentNodes: unconfirmed,
          honestyFlags,
          bundles: draft.bundles.map((bundle) => ({
            level: bundle.level,
            stepCount: bundle.stepCount,
            warnings: bundle.warnings.map((finding) => finding.ruleId),
            dropped: bundle.drops.map((drop) => drop.spellId),
          })),
        }),
        isError: false,
      };
    }
  }
}

/**
 * The spec's spell table as the model is shown it: every id the game data
 * lists, its name, and its learn level or the fact that the data fixes none.
 * The only ids a draft may use.
 */
export function spellTableForPrompt(spells: readonly SpecSpell[]): string {
  if (spells.length === 0) return "(none — the game data lists no spells for this spec)";
  return spells
    .map((row) =>
      row.level === null
        ? `- ${row.spellId} ${row.name} — no fixed learn level in the game data (talent- or passive-gated; needs traitNodeId and ships marked verify)`
        : `- ${row.spellId} ${row.name} — learned at level ${row.level}`,
    )
    .join("\n");
}

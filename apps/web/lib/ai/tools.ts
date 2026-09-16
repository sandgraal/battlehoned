import {
  compile,
  parseWithFindings,
  type Sequence,
  SequenceSchema,
  simulate,
  type SpellResolver,
  type ValidationContext,
  validate,
} from "@gse/core";
import { getTemplate } from "@gse/rotations";
import { z } from "zod";

import type { ToolDefinition } from "./anthropic";
import {
  buildCritique,
  type Critique,
  type CritiqueContext,
  critiqueToolResult,
  REPORT_CRITIQUE_TOOL,
} from "./critique";
import {
  buildDraft,
  type Draft,
  type DraftContext,
  draftToolResult,
  PROPOSE_TEMPLATE_TOOL,
} from "./draft";
import { buildProposal, type Proposal, type ProposalContext, proposalToolResult } from "./proposal";
import { buildReviseProposal, type ReviseContext } from "./revise";

/**
 * The tools the model may call (M5-02; plan §8: "`validate`, `compile`,
 * `simulate` from `@gse/core`; `lookupSpell`, `spellsForSpecAtLevel` from
 * `@gse/wow-data`; `getTemplate` from `@gse/rotations`. No filesystem, no
 * network, no eval").
 *
 * Every tool is a pure, in-memory lookup or computation. A tool argument is
 * model output and therefore untrusted: {@link runTool} parses it with the
 * tool's Zod schema before anything reads it, and a failure is returned to the
 * model as an `is_error` tool result — never thrown into the route, never used
 * as a path, a URL, a key into anything but a fixed `Map`, or a write.
 *
 * `simulate_version` (M5-04) walks a version click by click with the M1-10
 * `simulate()`; the revise route offers it beside the read-only tools so the
 * model can check a candidate revision at the player's level before
 * proposing it. The walk models no combat state and says so in its result.
 */

/** A tool's answer to the model. `content` is JSON text; `isError` maps to `is_error`. */
export interface ToolOutcome {
  readonly content: string;
  readonly isError: boolean;
}

/** What the tools answer from. Built per request from the validated body. */
export interface ToolContext {
  readonly resolver: SpellResolver;
  readonly validation: ValidationContext;
  readonly level?: number;
  readonly specId?: number;
  /** Present on the refine route only; explain has no `propose_revision`. */
  readonly proposal?: ProposalContext;
  /** Present on the critique route only (M5-03); it is the only route with `report_critique`. */
  readonly critique?: CritiqueContext;
  /** Present on the draft route only (M5-05); it is the only route with `propose_template`. */
  readonly draft?: DraftContext;
  /**
   * Present on the revise route only (M5-04): `propose_revision` there runs
   * the feedback-loop gate (`revise.ts`) after the M5-02 proposal gate.
   */
  readonly revise?: ReviseContext;
}

/** Bounds on tool output so a hostile or verbose model cannot balloon a turn. */
const MAX_COMPILED_STEPS = 300;
const MAX_KNOWN_SPELLS = 500;
const MAX_ISSUES = 20;
/** The most clicks one `simulate_version` call walks: a full 255-step cycle. */
export const MAX_TOOL_SIMULATION_CLICKS = 255;

const SPELL_ID = z.number().int().positive().max(2_147_483_647);
const SPEC_ID = z.number().int().nonnegative().max(10_000);
const LEVEL = z.number().int().min(1).max(200);

const ValidateArgs = z.object({ sequence: z.unknown() });
const CompileArgs = z.object({ sequence: z.unknown(), versionKey: z.number().int().positive() });
const LookupSpellArgs = z.object({ spellId: SPELL_ID });
const SpellsForSpecArgs = z.object({ specId: SPEC_ID, level: LEVEL });
const GetTemplateArgs = z.object({ specId: SPEC_ID });
const SimulateArgs = z.object({
  sequence: z.unknown(),
  versionKey: z.number().int().positive(),
  clicks: z.number().int().min(1).max(MAX_TOOL_SIMULATION_CLICKS),
});

/** The JSON Schema the model is shown. The runner re-validates with the Zod schemas above. */
const SEQUENCE_PROPERTY = {
  type: "object",
  description:
    'A complete GSE sequence model: { MetaData: {...}, Versions: { "1": { Actions: [...] } } }.',
};

export const READ_ONLY_TOOLS: readonly ToolDefinition[] = [
  {
    name: "validate_sequence",
    description:
      "Run the @gse/core validator on a sequence model. Returns errors and warnings with rule ids, the compiled step count and block lengths per version, and the export length.",
    input_schema: {
      type: "object",
      properties: { sequence: SEQUENCE_PROPERTY },
      required: ["sequence"],
    },
  },
  {
    name: "compile_version",
    description:
      "Compile one version of a sequence model into its click-by-click steps, as GSE would out of combat. Each step lists the macro lines the button fires on that click.",
    input_schema: {
      type: "object",
      properties: {
        sequence: SEQUENCE_PROPERTY,
        versionKey: { type: "integer", description: "The integer key in Versions, e.g. 1." },
      },
      required: ["sequence", "versionKey"],
    },
  },
  {
    name: "lookup_spell",
    description:
      "Look up a spell id at the request's game version: its name, icon file id, and whether the character's spec knows it at the stated level.",
    input_schema: {
      type: "object",
      properties: { spellId: { type: "integer" } },
      required: ["spellId"],
    },
  },
  {
    name: "spells_for_spec_at_level",
    description:
      "The spell ids (with names) a spec has learned by a character level, from the game data. A spell not listed is skipped by /cast at that level.",
    input_schema: {
      type: "object",
      properties: { specId: { type: "integer" }, level: { type: "integer" } },
      required: ["specId", "level"],
    },
  },
  {
    name: "get_template",
    description:
      "The app's own rotation template for a spec: the ordered priority, AoE swaps, gated cooldowns, stub lines and excluded spells, each as spell ids with unlocks. Returns notFound when no template exists.",
    input_schema: {
      type: "object",
      properties: { specId: { type: "integer" } },
      required: ["specId"],
    },
  },
];

/**
 * The simulator as a tool (M5-04). Offered on the revise route beside the
 * read-only tools; the runner honours it on every route (it is pure and
 * read-only) but only the revise prompt describes it.
 */
export const SIMULATE_VERSION_TOOL: ToolDefinition = {
  name: "simulate_version",
  description:
    "Walk one version of a sequence model click by click, as GSE's button does out of combat: start at step 1, fire the step's lines, advance one step per click, wrap after the last. Each click lists the lines the button attempts and which of them are dormant — a plain /cast of a spell the character has not learned at the request's level, which the game skips while the pointer advances. The walk does not model cooldowns, buffs, resources, health or enemy count: GSE cannot read them.",
  input_schema: {
    type: "object",
    properties: {
      sequence: SEQUENCE_PROPERTY,
      versionKey: { type: "integer", description: "The integer key in Versions, e.g. 1." },
      clicks: {
        type: "integer",
        description: `How many clicks to walk from step 1, at most ${String(MAX_TOOL_SIMULATION_CLICKS)}.`,
      },
    },
    required: ["sequence", "versionKey", "clicks"],
  },
};

export const PROPOSE_REVISION_TOOL: ToolDefinition = {
  name: "propose_revision",
  description:
    "Submit a complete revised sequence model as a proposal for the player. The app validates it with @gse/core and returns the outcome; a proposal with validation errors is not shown as accepted. Nothing is applied by this call — the player reviews the proposal and decides.",
  input_schema: {
    type: "object",
    properties: {
      revision: SEQUENCE_PROPERTY,
      rationale: {
        type: "string",
        description: "Why this change, in one short paragraph for the player.",
      },
      findingsAddressed: {
        type: "array",
        items: { type: "string" },
        description: "Validator rule ids or player concerns this revision addresses.",
      },
    },
    required: ["revision", "rationale"],
  },
};

function ok(value: unknown): ToolOutcome {
  return { content: JSON.stringify(value), isError: false };
}

function fail(reason: string, detail?: unknown): ToolOutcome {
  return { content: JSON.stringify({ error: reason, detail }), isError: true };
}

/** Zod issues as `path: message`; the offending values are never echoed. */
function issues(error: z.ZodError): string[] {
  return error.issues
    .slice(0, MAX_ISSUES)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
}

/** Parse a model-supplied sequence with the `@gse/core` schema, or explain why not. */
function parseSequence(raw: unknown): { sequence: Sequence } | { error: ToolOutcome } {
  try {
    return { sequence: parseWithFindings(SequenceSchema, raw).value };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: fail("not a sequence model", issues(error)) };
    return { error: fail("not a sequence model", error instanceof Error ? error.name : "error") };
  }
}

type ToolHandler = (input: unknown, context: ToolContext) => ToolOutcome;

const validateSequence: ToolHandler = (input, context) => {
  const args = ValidateArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const parsed = parseSequence(args.data.sequence);
  if ("error" in parsed) return parsed.error;
  try {
    const report = validate(parsed.sequence, { ...context.validation, source: "ai" });
    return ok({
      errors: report.errors,
      warnings: report.warnings,
      stepCount: report.stepCount,
      blockLengths: report.blockLengths,
      exportLength: report.exportLength,
    });
  } catch (error) {
    return fail("could not validate", error instanceof Error ? error.name : "error");
  }
};

const compileVersionTool: ToolHandler = (input, context) => {
  const args = CompileArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const parsed = parseSequence(args.data.sequence);
  if ("error" in parsed) return parsed.error;
  const version = parsed.sequence.Versions[String(args.data.versionKey)];
  if (version === undefined) return fail("no such version", `Versions.${args.data.versionKey}`);
  try {
    const steps = compile(version, {
      clickRateMs: context.validation.clickRateMs,
      versionKey: args.data.versionKey,
    });
    return ok({
      stepCount: steps.length,
      truncated: steps.length > MAX_COMPILED_STEPS,
      steps: steps
        .slice(0, MAX_COMPILED_STEPS)
        .map((step) => ({ index: step.index, lines: step.lines })),
    });
  } catch (error) {
    return fail("could not compile", error instanceof Error ? error.name : "error");
  }
};

const simulateVersionTool: ToolHandler = (input, context) => {
  const args = SimulateArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const parsed = parseSequence(args.data.sequence);
  if ("error" in parsed) return parsed.error;
  const version = parsed.sequence.Versions[String(args.data.versionKey)];
  if (version === undefined) return fail("no such version", `Versions.${args.data.versionKey}`);
  try {
    const steps = compile(version, {
      clickRateMs: context.validation.clickRateMs,
      versionKey: args.data.versionKey,
    });
    const knownSpells = context.validation.knownSpells;
    const trace = simulate(steps, {
      clicks: args.data.clicks,
      ...(context.level === undefined ? {} : { level: context.level }),
      ...(knownSpells === undefined ? {} : { knownSpells }),
    });
    const dormant = new Set<string>();
    for (const click of trace.clicks) for (const line of click.dormant) dormant.add(line);
    return ok({
      versionKey: args.data.versionKey,
      compiledSteps: steps.length,
      clicksWalked: trace.clicks.length,
      ...(context.level === undefined ? {} : { level: context.level }),
      spellKnowledgeChecked: knownSpells !== undefined,
      dormantLines: [...dormant],
      clicks: trace.clicks,
      notModelled: trace.notModelled,
    });
  } catch (error) {
    return fail("could not simulate", error instanceof Error ? error.name : "error");
  }
};

const lookupSpell: ToolHandler = (input, context) => {
  const args = LookupSpellArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const { spellId } = args.data;
  const name = context.resolver.nameOf(spellId);
  if (name === undefined) return ok({ spellId, found: false });
  const known =
    context.specId !== undefined && context.level !== undefined
      ? context.resolver.knownAt(context.specId, context.level).has(spellId)
      : undefined;
  return ok({
    spellId,
    found: true,
    name,
    iconFileId: context.resolver.iconOf(spellId) ?? null,
    ...(known === undefined ? {} : { knownAtLevel: known, level: context.level }),
  });
};

const spellsForSpecAtLevel: ToolHandler = (input, context) => {
  const args = SpellsForSpecArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const { specId, level } = args.data;
  const ids = [...context.resolver.knownAt(specId, level)].sort((a, b) => a - b);
  return ok({
    specId,
    level,
    count: ids.length,
    truncated: ids.length > MAX_KNOWN_SPELLS,
    spells: ids
      .slice(0, MAX_KNOWN_SPELLS)
      .map((id) => ({ spellId: id, name: context.resolver.nameOf(id) ?? null })),
  });
};

const getTemplateTool: ToolHandler = (input) => {
  const args = GetTemplateArgs.safeParse(input);
  if (!args.success) return fail("invalid arguments", issues(args.error));
  const template = getTemplate(args.data.specId);
  if (template === undefined) return ok({ specId: args.data.specId, notFound: true });
  return ok({
    specId: template.specId,
    gameVersion: template.gameVersion,
    status: template.status,
    clickRate: template.clickRate,
    minTemplateLevel: template.minTemplateLevel ?? null,
    everyClick: template.everyClick.map((line) => line.line),
    priority: template.priority.map((line) => ({
      spellId: line.spellId,
      role: line.role,
      unlock: line.unlock ?? null,
    })),
    aoe: template.aoe.map((line) => ({
      spellId: line.spellId,
      role: line.role,
      swapFor: line.swapFor ?? null,
      unlock: line.unlock ?? null,
    })),
    cooldowns: template.cooldowns.map((line) => ({
      spellId: line.spellId,
      gate: line.gate ?? null,
      reason: line.reason,
    })),
    stub: template.stub.map((line) => ({
      spellId: line.spellId,
      gate: line.gate,
      reason: line.reason,
    })),
    excluded: template.excluded.map((line) => ({ spellId: line.spellId, why: line.why })),
  });
};

/** The fixed tool table. A tool name from the model is only ever a `Map.get` key. */
const HANDLERS: ReadonlyMap<string, ToolHandler> = new Map<string, ToolHandler>([
  ["validate_sequence", validateSequence],
  ["compile_version", compileVersionTool],
  ["lookup_spell", lookupSpell],
  ["spells_for_spec_at_level", spellsForSpecAtLevel],
  ["get_template", getTemplateTool],
  ["simulate_version", simulateVersionTool],
]);

/**
 * The result of one tool call, plus the proposal when the call was
 * `propose_revision`, the critique when it was `report_critique`, or the
 * draft when it was `propose_template`.
 */
export interface ToolRun {
  readonly outcome: ToolOutcome;
  readonly proposal?: Proposal;
  readonly critique?: Critique;
  readonly draft?: Draft;
}

/**
 * Run one tool call from the model. Unknown names and malformed arguments are
 * `is_error` results; `propose_revision` is only honoured when the context
 * carries a proposal context (the refine and revise routes; on revise the
 * feedback-loop gate runs after the proposal gate), `report_critique` only when
 * it carries a critique context (the critique route), `propose_template` only
 * when it carries a draft context (the draft route), and the resulting
 * {@link Proposal} / {@link Critique} / {@link Draft} is returned beside the
 * outcome for the route to keep.
 */
export function runTool(name: string, input: unknown, context: ToolContext): ToolRun {
  if (name === PROPOSE_TEMPLATE_TOOL.name) {
    if (context.draft === undefined) {
      return { outcome: fail("propose_template is not available on this route") };
    }
    const draft = buildDraft(input, context.draft);
    const { content, isError } = draftToolResult(draft);
    return { outcome: { content, isError }, draft };
  }
  if (name === PROPOSE_REVISION_TOOL.name) {
    if (context.proposal === undefined) {
      return { outcome: fail("propose_revision is not available on this route") };
    }
    const proposal =
      context.revise === undefined
        ? buildProposal(input, context.proposal)
        : buildReviseProposal(input, context.proposal, context.revise);
    const { content, isError } = proposalToolResult(proposal);
    return { outcome: { content, isError }, proposal };
  }
  if (name === REPORT_CRITIQUE_TOOL.name) {
    if (context.critique === undefined) {
      return { outcome: fail("report_critique is not available on this route") };
    }
    const critique = buildCritique(input, context.critique);
    const { content, isError } = critiqueToolResult(critique);
    return { outcome: { content, isError }, critique };
  }
  const handler = HANDLERS.get(name);
  if (handler === undefined) return { outcome: fail("unknown tool") };
  return { outcome: handler(input, context) };
}

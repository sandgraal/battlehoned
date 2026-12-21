import {
  parseWithFindings,
  type SchemaFinding,
  type Sequence,
  SequenceSchema,
  type ValidationContext,
  validate,
} from "@gse/core";
import {
  CURRENT_GAME_VERSION,
  createSpellResolver,
  hasGameVersion,
  specDisplayName,
} from "@gse/wow-data";
import { NextResponse } from "next/server";
import { z } from "zod";

import type { ToolCallRecord } from "./conversation";
import {
  type Critique,
  critiqueText,
  emptyCritique,
  findingsForPrompt,
  REPORT_CRITIQUE_TOOL,
} from "./critique";
import { findCombatStateClaims, HONESTY_DISCLOSURE } from "./honesty";
import {
  type AiRouteDeps,
  createAiPipeline,
  issueStrings,
  MAX_ROUNDS,
  MAX_TOOL_CALLS_PER_ROUND,
  RouteError,
  runModel,
  summariseUsage,
  type UsageSummary,
} from "./pipeline";
import {
  buildSystemPrompt,
  critiqueUserMessage,
  explainUserMessage,
  refineUserMessage,
  sequenceForPrompt,
} from "./prompt";
import type { Proposal, ProposalValidation } from "./proposal";
import { PROPOSE_REVISION_TOOL, READ_ONLY_TOOLS, runTool, type ToolContext } from "./tools";

/**
 * The explain, refine (M5-02) and critique (M5-03) route handlers, on the
 * shared pipeline (`pipeline.ts`: env validation and the split of secrets
 * from config, the request-size cap, per-IP rate limiting, prompt caching,
 * the pinned model and the no-PII logger).
 *
 * One request flows: pipeline → JSON → Zod body → `@gse/core` sequence
 * parse → validator report of what the player sent → prompt → tool-use loop
 * → response. Model output is untrusted at every step: text is returned as a
 * string with combat-state claims flagged beside it, tool arguments are
 * validated by `tools.ts` before anything reads them, a refine proposal is
 * data the player is shown, and a critique is the validator's own findings
 * with the model's explanation attached only where it matched one
 * (`critique.ts`) — `applied` is `false` on every response and nothing here
 * writes anywhere.
 *
 * The logger sees hashes, counts and statuses only (`AI_LOG_KEYS`). No
 * player text, no sequence name, no address, no key.
 */

export { type AiRouteDeps, MAX_ROUNDS, MAX_TOOL_CALLS_PER_ROUND };

/** Caps on player-supplied free text. Free text goes to the model, never to a log. */
export const MAX_INSTRUCTION_CHARS = 2000;
const MAX_STUB_CHARS = 1024;
const MAX_GUIDE_LINES = 40;
const MAX_GUIDE_LINE_CHARS = 500;

const RequestBodySchema = z.object({
  sequence: z.unknown(),
  gameVersion: z.string().max(20).optional(),
  level: z.number().int().min(1).max(200).optional(),
  specId: z.number().int().nonnegative().max(10_000).optional(),
  clickRateMs: z.number().int().min(50).max(5000).optional(),
  stubMacro: z.string().max(MAX_STUB_CHARS).optional(),
  guide: z.array(z.string().max(MAX_GUIDE_LINE_CHARS)).max(MAX_GUIDE_LINES).optional(),
  /** Explain and critique: an optional player question. */
  question: z.string().max(MAX_INSTRUCTION_CHARS).optional(),
  /** Refine: what the player wants changed. Required on that route. */
  instruction: z.string().max(MAX_INSTRUCTION_CHARS).optional(),
});
type RequestBody = z.infer<typeof RequestBodySchema>;

export type AiMode = "explain" | "refine" | "critique";

/** What the three sequence routes return on success. */
interface BaseResponse {
  readonly model: string;
  /** Always `false`: a route never applies anything (AGENTS.md). */
  readonly applied: false;
  /** The validator's report for the sequence the player sent. */
  readonly current: ProposalValidation;
  readonly honesty: { readonly disclosure: string; readonly flagged: string[] };
  readonly toolCalls: ToolCallRecord[];
  readonly rounds: number;
  readonly stopReason: string;
  readonly usage: UsageSummary;
}

export interface ExplainResponse extends BaseResponse {
  readonly kind: "explain";
  /** The model's prose. Untrusted text, shown as text. */
  readonly explanation: string;
}

export interface RefineResponse extends BaseResponse {
  readonly kind: "refine";
  /** The model's closing prose. Untrusted text, shown as text. */
  readonly summary: string;
  /** The last proposal the model submitted, or `null` when it made none. */
  readonly proposal: Proposal | null;
  /** How many `propose_revision` calls the model made. */
  readonly proposalAttempts: number;
}

export interface CritiqueResponse extends BaseResponse {
  readonly kind: "critique";
  /** The model's closing prose. Untrusted text, shown as text. */
  readonly summary: string;
  /**
   * The validator's findings for `current`, each with the model's explanation
   * where the last `report_critique` call grounded one. Never a finding the
   * validator did not raise. Advisory: nothing to apply.
   */
  readonly critique: Critique;
  /** How many `report_critique` calls the model made. */
  readonly critiqueAttempts: number;
}

function trimReport(report: ReturnType<typeof validate>): ProposalValidation {
  return {
    errors: report.errors,
    warnings: report.warnings,
    stepCount: report.stepCount,
    blockLengths: report.blockLengths,
    exportLength: report.exportLength,
  };
}

/** The validated, resolved request: what the prompt and the tools work from. */
interface ResolvedRequest {
  readonly body: RequestBody;
  readonly sequence: Sequence;
  readonly parseFindings: SchemaFinding[];
  readonly gameVersion: string;
  readonly specId: number | undefined;
  readonly validation: ValidationContext;
  readonly toolContext: ToolContext;
  readonly current: ProposalValidation;
}

function resolveRequest(text: string, mode: AiMode): ResolvedRequest {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new RouteError(400, "invalid_json", "Request body is not JSON");
  }
  const parsedBody = RequestBodySchema.safeParse(json);
  if (!parsedBody.success) {
    throw new RouteError(
      400,
      "invalid_body",
      "Request body is malformed",
      issueStrings(parsedBody.error),
    );
  }
  const body = parsedBody.data;
  if (mode === "refine" && (body.instruction === undefined || body.instruction.trim() === "")) {
    throw new RouteError(400, "invalid_body", "Request body is malformed", [
      "instruction: required on the refine route",
    ]);
  }

  const gameVersion = body.gameVersion ?? CURRENT_GAME_VERSION;
  if (!hasGameVersion(gameVersion)) {
    throw new RouteError(400, "unknown_game_version", "No game data for the requested gameVersion");
  }

  let parsed: { value: Sequence; findings: SchemaFinding[] };
  try {
    parsed = parseWithFindings(SequenceSchema, body.sequence);
  } catch (error) {
    const issues = error instanceof z.ZodError ? issueStrings(error) : undefined;
    throw new RouteError(400, "invalid_sequence", "sequence is not a GSE sequence model", issues);
  }
  const sequence = parsed.value;

  const metaSpec = sequence.MetaData.SpecID;
  const specId = body.specId ?? (typeof metaSpec === "number" ? metaSpec : undefined);
  const resolver = createSpellResolver(gameVersion);
  const knownSpells =
    specId !== undefined && body.level !== undefined
      ? resolver.knownAt(specId, body.level)
      : undefined;

  const validation: ValidationContext = {
    gameVersion,
    ...(body.level === undefined ? {} : { level: body.level }),
    ...(knownSpells === undefined ? {} : { knownSpells }),
    ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
  };

  let current: ProposalValidation;
  try {
    current = trimReport(
      validate(sequence, { ...validation, source: "editor", importFindings: parsed.findings }),
    );
  } catch (error) {
    throw new RouteError(
      422,
      "unvalidatable",
      `sequence could not be validated (${error instanceof Error ? error.name : "error"})`,
    );
  }

  const toolContext: ToolContext = {
    resolver,
    validation,
    ...(body.level === undefined ? {} : { level: body.level }),
    ...(specId === undefined ? {} : { specId }),
    ...(mode === "refine"
      ? {
          proposal: {
            validation,
            ...(sequence.MetaData.Author === undefined
              ? {}
              : { restoreAuthor: sequence.MetaData.Author }),
          },
        }
      : {}),
    ...(mode === "critique" ? { critique: { report: current } } : {}),
  };

  return {
    body,
    sequence,
    parseFindings: parsed.findings,
    gameVersion,
    specId,
    validation,
    toolContext,
    current,
  };
}

/**
 * Build a route handler for one mode. `POST` in the route file is
 * `createAiHandler("explain")` with no deps; tests pass a replay transport, an
 * in-memory limiter, a capturing sink and a fixed clock.
 */
export function createAiHandler(
  mode: AiMode,
  deps: AiRouteDeps = {},
): (request: Request) => Promise<NextResponse> {
  return createAiPipeline(mode, deps, async (context) => {
    const { body, sequence, gameVersion, specId, current, toolContext } = resolveRequest(
      context.text,
      mode,
    );
    const system = buildSystemPrompt({
      gameVersion,
      ...(body.level === undefined ? {} : { level: body.level }),
      ...(specId === undefined ? {} : { specId }),
      ...(specId === undefined ? {} : { specName: specDisplayName(specId) }),
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
    });
    const sequenceJson = JSON.stringify(sequenceForPrompt(sequence), null, 1);
    const validationJson = JSON.stringify(current);
    const userText =
      mode === "explain"
        ? explainUserMessage({
            sequenceJson,
            validationJson,
            ...(body.stubMacro === undefined ? {} : { stubMacro: body.stubMacro }),
            ...(body.guide === undefined ? {} : { guide: body.guide }),
            ...(body.question === undefined ? {} : { question: body.question }),
          })
        : mode === "critique"
          ? critiqueUserMessage({
              sequenceJson,
              validationJson,
              findingsText: findingsForPrompt(current),
              ...(body.stubMacro === undefined ? {} : { stubMacro: body.stubMacro }),
              ...(body.question === undefined ? {} : { question: body.question }),
            })
          : refineUserMessage({
              sequenceJson,
              validationJson,
              instruction: body.instruction ?? "",
              ...(body.stubMacro === undefined ? {} : { stubMacro: body.stubMacro }),
            });

    const tools =
      mode === "refine"
        ? [...READ_ONLY_TOOLS, PROPOSE_REVISION_TOOL]
        : mode === "critique"
          ? [...READ_ONLY_TOOLS, REPORT_CRITIQUE_TOOL]
          : READ_ONLY_TOOLS;

    // Held in an object because the tool runner closure updates it and TS
    // control flow would otherwise narrow a `let` to its initial `null`.
    const proposals: { last: Proposal | null; attempts: number } = { last: null, attempts: 0 };
    // The last critique that parsed as data wins; a rejected call is counted but keeps the earlier one.
    const critiques: { last: Critique | null; attempts: number } = { last: null, attempts: 0 };

    const run = await runModel(context, {
      system,
      tools,
      userText,
      runTool: (name, input) => {
        const result = runTool(name, input, toolContext);
        if (result.proposal !== undefined) {
          proposals.attempts += 1;
          proposals.last = result.proposal;
        }
        if (result.critique !== undefined) {
          critiques.attempts += 1;
          if (result.critique.status !== "rejected" || critiques.last === null) {
            critiques.last = result.critique;
          }
        }
        return result.outcome;
      },
    });

    const usage = summariseUsage(run.usage);
    const base: BaseResponse = {
      model: context.config.model,
      applied: false,
      current,
      honesty: { disclosure: HONESTY_DISCLOSURE, flagged: [] },
      toolCalls: run.toolCalls,
      rounds: run.rounds,
      stopReason: run.stopReason,
      usage,
    };
    const logFields = {
      toolCalls: run.toolCalls.length,
      rounds: run.rounds,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    };

    if (mode === "explain") {
      const flagged = findCombatStateClaims(run.text);
      const response: ExplainResponse = {
        ...base,
        kind: "explain",
        explanation: run.text,
        honesty: { disclosure: HONESTY_DISCLOSURE, flagged },
      };
      const outcome =
        run.stopReason === "round_cap" ? "round_cap" : flagged.length > 0 ? "flagged" : "ok";
      context.log({ ...logFields, status: 200, outcome });
      return NextResponse.json(response);
    }

    if (mode === "critique") {
      const critique = critiques.last ?? emptyCritique(current);
      const flagged = findCombatStateClaims([run.text, critiqueText(critique)].join("\n"));
      const response: CritiqueResponse = {
        ...base,
        kind: "critique",
        summary: run.text,
        critique,
        critiqueAttempts: critiques.attempts,
        honesty: { disclosure: HONESTY_DISCLOSURE, flagged },
      };
      const outcome =
        run.stopReason === "round_cap"
          ? "round_cap"
          : critiques.last === null
            ? "no_critique"
            : `critique_${critique.status}`;
      context.log({ ...logFields, status: 200, outcome });
      return NextResponse.json(response);
    }

    const proposal = proposals.last;
    const flagged = findCombatStateClaims(
      [run.text, proposal === null ? "" : proposal.rationale].join("\n"),
    );
    const response: RefineResponse = {
      ...base,
      kind: "refine",
      summary: run.text,
      proposal,
      proposalAttempts: proposals.attempts,
      honesty: { disclosure: HONESTY_DISCLOSURE, flagged },
    };
    const outcome =
      run.stopReason === "round_cap"
        ? "round_cap"
        : proposal === null
          ? "no_proposal"
          : `proposal_${proposal.status}`;
    context.log({ ...logFields, status: 200, outcome });
    return NextResponse.json(response);
  });
}

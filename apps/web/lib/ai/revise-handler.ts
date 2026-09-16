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
import { findCombatStateClaims, HONESTY_DISCLOSURE } from "./honesty";
import {
  type AiRouteDeps,
  createAiPipeline,
  issueStrings,
  RouteError,
  runModel,
  summariseUsage,
  type UsageSummary,
} from "./pipeline";
import type { Proposal, ProposalValidation } from "./proposal";
import { buildSystemPrompt, reviseUserMessage, sequenceForPrompt } from "./prompt";
import {
  type AcceptableRevision,
  acceptNote,
  groundProposal,
  groundReport,
  type InGameReport,
  InGameReportSchema,
  type ProposalGrounding,
  reportForPrompt,
  type ReviseContext,
  type ReviseGrounding,
  traceForPrompt,
} from "./revise";
import {
  PROPOSE_REVISION_TOOL,
  READ_ONLY_TOOLS,
  runTool,
  SIMULATE_VERSION_TOOL,
  type ToolContext,
} from "./tools";

/**
 * `POST /api/ai/revise` (M5-04): the feedback loop. The player sends the
 * stored sequence and a structured in-game report; the server compiles the
 * version they used and walks it with `@gse/core`'s `simulate()` at their
 * level; the model gets the report and that trace and proposes a revision
 * through `propose_revision`; the response carries it as a validated,
 * verify-flagged proposal the player accepts in the UI, where accepting
 * saves a new immutable revision (`lib/workspace/accept-ai-revision.ts`).
 *
 * The same pipeline as the other routes (`pipeline.ts`): env, rate limit,
 * size cap, body hash, the pinned model, the no-PII logger. On top of it:
 *
 * - The report is validated by a strict Zod schema (`revise.ts`) — it cannot
 *   carry a sequence, a revision or a finding, and its free text is quoted to
 *   the model as an observation. The sequence being revised is the one the
 *   player stored, parsed with `SequenceSchema` and validated on the way in.
 * - The grounding is the server's own `compile()` + `simulate()` output, in
 *   the prompt and in the response, not the model's account of it.
 * - Every `propose_revision` argument passes the M5-02 gate and then the
 *   feedback-loop gate (no `/castsequence` into a levelling body, no
 *   combat-state claim into the sequence's text). `applied` is `false` on
 *   every response; nothing here writes anywhere.
 *
 * The logger sees hashes, counts and statuses only (`AI_LOG_KEYS`).
 */

const MAX_STUB_CHARS = 1024;

const RequestBodySchema = z.object({
  sequence: z.unknown(),
  report: InGameReportSchema,
  gameVersion: z.string().max(20).optional(),
  specId: z.number().int().nonnegative().max(10_000).optional(),
  clickRateMs: z.number().int().min(50).max(5000).optional(),
  stubMacro: z.string().max(MAX_STUB_CHARS).optional(),
});
type RequestBody = z.infer<typeof RequestBodySchema>;

export interface ReviseResponse {
  readonly kind: "revise";
  readonly model: string;
  /** Always `false`: the route applies nothing; the player accepts a proposal in the UI (AGENTS.md). */
  readonly applied: false;
  /** The validator's report for the sequence the player sent, at the reported level. */
  readonly current: ProposalValidation;
  /** The report as validated. The player's own input, echoed so the UI can show what was grounded. */
  readonly report: InGameReport;
  /** What the server's compile + simulate found for the version the player used. */
  readonly grounding: ReviseGrounding;
  /** The model's closing prose. Untrusted text, shown as text. */
  readonly summary: string;
  /** The last proposal the model submitted, or `null` when it made none. */
  readonly proposal: Proposal | null;
  /** How many `propose_revision` calls the model made. */
  readonly proposalAttempts: number;
  /** The same walk over the proposal's version, so the UI can show before and after. */
  readonly proposalGrounding: ProposalGrounding | null;
  /** What accepting saves, when the proposal is `valid`; otherwise `null`. */
  readonly accept: AcceptableRevision | null;
  readonly honesty: { readonly disclosure: string; readonly flagged: string[] };
  readonly toolCalls: ToolCallRecord[];
  readonly rounds: number;
  readonly stopReason: string;
  readonly usage: UsageSummary;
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

/** The version the report is about: the one named, else `MetaData.Default`, else the lowest key. */
function resolveVersionKey(sequence: Sequence, report: InGameReport): number {
  const keys = Object.keys(sequence.Versions)
    .map(Number)
    .filter((key) => Number.isInteger(key))
    .sort((a, b) => a - b);
  if (report.versionKey !== undefined) {
    if (!keys.includes(report.versionKey)) {
      throw new RouteError(
        400,
        "unknown_version",
        "report.versionKey is not a version of the sequence",
      );
    }
    return report.versionKey;
  }
  const fallback = sequence.MetaData.Default;
  if (typeof fallback === "number" && keys.includes(fallback)) return fallback;
  const first = keys[0];
  if (first === undefined) {
    throw new RouteError(400, "invalid_sequence", "sequence has no versions to revise");
  }
  return first;
}

interface ResolvedRequest {
  readonly body: RequestBody;
  readonly sequence: Sequence;
  readonly gameVersion: string;
  readonly specId: number | undefined;
  readonly versionKey: number;
  readonly validation: ValidationContext;
  readonly current: ProposalValidation;
  readonly grounding: ReviseGrounding;
  readonly traceText: string;
  readonly toolContext: ToolContext;
}

function resolveRequest(text: string): ResolvedRequest {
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
  const { report } = body;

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
  const versionKey = resolveVersionKey(sequence, report);

  const metaSpec = sequence.MetaData.SpecID;
  const specId = body.specId ?? (typeof metaSpec === "number" ? metaSpec : undefined);
  const resolver = createSpellResolver(gameVersion);
  const knownSpells = specId === undefined ? undefined : resolver.knownAt(specId, report.level);

  const validation: ValidationContext = {
    gameVersion,
    level: report.level,
    ...(knownSpells === undefined ? {} : { knownSpells }),
    ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
  };

  let current: ProposalValidation;
  let grounded: ReturnType<typeof groundReport>;
  try {
    current = trimReport(
      validate(sequence, { ...validation, source: "editor", importFindings: parsed.findings }),
    );
    grounded = groundReport(sequence, report, {
      versionKey,
      level: report.level,
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
      ...(knownSpells === undefined ? {} : { knownSpells }),
    });
  } catch (error) {
    throw new RouteError(
      422,
      "unvalidatable",
      `sequence could not be validated or compiled (${error instanceof Error ? error.name : "error"})`,
    );
  }

  const reviseContext: ReviseContext = { current: sequence, level: report.level, gameVersion };
  const toolContext: ToolContext = {
    resolver,
    validation,
    level: report.level,
    ...(specId === undefined ? {} : { specId }),
    proposal: {
      validation,
      ...(sequence.MetaData.Author === undefined
        ? {}
        : { restoreAuthor: sequence.MetaData.Author }),
    },
    revise: reviseContext,
  };

  return {
    body,
    sequence,
    gameVersion,
    specId,
    versionKey,
    validation,
    current,
    grounding: grounded.grounding,
    traceText: traceForPrompt(grounded.grounding, grounded.trace),
    toolContext,
  };
}

/**
 * Build the revise route handler. `POST` in the route file is
 * `createReviseHandler()` with no deps; tests pass a replay transport, an
 * in-memory limiter, a capturing sink and a fixed clock.
 */
export function createReviseHandler(
  deps: AiRouteDeps = {},
): (request: Request) => Promise<NextResponse> {
  return createAiPipeline("revise", deps, async (context) => {
    const resolved = resolveRequest(context.text);
    const { body, sequence, gameVersion, specId, versionKey, validation, current, grounding } =
      resolved;
    const { report } = body;

    const system = buildSystemPrompt({
      gameVersion,
      level: report.level,
      ...(specId === undefined ? {} : { specId }),
      ...(specId === undefined ? {} : { specName: specDisplayName(specId) }),
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
    });
    const userText = reviseUserMessage({
      sequenceJson: JSON.stringify(sequenceForPrompt(sequence), null, 1),
      validationJson: JSON.stringify(current),
      reportText: reportForPrompt(report, versionKey),
      traceText: resolved.traceText,
      ...(body.stubMacro === undefined ? {} : { stubMacro: body.stubMacro }),
    });

    // Held in an object because the tool runner closure updates it.
    const proposals: { last: Proposal | null; attempts: number } = { last: null, attempts: 0 };

    const run = await runModel(context, {
      system,
      tools: [...READ_ONLY_TOOLS, SIMULATE_VERSION_TOOL, PROPOSE_REVISION_TOOL],
      userText,
      runTool: (name, input) => {
        const result = runTool(name, input, resolved.toolContext);
        if (result.proposal !== undefined) {
          proposals.attempts += 1;
          proposals.last = result.proposal;
        }
        return result.outcome;
      },
    });

    const usage = summariseUsage(run.usage);
    const proposal = proposals.last;
    const proposalGrounding =
      proposal === null
        ? null
        : groundProposal(proposal, {
            versionKey,
            level: report.level,
            ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
            ...(validation.knownSpells === undefined
              ? {}
              : { knownSpells: validation.knownSpells }),
          });
    const accept: AcceptableRevision | null =
      proposal !== null && proposal.status === "valid"
        ? {
            source: "ai",
            verify: true,
            gameVersion,
            level: report.level,
            specId: specId ?? null,
            note: acceptNote(report, grounding, proposalGrounding, proposal.rationale),
          }
        : null;
    const flagged = findCombatStateClaims(
      [run.text, proposal === null ? "" : proposal.rationale].join("\n"),
    );

    const response: ReviseResponse = {
      kind: "revise",
      model: context.config.model,
      applied: false,
      current,
      report,
      grounding,
      summary: run.text,
      proposal,
      proposalAttempts: proposals.attempts,
      proposalGrounding,
      accept,
      honesty: { disclosure: HONESTY_DISCLOSURE, flagged },
      toolCalls: run.toolCalls,
      rounds: run.rounds,
      stopReason: run.stopReason,
      usage,
    };
    const outcome =
      run.stopReason === "round_cap"
        ? "round_cap"
        : proposal === null
          ? "no_proposal"
          : `proposal_${proposal.status}`;
    context.log({
      status: 200,
      outcome,
      toolCalls: run.toolCalls.length,
      rounds: run.rounds,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    });
    return NextResponse.json(response);
  });
}

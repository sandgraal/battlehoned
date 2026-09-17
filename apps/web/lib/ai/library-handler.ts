import { type Sequence, type ValidationContext, validate } from "@gse/core";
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
import { decodeImportedMacro } from "./import-macro";
import {
  type AiRouteDeps,
  createAiPipeline,
  RouteError,
  runModel,
  summariseUsage,
  type UsageSummary,
} from "./pipeline";
import type { Proposal, ProposalValidation } from "./proposal";
import { buildSystemPrompt, libraryUserMessage, sequenceForPrompt } from "./prompt";
import { findingsForPrompt } from "./critique";
import {
  type AcceptableRevision,
  groundProposal,
  groundReport,
  type ProposalGrounding,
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
 * `POST /api/ai/library` (M5-06): import and critique a macro you already run.
 *
 * The player pastes a GSE `!GSE3!` export — their own, or a third-party macro
 * they have the right to analyse privately (ADR-0012/0013). The route decodes
 * it with `@gse/core` (`import-macro.ts`, which refuses protected content and
 * rejects a malformed string as data), validates it, and walks its active
 * version with `compile()` + `simulate()` at the player's level to surface the
 * lines that are dormant there. The model gets the validator's findings and
 * that trace and writes a grounded critique; if the player wants it improved,
 * it may call `propose_revision`, which runs the M5-02 proposal gate and then
 * the M5-04 feedback-loop gate (no `/castsequence` into a levelling body, no
 * combat-state claim into the sequence's text). The proposal is a validated,
 * verify-flagged proposal the player accepts in the UI, where accepting saves
 * a new immutable revision (`lib/workspace/accept-ai-revision.ts`).
 *
 * The same pipeline as the other routes (`pipeline.ts`): env, rate limit, size
 * cap, body hash, the pinned model, the no-PII logger. `applied` is `false` on
 * every response; nothing here writes anywhere. The critique is grounded on
 * the server's own `compile()` + `simulate()`, not the model's memory; model
 * output is untrusted (validated, proposal-only, combat-state claims flagged).
 * The logger sees hashes, counts and statuses only (`AI_LOG_KEYS`).
 */

/** Cap on the pasted export. `@gse/core`'s codec also enforces its own size caps. */
const MAX_IMPORT_CHARS = 1_048_576;
const MAX_STUB_CHARS = 1024;
const MAX_QUESTION_CHARS = 2000;

const RequestBodySchema = z.object({
  /** The pasted GSE export string. Untrusted: decoded by `@gse/core`, refused if protected. */
  import: z.string().min(1).max(MAX_IMPORT_CHARS),
  /** The player's level: it decides which lines are dormant. */
  level: z.number().int().min(1).max(200),
  gameVersion: z.string().max(20).optional(),
  specId: z.number().int().nonnegative().max(10_000).optional(),
  clickRateMs: z.number().int().min(50).max(5000).optional(),
  stubMacro: z.string().max(MAX_STUB_CHARS).optional(),
  question: z.string().max(MAX_QUESTION_CHARS).optional(),
});
type RequestBody = z.infer<typeof RequestBodySchema>;

export interface LibraryResponse {
  readonly kind: "library";
  readonly model: string;
  /** Always `false`: the route applies nothing; the player accepts a proposal in the UI (AGENTS.md). */
  readonly applied: false;
  /** The validator's report for the imported sequence, at the player's level. */
  readonly current: ProposalValidation;
  /** The level the critique was grounded at, and the spec id used (or null). */
  readonly context: { readonly level: number; readonly specId: number | null };
  /** What the server's compile + simulate found for the active version. */
  readonly grounding: ReviseGrounding;
  /** The model's critique prose. Untrusted text, shown as text. */
  readonly summary: string;
  /** The last proposal the model submitted, or `null` when it proposed none. */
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

/** The version the critique is about: `MetaData.Default`, else the lowest integer key. */
function activeVersionKey(sequence: Sequence): number {
  const keys = Object.keys(sequence.Versions)
    .map(Number)
    .filter((key) => Number.isInteger(key))
    .sort((a, b) => a - b);
  const fallback = sequence.MetaData.Default;
  if (typeof fallback === "number" && keys.includes(fallback)) return fallback;
  const first = keys[0];
  if (first === undefined) {
    throw new RouteError(422, "invalid_sequence", "the imported sequence has no versions");
  }
  return first;
}

const MAX_NOTE_RATIONALE_CHARS = 600;

/** The note a saved library revision carries: the grounding counts and the model's rationale. */
function libraryAcceptNote(
  grounding: ReviseGrounding,
  proposalGrounding: ProposalGrounding | null,
  rationale: string,
): string {
  const lines = [
    "AI-proposed revision from an imported macro critique; verify in game.",
    `Grounding: version ${String(grounding.versionKey)} compiles to ${String(grounding.compiledSteps)} steps, ${String(grounding.clicksWalked)} clicks walked, ${String(grounding.dormantLines.length)} dormant line(s) at level ${String(grounding.level)}` +
      (proposalGrounding === null
        ? "."
        : `; the proposal compiles to ${String(proposalGrounding.compiledSteps)} steps with ${String(proposalGrounding.dormantLines.length)} dormant line(s).`),
  ];
  const trimmed = rationale.trim();
  if (trimmed.length > 0) {
    lines.push(
      `Rationale (model text): ${trimmed.length > MAX_NOTE_RATIONALE_CHARS ? `${trimmed.slice(0, MAX_NOTE_RATIONALE_CHARS)}…` : trimmed}`,
    );
  }
  return lines.join("\n");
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
    throw new RouteError(400, "invalid_body", "Request body is malformed");
  }
  const body = parsedBody.data;

  const gameVersion = body.gameVersion ?? CURRENT_GAME_VERSION;
  if (!hasGameVersion(gameVersion)) {
    throw new RouteError(400, "unknown_game_version", "No game data for the requested gameVersion");
  }

  // Decode the untrusted import: protected content and malformed strings are
  // refused here (a RouteError the pipeline returns), never critiqued or stored.
  const { sequence, findings } = decodeImportedMacro(body.import);
  const versionKey = activeVersionKey(sequence);

  const metaSpec = sequence.MetaData.SpecID;
  const specId = body.specId ?? (typeof metaSpec === "number" ? metaSpec : undefined);
  const resolver = createSpellResolver(gameVersion);
  const knownSpells = specId === undefined ? undefined : resolver.knownAt(specId, body.level);

  const validation: ValidationContext = {
    gameVersion,
    level: body.level,
    ...(knownSpells === undefined ? {} : { knownSpells }),
    ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
  };

  let current: ProposalValidation;
  let grounded: ReturnType<typeof groundReport>;
  try {
    current = trimReport(
      validate(sequence, { ...validation, source: "editor", importFindings: findings }),
    );
    grounded = groundReport(
      sequence,
      { level: body.level, observed: "other" },
      {
        versionKey,
        level: body.level,
        ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
        ...(knownSpells === undefined ? {} : { knownSpells }),
      },
    );
  } catch (error) {
    throw new RouteError(
      422,
      "unvalidatable",
      `the imported sequence could not be validated or compiled (${error instanceof Error ? error.name : "error"})`,
    );
  }

  const reviseContext: ReviseContext = { current: sequence, level: body.level, gameVersion };
  const toolContext: ToolContext = {
    resolver,
    validation,
    level: body.level,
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
 * Build the library-critique route handler. `POST` in the route file is
 * `createLibraryHandler()` with no deps; tests pass a replay transport, an
 * in-memory limiter, a capturing sink and a fixed clock.
 */
export function createLibraryHandler(
  deps: AiRouteDeps = {},
): (request: Request) => Promise<NextResponse> {
  return createAiPipeline("library", deps, async (context) => {
    const resolved = resolveRequest(context.text);
    const { body, sequence, gameVersion, specId, versionKey, validation, current, grounding } =
      resolved;

    const system = buildSystemPrompt({
      gameVersion,
      level: body.level,
      ...(specId === undefined ? {} : { specId }),
      ...(specId === undefined ? {} : { specName: specDisplayName(specId) }),
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
    });
    const userText = libraryUserMessage({
      sequenceJson: JSON.stringify(sequenceForPrompt(sequence), null, 1),
      validationJson: JSON.stringify(current),
      findingsText: findingsForPrompt(current),
      traceText: resolved.traceText,
      ...(body.stubMacro === undefined ? {} : { stubMacro: body.stubMacro }),
      ...(body.question === undefined ? {} : { question: body.question }),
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
            level: body.level,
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
            level: body.level,
            specId: specId ?? null,
            note: libraryAcceptNote(grounding, proposalGrounding, proposal.rationale),
          }
        : null;
    const flagged = findCombatStateClaims(
      [run.text, proposal === null ? "" : proposal.rationale].join("\n"),
    );

    const response: LibraryResponse = {
      kind: "library",
      model: context.config.model,
      applied: false,
      current,
      context: { level: body.level, specId: specId ?? null },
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

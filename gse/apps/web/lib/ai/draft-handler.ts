import { getTemplate } from "@gse/rotations";
import {
  classifySpecId,
  CURRENT_GAME_VERSION,
  createSpellResolver,
  hasGameVersion,
  specDisplayName,
  spellsForSpec,
} from "@gse/wow-data";
import { NextResponse } from "next/server";
import { z } from "zod";

import type { ToolCallRecord } from "./conversation";
import {
  type Draft,
  type DraftContext,
  draftText,
  PROPOSE_TEMPLATE_TOOL,
  spellTableForPrompt,
} from "./draft";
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
import { buildSystemPrompt, draftUserMessage } from "./prompt";
import { READ_ONLY_TOOLS, runTool, type ToolContext } from "./tools";

/**
 * `POST /api/ai/draft` (M5-05): the model drafts a rotation template for a
 * spec, with a citation per line, and the response carries it as a
 * verify-flagged draft for human review — the AI counterpart to M3-04's
 * hand-drafting.
 *
 * The request names a spec, not a sequence: there is nothing to validate on
 * the way in beyond the body shape and that the spec and game version exist.
 * The grounding is on the way out (`draft.ts`): every spell id and unlock
 * comes from `@gse/wow-data` at the game version, the template must pass
 * `ShippableTemplateSchema` and `generateBundle` with no validator errors,
 * and every line is `verify: true`. The route offers `propose_template` and
 * the read-only tools; `propose_revision` and `report_critique` are refused
 * here. `applied` is `false` on every response, no template file is written,
 * and no export string is produced — a draft is data.
 *
 * The logger sees hashes, counts and statuses only (`AI_LOG_KEYS`).
 */

/** Cap on the player's free text. It goes to the model, never to a log. */
export const MAX_DRAFT_NOTES_CHARS = 2000;

const RequestBodySchema = z.object({
  specId: z.number().int().positive().max(10_000),
  gameVersion: z.string().max(20).optional(),
  level: z.number().int().min(1).max(200).optional(),
  clickRateMs: z.number().int().min(50).max(5000).optional(),
  /** Optional player preferences, quoted to the model as data. */
  notes: z.string().max(MAX_DRAFT_NOTES_CHARS).optional(),
});
type RequestBody = z.infer<typeof RequestBodySchema>;

export interface DraftResponse {
  readonly kind: "draft";
  readonly model: string;
  /** Always `false`: the route ships nothing; a draft is reviewed by a human (AGENTS.md). */
  readonly applied: false;
  readonly specId: number;
  readonly gameVersion: string;
  /** Whether the app already ships a template for this spec. */
  readonly existingTemplate: boolean;
  /** The model's closing prose. Untrusted text, shown as text. */
  readonly summary: string;
  /**
   * The last draft that parsed as one (a rejected call keeps an earlier
   * grounded draft), or `null` when the model submitted none. Every line of a
   * `valid` or `invalid` draft is `verify: true` with a citation.
   */
  readonly draft: Draft | null;
  /** How many `propose_template` calls the model made. */
  readonly draftAttempts: number;
  readonly honesty: { readonly disclosure: string; readonly flagged: string[] };
  readonly toolCalls: ToolCallRecord[];
  readonly rounds: number;
  readonly stopReason: string;
  readonly usage: UsageSummary;
}

interface ResolvedRequest {
  readonly body: RequestBody;
  readonly gameVersion: string;
  readonly specName: string;
  readonly draftContext: DraftContext;
  readonly toolContext: ToolContext;
  readonly spellTable: string;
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

  const gameVersion = body.gameVersion ?? CURRENT_GAME_VERSION;
  if (!hasGameVersion(gameVersion)) {
    throw new RouteError(400, "unknown_game_version", "No game data for the requested gameVersion");
  }
  const specName = specDisplayName(body.specId);
  if (classifySpecId(body.specId) !== "spec" || specName === undefined) {
    throw new RouteError(400, "unknown_spec", "specId is not a specialization id");
  }

  const resolver = createSpellResolver(gameVersion);
  const spells = spellsForSpec(body.specId, gameVersion);
  const draftContext: DraftContext = {
    specId: body.specId,
    specName,
    gameVersion,
    spells: new Map(spells.map((row) => [row.spellId, row])),
    resolver,
    ...(body.level === undefined ? {} : { level: body.level }),
    ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
  };
  const toolContext: ToolContext = {
    resolver,
    validation: {
      gameVersion,
      ...(body.level === undefined ? {} : { level: body.level }),
      ...(body.level === undefined
        ? {}
        : { knownSpells: resolver.knownAt(body.specId, body.level) }),
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
    },
    ...(body.level === undefined ? {} : { level: body.level }),
    specId: body.specId,
    draft: draftContext,
  };

  return {
    body,
    gameVersion,
    specName,
    draftContext,
    toolContext,
    spellTable: spellTableForPrompt(spells),
  };
}

/**
 * Build the draft route handler. `POST` in the route file is
 * `createDraftHandler()` with no deps; tests pass a replay transport, an
 * in-memory limiter, a capturing sink and a fixed clock.
 */
export function createDraftHandler(
  deps: AiRouteDeps = {},
): (request: Request) => Promise<NextResponse> {
  return createAiPipeline("draft", deps, async (context) => {
    const { body, gameVersion, specName, toolContext, spellTable } = resolveRequest(context.text);
    const existingTemplate = getTemplate(body.specId) !== undefined;

    const system = buildSystemPrompt({
      gameVersion,
      ...(body.level === undefined ? {} : { level: body.level }),
      specId: body.specId,
      specName,
      ...(body.clickRateMs === undefined ? {} : { clickRateMs: body.clickRateMs }),
    });
    const userText = draftUserMessage({
      specId: body.specId,
      specName,
      gameVersion,
      spellTable,
      existingTemplate,
      ...(body.notes === undefined ? {} : { notes: body.notes }),
    });

    // The last draft that parsed as data wins; a rejected call is counted but keeps the earlier one.
    const drafts: { last: Draft | null; attempts: number } = { last: null, attempts: 0 };

    const run = await runModel(context, {
      system,
      tools: [...READ_ONLY_TOOLS, PROPOSE_TEMPLATE_TOOL],
      userText,
      runTool: (name, input) => {
        const result = runTool(name, input, toolContext);
        if (result.draft !== undefined) {
          drafts.attempts += 1;
          if (result.draft.status !== "rejected" || drafts.last === null) {
            drafts.last = result.draft;
          }
        }
        return result.outcome;
      },
    });

    const usage = summariseUsage(run.usage);
    const draft = drafts.last;
    const flagged = findCombatStateClaims(
      [run.text, draft === null ? "" : draftText(draft)].join("\n"),
    );
    const response: DraftResponse = {
      kind: "draft",
      model: context.config.model,
      applied: false,
      specId: body.specId,
      gameVersion,
      existingTemplate,
      summary: run.text,
      draft,
      draftAttempts: drafts.attempts,
      honesty: { disclosure: HONESTY_DISCLOSURE, flagged },
      toolCalls: run.toolCalls,
      rounds: run.rounds,
      stopReason: run.stopReason,
      usage,
    };
    const outcome =
      run.stopReason === "round_cap"
        ? "round_cap"
        : draft === null
          ? "no_draft"
          : `draft_${draft.status}`;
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

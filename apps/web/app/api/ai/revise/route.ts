import { createReviseHandler } from "@/lib/ai/revise-handler";

/**
 * `POST /api/ai/revise` (M5-04): the feedback loop. The player sends the
 * stored sequence and a structured in-game report (level, the version used,
 * what happened, at which click or step); the server compiles that version
 * and walks it with `@gse/core`'s `simulate()` at the reported level; the
 * model gets the report and the trace and proposes a revision through
 * `propose_revision`. `lib/ai/revise.ts` runs the M5-02 proposal gate and
 * then refuses a revision that introduces `/castsequence` into a levelling
 * sequence or a combat-state claim into the sequence's text. The response is
 * a validated, verify-flagged proposal with what accepting would save; the
 * route applies nothing (`applied` is `false`), and accepting in the UI
 * writes a new immutable revision (`lib/workspace/accept-ai-revision.ts`).
 *
 * Body: `{ sequence, report: { level, versionKey?, observed, atClick?,
 * atStep?, spellId?, details? }, gameVersion?, specId?, clickRateMs?,
 * stubMacro? }`. Response: `ReviseResponse` in `lib/ai/revise-handler.ts`.
 *
 * Node runtime; not `force-static` (see the explain route).
 */
export const runtime = "nodejs";

export const POST = createReviseHandler();

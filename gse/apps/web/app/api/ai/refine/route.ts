import { createAiHandler } from "@/lib/ai/handler";

/**
 * `POST /api/ai/refine` (M5-02): the model proposes a revised sequence via
 * the `propose_revision` tool. Every proposal is parsed with `@gse/core`'s
 * schema, run through the validator and round-tripped through the codec
 * before it is returned as a `Proposal` the player accepts in the UI. The
 * route applies nothing: `applied` is `false` on every response.
 *
 * Body: `{ sequence, instruction, gameVersion?, level?, specId?,
 * clickRateMs?, stubMacro? }`. Response: `RefineResponse` in
 * `lib/ai/handler.ts`.
 *
 * Node runtime; not `force-static` (see the explain route).
 */
export const runtime = "nodejs";

export const POST = createAiHandler("refine");

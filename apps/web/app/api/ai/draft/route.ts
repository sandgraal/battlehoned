import { createDraftHandler } from "@/lib/ai/draft-handler";

/**
 * `POST /api/ai/draft` (M5-05): the model drafts a rotation template for a
 * spec with a citation per line. The route hands the model the spec's spell
 * table from `@gse/wow-data` (ids, names, learn levels) and the model orders
 * it through the `propose_template` tool. `lib/ai/draft.ts` grounds every id
 * and unlock in that data, refuses the draft if any line is not confirmed,
 * and validates the template with `ShippableTemplateSchema` and the M4-02
 * generator. The response is a verify-flagged draft for human review: no
 * template file is written, no export string is produced, nothing ships.
 *
 * Body: `{ specId, gameVersion?, level?, clickRateMs?, notes? }`. Response:
 * `DraftResponse` in `lib/ai/draft-handler.ts`.
 *
 * Node runtime: the logger and the codec use `node:crypto` / `node:zlib`.
 * No `force-static`: this route reads a body, so the GitHub Pages export
 * simply leaves it out (Next marks it dynamic and skips it under
 * `output: "export"`); it serves on Vercel.
 */
export const runtime = "nodejs";

export const POST = createDraftHandler();

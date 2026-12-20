import { createAiHandler } from "@/lib/ai/handler";

/**
 * `POST /api/ai/critique` (M5-03): critique a sequence against the `@gse/core`
 * rule catalogue. The route runs the validator, hands the model the findings
 * it raised (rule id, location, the catalogue's message and fix), and the
 * model explains why each matters and how to fix it through the
 * `report_critique` tool. `lib/ai/critique.ts` matches every entry against
 * the validator's own findings: the response never carries a rule the
 * validator did not raise. Advisory only — no `propose_revision` here; the
 * refine route is where a change becomes a proposal.
 *
 * Body: `{ sequence, gameVersion?, level?, specId?, clickRateMs?, stubMacro?,
 * question? }`. Response: `CritiqueResponse` in `lib/ai/handler.ts`.
 *
 * Node runtime: the logger and the codec use `node:crypto` / `node:zlib`.
 * No `force-static`: this route reads a body, so the GitHub Pages export
 * simply leaves it out (Next marks it dynamic and skips it under
 * `output: "export"`); it serves on Vercel.
 */
export const runtime = "nodejs";

export const POST = createAiHandler("critique");

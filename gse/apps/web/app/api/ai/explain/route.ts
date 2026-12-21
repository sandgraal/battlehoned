import { createAiHandler } from "@/lib/ai/handler";

/**
 * `POST /api/ai/explain` (M5-02): explain a sequence or wizard bundle to the
 * player in honest terms — what the button tries on each click, where it can
 * fail, and what GSE cannot do. The model reads the sequence and the
 * validator's report and may call the read-only tools in `lib/ai/tools.ts`;
 * its prose is returned as text with combat-state claims flagged beside it.
 *
 * Body: `{ sequence, gameVersion?, level?, specId?, clickRateMs?, stubMacro?,
 * guide?, question? }`. Response: `ExplainResponse` in `lib/ai/handler.ts`.
 *
 * Node runtime: the logger and the codec use `node:crypto` / `node:zlib`.
 * No `force-static`: this route reads a body, so the GitHub Pages export
 * simply leaves it out (Next marks it dynamic and skips it under
 * `output: "export"`); it serves on Vercel.
 */
export const runtime = "nodejs";

export const POST = createAiHandler("explain");

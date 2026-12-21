import { createLibraryHandler } from "@/lib/ai/library-handler";

/**
 * `POST /api/ai/library` (M5-06): import and critique a macro you already run.
 * The player sends a GSE `!GSE3!` export string and their level; the server
 * decodes it with `@gse/core` (refusing protected content and rejecting a
 * malformed string as data), validates it, walks its active version with
 * `compile()` + `simulate()` at that level, and the model writes a grounded
 * critique and, on request, proposes a validated revision through the M5-04
 * revise gate. The route applies nothing (`applied` is `false`); accepting a
 * proposal in the UI writes a new immutable revision
 * (`lib/workspace/accept-ai-revision.ts`).
 *
 * Body: `{ import, level, gameVersion?, specId?, clickRateMs?, stubMacro?,
 * question? }`. Response: `LibraryResponse` in `lib/ai/library-handler.ts`.
 *
 * Node runtime; not `force-static` (see the explain route): it reads a body,
 * so the static export leaves it out and it serves on Vercel.
 */
export const runtime = "nodejs";

export const POST = createLibraryHandler();

import { createCharacterImportHandler } from "@/lib/character/import-handler";

/**
 * `POST /api/character/import` (M7-02): the OPTIONAL wizard "import from
 * character" step. The browser POSTs `{ region, realm, name }`; this route
 * calls Blizzard server-side with the client-credentials secret (never exposed
 * to the browser — ADR-0007 and the ticket's hard constraint) and returns only
 * the level / class / spec the wizard pre-fills. A not-found character, an API
 * error, or an unconfigured deployment returns an honest, secret-free message
 * so the wizard is never blocked; the player can always fill it in manually.
 *
 * Node runtime: the `BlizzardClient` uses `Buffer` for the Basic-auth header.
 * No `force-static`: the route reads a body, so the GitHub Pages export
 * (`output: "export"`) simply leaves it out (Next marks it dynamic); it serves
 * on Vercel where the secret lives in the server environment.
 */
export const runtime = "nodejs";

export const POST = createCharacterImportHandler();

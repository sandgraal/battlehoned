/**
 * Client seam for the OPTIONAL "import from character" wizard step (M7-02).
 *
 * The Blizzard call is server-side: the client-credentials secret must never
 * reach the browser (ADR-0007, the ticket's hard constraint). So this module
 * holds only the *browser* half — it POSTs the region / realm / character name
 * to `/api/character/import` and reads back the mapped `CharacterPrefill`. It
 * pulls in no runtime Blizzard code and never touches the secret. The server
 * route (`app/api/character/import`) owns the API client and the secret;
 * `secret-boundary.test.ts` enforces that split.
 *
 * Nothing here is a source of truth for game data: the import only pre-fills
 * the wizard's class / spec / level fields and the character's talent-loadout
 * spell ids (M7-04), which the player then edits and generates from. The
 * loadout ids are a CONVENIENCE (ADR-0007) — the wizard uses them to know which
 * `/cast` lines are in range for this character; their names still resolve from
 * `@gse/wow-data`. Habits, click rate, AoE strategy and cooldown mode are never
 * imported — the player always chooses those.
 */

import type { BlizzardRegion } from "@gse/wow-data/blizzard";

/** The in-scope regions, for the region picker. `cn` is out of scope (ADR-0007). */
export const IMPORT_REGIONS: readonly BlizzardRegion[] = ["us", "eu", "kr", "tw"];

/** What the player types to name a character. */
export interface CharacterImportRequest {
  region: BlizzardRegion;
  realm: string;
  name: string;
}

/**
 * The wizard-ready result of an import: the class / spec / level the wizard
 * pre-fills. `classId` and `specId` are already mapped to `@gse/wow-data`'s
 * identity (GSE class id 1–13; Blizzard spec id), so the wizard's selects can
 * consume them directly. Only these three facts are imported.
 */
export interface CharacterPrefill {
  level: number;
  classId: number;
  specId: number;
  /** Blizzard's own class name, for the honest "imported from …" line. */
  className: string;
  /** Blizzard's own spec name. */
  specName: string;
  /**
   * The spell ids the character's active talent loadout grants (class + spec +
   * hero), from the Blizzard character-specializations endpoint (M7-04). The
   * wizard unions these into the known-spell set so the generated sequence and
   * the level-slider timeline reflect *this* character's talents, not just the
   * spec baseline. CONVENIENCE ONLY (ADR-0007): the ids' names still resolve
   * from `@gse/wow-data`. Absent or `[]` when no loadout was available — the
   * honest spec-baseline fallback. Never combat state — a talent only changes
   * which `/cast` lines are in range, never anything read mid-fight.
   */
  talentSpellIds?: readonly number[];
}

/** The success/failure envelope the route returns. Never carries a secret. */
export type CharacterImportResult =
  { ok: true; character: CharacterPrefill } | { ok: false; error: string };

/** The seam the wizard depends on; the default POSTs to the server route. */
export type ImportCharacter = (input: CharacterImportRequest) => Promise<CharacterPrefill>;

/** Raised when the import fails; its message is honest and secret-free, safe to show. */
export class CharacterImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CharacterImportError";
  }
}

const IMPORT_ROUTE = "/api/character/import";

/**
 * The default browser caller: POST to the server route, parse the JSON
 * envelope, and either return the prefill or throw a `CharacterImportError`
 * whose message is safe to show. A network failure is turned into an honest
 * message too, so the wizard is never blocked — the player can still fill it
 * in manually.
 */
export async function importCharacterFromBlizzard(
  input: CharacterImportRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<CharacterPrefill> {
  let response: Response;
  try {
    response = await fetchImpl(IMPORT_ROUTE, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
  } catch {
    throw new CharacterImportError(
      "Could not reach the import service. Fill the wizard in below instead.",
    );
  }

  let payload: CharacterImportResult;
  try {
    payload = (await response.json()) as CharacterImportResult;
  } catch {
    throw new CharacterImportError(
      "The import service returned something unexpected. Fill the wizard in below instead.",
    );
  }

  if (!response.ok || !payload || payload.ok !== true) {
    const message =
      payload && payload.ok === false && typeof payload.error === "string"
        ? payload.error
        : "The import did not work. Fill the wizard in below instead.";
    throw new CharacterImportError(message);
  }

  return payload.character;
}

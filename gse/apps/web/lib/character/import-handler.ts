/**
 * Server handler for `POST /api/character/import` (M7-02).
 *
 * The OPTIONAL "import from character" wizard step routes through here so the
 * client-credentials secret stays server-side (ADR-0007, the ticket's hard
 * constraint): the browser POSTs `{ region, realm, name }`, this handler calls
 * `@gse/wow-data/blizzard`'s `BlizzardClient` with the secret from
 * `loadBlizzardEnv`, maps the imported class/spec id to `@gse/wow-data`'s
 * identity table, and returns the level / class / spec plus the active talent
 * loadout's spell ids (M7-04) the wizard pre-fills. The loadout ids are a
 * CONVENIENCE (ADR-0007) — they seed the wizard's known-spell set; their names
 * still resolve from `@gse/wow-data`. Habits, click rate, AoE strategy and
 * cooldown mode are never imported — the player always chooses those.
 *
 * Honesty and resilience (ticket constraints):
 *  - the spec id is mapped through `@gse/wow-data` (`getSpec` / `getClass`) —
 *    no hardcoded spec table; a spec with no rotation template still fills the
 *    fields and the wizard falls through to its honest no-template path;
 *  - a not-found character, an API error, or an unconfigured deployment returns
 *    an honest, secret-free message so the wizard is never blocked;
 *  - the secret and the bearer token never appear in a response or a log — the
 *    `BlizzardClient` throws `BlizzardApiError` carrying only status + endpoint.
 *
 * The handler is a factory so tests inject a replay-backed client (no live
 * Blizzard call in tests/CI, ADR-0009) and a fake env.
 */

import {
  BlizzardApiError,
  type BlizzardClientOptions,
  BlizzardClient,
  type BlizzardRegion,
  type CharacterImport,
  type CharacterLoadout,
} from "@gse/wow-data/blizzard";
import { getClass, getSpec } from "@gse/wow-data";
import { z } from "zod";

import { loadBlizzardEnv } from "./env";

import type { CharacterImportResult, CharacterPrefill } from "@/lib/wizard/import-character";

/**
 * The account-independent client the handler needs. `importCharacter` is
 * required (level/spec/class); `importCharacterLoadout` is optional so a stub
 * client that omits it still type-checks — an absent loadout is the honest
 * spec-baseline fallback (M7-04), never a failure.
 */
export interface CharacterImportClient {
  importCharacter(realmSlug: string, characterName: string): Promise<CharacterImport>;
  importCharacterLoadout?(realmSlug: string, characterName: string): Promise<CharacterLoadout>;
}

export interface CharacterImportHandlerDeps {
  /** Env source; defaults to `process.env` via {@link loadBlizzardEnv}. */
  env?: Record<string, string | undefined>;
  /**
   * Build the Blizzard client for a region. Defaults to a real
   * {@link BlizzardClient} constructed from the secret. Tests inject a
   * replay-backed client so no live call is ever made.
   */
  makeClient?: (options: Pick<BlizzardClientOptions, "region">) => CharacterImportClient;
}

const requestSchema = z.object({
  region: z.enum(["us", "eu", "kr", "tw"]),
  realm: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(64),
});

function json(body: CharacterImportResult, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/**
 * Map a Blizzard character import to the wizard's `CharacterPrefill`. The
 * class/spec id come straight from `@gse/wow-data`'s identity table
 * (`getSpec`/`getClass`) — never a hardcoded map. A spec absent from our table
 * (a brand-new spec we have not transcribed yet) is not fatal: we still fill
 * the fields with the ids Blizzard returned, and the wizard shows the honest
 * no-template path from there.
 */
export function toPrefill(imported: CharacterImport, loadout?: CharacterLoadout): CharacterPrefill {
  const spec = getSpec(imported.spec.id);
  // Prefer our table's class for the spec (authoritative for the wizard's
  // class → spec grouping); fall back to Blizzard's class id, which shares the
  // 1–13 numbering GSE uses.
  const classId = spec?.classId ?? imported.class.id;
  const knownClass = getClass(classId);
  // Attach the active loadout's talent spell ids (M7-04). CONVENIENCE ONLY: the
  // ids seed the wizard's known-spell set; names still resolve from
  // `@gse/wow-data`. An absent loadout, or one for a different spec than the
  // active one, falls back to `[]` — the honest spec baseline.
  const talentSpellIds =
    loadout && (loadout.specId === imported.spec.id || loadout.specId === 0)
      ? [...loadout.talentSpellIds]
      : [];
  return {
    level: imported.level,
    classId,
    specId: imported.spec.id,
    className: knownClass?.name ?? imported.class.name,
    specName: spec?.name ?? imported.spec.name,
    talentSpellIds,
  };
}

function defaultMakeClient(secrets: {
  clientId: string;
  clientSecret: string;
}): (options: Pick<BlizzardClientOptions, "region">) => CharacterImportClient {
  return ({ region }) =>
    new BlizzardClient({
      clientId: secrets.clientId,
      clientSecret: secrets.clientSecret,
      region: region as BlizzardRegion,
    });
}

/**
 * Build the `POST` handler. Reads the body, calls Blizzard server-side, and
 * returns the mapped prefill or an honest, secret-free error.
 */
export function createCharacterImportHandler(
  deps: CharacterImportHandlerDeps = {},
): (request: Request) => Promise<Response> {
  return async function handleCharacterImport(request: Request): Promise<Response> {
    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return json({ ok: false, error: "The import request was not valid JSON." }, 400);
    }

    const parsed = requestSchema.safeParse(raw);
    if (!parsed.success) {
      return json(
        {
          ok: false,
          error: "Enter a region, a realm and a character name to import.",
        },
        400,
      );
    }
    const { region, realm, name } = parsed.data;

    const { config, secrets } = loadBlizzardEnv(deps.env);
    if (!config.configured && !deps.makeClient) {
      // No credentials configured: import is a convenience, not a dependency.
      return json(
        {
          ok: false,
          error:
            "Character import is not configured on this deployment. Fill the wizard in below instead.",
        },
        503,
      );
    }

    const makeClient =
      deps.makeClient ??
      defaultMakeClient({ clientId: secrets.clientId!, clientSecret: secrets.clientSecret! });

    let client: CharacterImportClient;
    try {
      client = makeClient({ region });
    } catch {
      // A misconfigured region/secret must not leak; treat as unavailable.
      return json(
        {
          ok: false,
          error: "Character import is unavailable right now. Fill the wizard in below instead.",
        },
        503,
      );
    }

    try {
      const imported = await client.importCharacter(realm, name);
      // The talent loadout is a convenience within the convenience (M7-04): if
      // fetching or parsing it fails, we still return level/class/spec and fall
      // back to the spec baseline — the loadout must never block the import.
      let loadout: CharacterLoadout | undefined;
      if (typeof client.importCharacterLoadout === "function") {
        try {
          loadout = await client.importCharacterLoadout(realm, name);
        } catch {
          loadout = undefined;
        }
      }
      return json({ ok: true, character: toPrefill(imported, loadout) }, 200);
    } catch (error) {
      if (error instanceof BlizzardApiError && error.status === 404) {
        return json(
          {
            ok: false,
            error:
              "We couldn’t find that character. Check the region, realm and name, or fill the wizard in below.",
          },
          404,
        );
      }
      // Any other failure (Blizzard error, malformed profile) — honest and
      // secret-free. `BlizzardApiError` carries only status + endpoint; a
      // validation error carries no secret. Never echo the caught message
      // verbatim in a way that could carry a token.
      return json(
        {
          ok: false,
          error:
            "Blizzard’s API could not return that character right now. Fill the wizard in below instead.",
        },
        502,
      );
    }
  };
}

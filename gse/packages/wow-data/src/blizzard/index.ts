/**
 * `@gse/wow-data/blizzard` — the Blizzard character-import CONVENIENCE client.
 *
 * Kept apart from the generated, DB2-derived game data in `@gse/wow-data`
 * (ADR-0007): this client only pre-fills the M4 wizard's level / spec / class
 * from a named character. It is never a source of truth for spells, unlock
 * levels or icons, and no M1–M6 feature imports it.
 */
export {
  BlizzardApiError,
  BlizzardClient,
  extractActiveLoadout,
  OAUTH_TOKEN_URL,
  type BlizzardClientOptions,
  type BlizzardRegion,
  type CharacterImport,
  type CharacterLoadout,
  type FetchLike,
} from "./client";

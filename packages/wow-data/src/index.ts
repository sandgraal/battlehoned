/**
 * `@gse/wow-data` — versioned World of Warcraft game data.
 *
 * Identity (classes and specs) is hand-maintained in `specs.ts` and mirrors
 * GSE. Everything else — spell names, icons, unlock levels — is generated per
 * `game_version` into `data/<game_version>/` by `scripts/build-from-wago.ts`
 * and is never hand-edited. A directory for an old patch is never deleted: a
 * revision built three patches ago still has to render.
 */
export * from "./specs";

/** The game version this build of the app treats as current. */
export const CURRENT_GAME_VERSION = "12.1.0";

export * from "./spell-resolver";

export * from "./icon-attribution";

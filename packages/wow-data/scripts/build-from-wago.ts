/**
 * Generate `data/<game_version>/` from wago.tools DB2 CSV exports.
 *
 * Stub. Implemented by M3-00 / M3-01; this file fixes the contract so the
 * package layout, the `pnpm --filter wow-data fetch` script and the data
 * README all exist from the scaffold onwards.
 *
 * ## What it will do
 *
 * 1. Download the named DB2 tables for one build into `.cache/<build>/`
 *    (gitignored). This is the **only** place in the repository that touches
 *    the network, and it never runs in CI or in a test: CI reads committed
 *    data only (`.claude/rules/game-data.md`).
 * 2. Join them into the five artefacts below and write them, sorted and
 *    stable, to `data/<game_version>/`.
 * 3. Print the wago.tools build string, which goes in the commit message.
 *
 * ## Tables
 *
 * | Table                  | Used for                                   |
 * | ---------------------- | ------------------------------------------ |
 * | `ChrClasses`           | class ids and names                        |
 * | `ChrSpecialization`    | spec ids, names, class, role               |
 * | `SkillLineAbility`     | which spells belong to a class             |
 * | `SpellLevels`          | the level a spell is learned at            |
 * | `SpecializationSpells` | which spells belong to a spec              |
 * | `SpellName`            | spell names                                |
 * | `SpellMisc`            | icon (`SpellIconFileDataID`)               |
 *
 * Derivation of "spells for spec S at level N": class spells from
 * `SkillLineAbility` joined to `SpellLevels` for the learn level, spec spells
 * from `SpecializationSpells`, names from `SpellName`, icons from `SpellMisc`.
 * **The exact column names are `verify` until M3-00** — see
 * `docs/DATA_SOURCES.md`.
 *
 * ## Output
 *
 * ```
 * data/<game_version>/classes.json      class id → name, slug
 * data/<game_version>/specs.json        spec id → class id, name, role
 * data/<game_version>/spells.json       spell id → name
 * data/<game_version>/spell-levels.json spell id → learn level, per class/spec
 * data/<game_version>/icons.json        spell id → icon file id
 * ```
 *
 * Icons store the file id only. Blizzard image assets are never committed
 * (licensing is a stop-and-ask in `AGENTS.md`); the CDN URL is built at render
 * time.
 *
 * ## Rules this script must keep
 *
 * - **Versioned, never overwritten.** A new patch is a new directory. An
 *   existing `data/<game_version>/` directory is never deleted or rewritten in
 *   place, because a revision built three patches ago still has to render.
 * - **Never hand-edit the output.** A wrong value is a bug in this script.
 * - `src/specs.ts` is *not* generated. It is the GSE spec → class table and is
 *   hand-maintained against `Statics.lua`.
 */

const NOT_IMPLEMENTED = [
  "packages/wow-data/scripts/build-from-wago.ts is a stub.",
  "The generator lands with M3-00 (schema + column verification) and M3-01",
  "(first generated data set). See docs/BACKLOG.md and docs/DATA_SOURCES.md.",
].join(" ");

export function buildFromWago(): never {
  throw new Error(NOT_IMPLEMENTED);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replaceAll("\\", "/"))) {
  console.error(NOT_IMPLEMENTED);
  process.exitCode = 1;
}

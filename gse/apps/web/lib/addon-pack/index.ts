/**
 * Addon-pack generator (M7-03): a distributable WoW addon that registers a
 * player's GSE creations into GSE on load, so they can install a pack instead
 * of pasting an `!GSE3!` string. The load mechanism and its GSE-source
 * citations live in `pack.ts`.
 */
export {
  AddonPackError,
  generateAddonPack,
  interfaceNumber,
  luaQuote,
  partitionPackable,
  sanitiseFolderName,
  type AddonPack,
  type GenerateAddonPackOptions,
  type PackCreation,
  type PackEntry,
  type PackRefusal,
  type RefusalReason,
} from "./pack";
export { packCreationsFromDatabase, packCreationsFromExport } from "./from-workspace";
export { createZip, crc32, type ZipEntry } from "./zip";

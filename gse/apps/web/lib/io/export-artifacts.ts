/**
 * Downloadable artifacts for the export panel (M9-03): a plain `!GSE3!` text
 * file and a GSE addon pack `.zip`, built from a successful {@link ExportSuccess}.
 *
 * Both go through `@gse/core` before they reach a download button:
 * - the file is the `!GSE3!` string `buildExport` already produced with
 *   `encode()` (never `!GSE3!+`, never a `Checksum`, never a legacy string);
 * - the pack is built by the existing {@link generateAddonPack}, which
 *   re-encodes each creation, round-trips it through `decode()` + `validate()`,
 *   and refuses protected or invalid content — so a pack never ships a macro
 *   GSE would reject.
 *
 * Pure: no DOM, no clipboard. The panel and its tests share these.
 */
import { generateAddonPack, sanitiseFolderName } from "@/lib/addon-pack";

import type { DownloadFile } from "./download";
import type { ExportSuccess } from "./export-gse";

/** File name for the plain `!GSE3!` text download, derived from the creation name. */
export function exportFileName(creationName: string): string {
  return `${sanitiseFolderName(creationName)}.gse.txt`;
}

/**
 * The plain-file artifact: the `!GSE3!` import string as a UTF-8 `.txt`. This is
 * the path for a string too long to paste in a Discord message.
 */
export function buildFileArtifact(creationName: string, outcome: ExportSuccess): DownloadFile {
  return {
    name: exportFileName(creationName),
    blob: new Blob([outcome.encoded], { type: "text/plain;charset=utf-8" }),
  };
}

/**
 * The addon-pack artifact: a one-creation GSE addon `.zip`. Delegates to the
 * built {@link generateAddonPack}; throws `AddonPackError` if the creation is
 * protected or invalid (the panel gates the button on a clean validation, so
 * this only fires on truly unpackable content).
 */
export function buildPackArtifact(creationName: string, outcome: ExportSuccess): DownloadFile {
  const pack = generateAddonPack([{ kind: outcome.kind, name: creationName, body: outcome.body }], {
    packName: creationName,
  });
  return {
    name: `${pack.folderName}.zip`,
    // `pack.zip` is a `Uint8Array`, a valid `BlobPart` at runtime; the cast
    // only satisfies the DOM lib's narrower `ArrayBufferView<ArrayBuffer>`.
    blob: new Blob([pack.zip as BlobPart], { type: "application/zip" }),
  };
}

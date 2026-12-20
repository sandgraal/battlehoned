/**
 * Addon-pack generator (M7-03): turn a player's creations into a distributable
 * WoW addon that registers their sequences, variables and macros into GSE on
 * load, so they can install a pack instead of pasting an `!GSE3!` string.
 *
 * ## The load mechanism, cited to the GSE source
 *
 * The pack is an ordinary WoW addon: a `.toc` that lists GSE as a dependency
 * and one `.lua` file. On load the Lua calls GSE's public registration API:
 *
 * ```lua
 * GSE.RegisterAddon(name, version, sequencenames, sequencetable)
 * ```
 *
 * This is the documented third-party contract surface. GSE removed its global
 * table and re-exposes exactly `RegisterAddon`, `GetSequenceNamesFromLibrary`
 * and `isEmpty` on `_G.GSE` **specifically so** "other addons … call
 * `GSE.RegisterAddon(...)` … to register their bundled sequence packs"
 * (**source** `GSE/API/Plugins.lua:188-219`, commit `942d1377`, 2026-09-12).
 * `RegisterAddon` stores the pack and, on first load or a version change, calls
 * `GSE.LoadPluginSequences(sequencetable)` (**source** `Plugins.lua:25-59`),
 * which imports every entry via `GSE.ImportSerialisedSequence(seq, false)`
 * (**source** `Plugins.lua:64-69`). `ImportSerialisedSequence` decodes an
 * `!GSE3!` string and routes it by shape: a Variable export (`objectType =
 * "VARIABLE"`), a Macro export (`objectType = "MACRO"`), a `COLLECTION`
 * payload, or a bare Sequence (**source** `GSE_Utils/Utils.lua:501-730`). So a
 * single `sequencetable` of `!GSE3!` strings carries all four kinds `@gse/core`
 * emits. `## Dependencies: GSE` in the `.toc` guarantees GSE — and therefore
 * `_G.GSE.RegisterAddon` — is loaded before the pack's Lua runs.
 *
 * ## Invariants (AGENTS.md)
 *
 * - **Only non-protected `!GSE3!` content.** Every string is produced by
 *   `@gse/core`'s `encode()`, which emits `!GSE3!` (never `!GSE3!+`), never a
 *   `Checksum` and never a legacy string, and throws `ProtectedContentError`
 *   for a `!GSE3!+` string or a Lua-truthy `noExport` anywhere. A protected
 *   creation is therefore refused from the pack, loudly, naming it.
 * - **Every embedded string decodes and validates.** The generator round-trips
 *   each string through `decode()` and `validate()`; a creation with any
 *   error-severity finding is refused so a pack never ships a macro GSE would
 *   reject.
 * - **No combat-state claims.** The generated header and `.toc` notes say GSE
 *   plays a fixed click sequence; they never imply reactivity.
 */
import {
  ProtectedContentError,
  decode,
  encode,
  validate,
  type GseObject,
  type GseObjectKind,
  type ValidationReport,
  type Version,
} from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";

import { createZip, type ZipEntry } from "./zip";

/** One creation to place in the pack: its kind, display name and decoded body. */
export interface PackCreation {
  kind: GseObjectKind;
  name: string;
  body: GseObject;
}

export interface GenerateAddonPackOptions {
  /** The player-facing pack name; also the addon folder and file stem (sanitised). */
  packName: string;
  /** Pack version string for the `.toc` and `RegisterAddon` (default `"1.0.0"`). */
  version?: string;
  /** `.toc` Author field (default `"GSE-Architect"`). */
  author?: string;
  /** Game version the pack targets; sets the `.toc` Interface (default current). */
  gameVersion?: string;
}

/** Why a single creation could not be packed. */
export type RefusalReason = "protected" | "invalid" | "encode-failed";

export interface PackRefusal {
  name: string;
  kind: GseObjectKind;
  reason: RefusalReason;
  message: string;
}

/** One creation that made it into the pack. */
export interface PackEntry {
  name: string;
  kind: GseObjectKind;
  /** The `!GSE3!` string embedded in the Lua. Never `!GSE3!+`. */
  encoded: string;
  report: ValidationReport;
}

export interface AddonPack {
  /** Sanitised addon folder name (also the `.toc`/`.lua` stem). */
  folderName: string;
  /** Path of the `.toc` inside the zip, e.g. `MyPack/MyPack.toc`. */
  tocPath: string;
  /** Path of the registration Lua inside the zip, e.g. `MyPack/MyPack.lua`. */
  luaPath: string;
  tocText: string;
  luaText: string;
  /** Every file in the pack, in archive order. */
  files: ZipEntry[];
  /** The packaged `.zip` bytes, ready to download. */
  zip: Uint8Array;
  /** The creations embedded, in order. */
  entries: PackEntry[];
}

/**
 * Thrown when a pack cannot be generated: no packable creations, or (in strict
 * mode) a creation that is protected or invalid. `refusals` names each rejected
 * creation and why.
 */
export class AddonPackError extends Error {
  readonly refusals: readonly PackRefusal[];
  constructor(message: string, refusals: readonly PackRefusal[]) {
    super(message);
    this.name = "AddonPackError";
    this.refusals = refusals;
  }
}

/** An Embed resolves to an empty version so validation never throws on one. */
function resolveEmbedAsEmpty(): Version {
  return { Actions: [] };
}

/**
 * Classify one creation: encode it (which refuses protected content) and
 * validate the result. Returns the packable entry or the reason it was refused.
 */
function classify(
  creation: PackCreation,
  gameVersion: string,
): { entry: PackEntry } | { refusal: PackRefusal } {
  let encoded: string;
  try {
    encoded = encode(creation.kind, creation.body);
  } catch (cause) {
    if (cause instanceof ProtectedContentError) {
      return {
        refusal: {
          name: creation.name,
          kind: creation.kind,
          reason: "protected",
          message: `"${creation.name}" is protected content and cannot go in a pack: ${cause.message}`,
        },
      };
    }
    return {
      refusal: {
        name: creation.name,
        kind: creation.kind,
        reason: "encode-failed",
        message: `"${creation.name}" could not be encoded: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      },
    };
  }

  // The embedded string must decode and validate — a pack never ships a macro
  // GSE would reject. Validate the decoded body (unknown keys preserved).
  let report: ValidationReport;
  try {
    const decoded = decode(encoded);
    report = validate(decoded.value, {
      gameVersion,
      source: "editor",
      resolveEmbed: resolveEmbedAsEmpty,
    });
  } catch (cause) {
    return {
      refusal: {
        name: creation.name,
        kind: creation.kind,
        reason: "invalid",
        message: `"${creation.name}" could not be validated for a pack: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      },
    };
  }

  if (report.errors.length > 0) {
    return {
      refusal: {
        name: creation.name,
        kind: creation.kind,
        reason: "invalid",
        message: `"${creation.name}" has ${report.errors.length} validation error(s) and cannot go in a pack: ${report.errors
          .map((e) => e.ruleId)
          .join(", ")}`,
      },
    };
  }

  return { entry: { name: creation.name, kind: creation.kind, encoded, report } };
}

/**
 * Split creations into those that can be packed and those refused, without
 * throwing. The UI uses this to show which creations are excluded and why
 * before it offers the download.
 */
export function partitionPackable(
  creations: readonly PackCreation[],
  gameVersion: string = CURRENT_GAME_VERSION,
): { packable: PackEntry[]; refused: PackRefusal[] } {
  const packable: PackEntry[] = [];
  const refused: PackRefusal[] = [];
  for (const creation of creations) {
    const result = classify(creation, gameVersion);
    if ("entry" in result) packable.push(result.entry);
    else refused.push(result.refusal);
  }
  return { packable, refused };
}

/**
 * Generate the addon-pack. **Strict**: throws {@link AddonPackError} if any
 * creation is protected or invalid, so a caller that wants the whole workspace
 * packed never silently loses one. Use {@link partitionPackable} first to pack
 * only the acceptable subset.
 */
export function generateAddonPack(
  creations: readonly PackCreation[],
  options: GenerateAddonPackOptions,
): AddonPack {
  const gameVersion = options.gameVersion ?? CURRENT_GAME_VERSION;
  const { packable, refused } = partitionPackable(creations, gameVersion);

  if (refused.length > 0) {
    throw new AddonPackError(
      `Refused ${refused.length} creation(s) from the pack: ${refused
        .map((r) => `${r.name} (${r.reason})`)
        .join("; ")}`,
      refused,
    );
  }
  if (packable.length === 0) {
    throw new AddonPackError("No creations to pack.", []);
  }

  const folderName = sanitiseFolderName(options.packName);
  const version = options.version ?? "1.0.0";
  const author = options.author ?? "GSE-Architect";
  const tocText = buildToc({
    folderName,
    title: options.packName,
    version,
    author,
    gameVersion,
    entryCount: packable.length,
  });
  const luaText = buildLua({
    folderName,
    packName: options.packName,
    version,
    gameVersion,
    entries: packable,
  });

  const encoder = new TextEncoder();
  const tocPath = `${folderName}/${folderName}.toc`;
  const luaPath = `${folderName}/${folderName}.lua`;
  const files: ZipEntry[] = [
    { path: tocPath, bytes: encoder.encode(tocText) },
    { path: luaPath, bytes: encoder.encode(luaText) },
  ];

  return {
    folderName,
    tocPath,
    luaPath,
    tocText,
    luaText,
    files,
    zip: createZip(files),
    entries: packable,
  };
}

/**
 * A WoW addon folder must be a safe directory name. Keep ASCII letters,
 * digits and underscores; fold everything else to `_`; collapse runs and trim.
 * Falls back to `GSE_Pack` for an empty result.
 */
export function sanitiseFolderName(name: string): string {
  const cleaned = name
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_{2,}/g, "_");
  return cleaned.length > 0 ? cleaned : "GSE_Pack";
}

/**
 * WoW `.toc` Interface number from a `major.minor.patch` game version:
 * `12.1.0` → `120100` (major, then minor and patch each two digits). Matches
 * the retail value in GSE's own `GSE.toc` (**source** `GSE/GSE.toc:1`).
 */
export function interfaceNumber(gameVersion: string): number {
  const parts = gameVersion.split(".").map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const major = parts[0] ?? 0;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  return major * 10000 + minor * 100 + patch;
}

interface TocParams {
  folderName: string;
  title: string;
  version: string;
  author: string;
  gameVersion: string;
  entryCount: number;
}

function buildToc(p: TocParams): string {
  // `##` directives are single-line; strip any newline a name could carry.
  const title = oneLine(p.title);
  const author = oneLine(p.author);
  const version = oneLine(p.version);
  return [
    `## Interface: ${interfaceNumber(p.gameVersion)}`,
    `## Title: ${title}`,
    `## Notes: ${p.entryCount} GSE creation(s) generated by GSE-Architect. GSE plays a fixed click sequence; it cannot read combat state.`,
    `## Author: ${author}`,
    `## Version: ${version}`,
    "## Dependencies: GSE",
    "## X-Generated-By: GSE-Architect",
    "",
    `${p.folderName}.lua`,
    "",
  ].join("\n");
}

interface LuaParams {
  folderName: string;
  packName: string;
  version: string;
  gameVersion: string;
  entries: readonly PackEntry[];
}

function buildLua(p: LuaParams): string {
  const names = p.entries.map((e) => `    ${luaQuote(e.name)},`).join("\n");
  const strings = p.entries.map((e) => `    ${luaQuote(e.encoded)},`).join("\n");
  return `-- ${p.packName}
-- Generated by GSE-Architect for World of Warcraft ${p.gameVersion}.
-- Registers ${p.entries.length} GSE creation(s) into GSE on load via the
-- public GSE.RegisterAddon API (GSE/API/Plugins.lua). GSE plays a fixed click
-- sequence; it does not read buffs, cooldowns, resources or health in combat.
--
-- Install: drop the ${p.folderName} folder into World of Warcraft's
-- Interface/AddOns directory, next to GSE, then /reload.

local GSE = _G.GSE
if not GSE or not GSE.RegisterAddon then
    print("|cff00ccff${luaBareString(p.packName)}:|r This pack requires the GSE addon (version 3 or later). Install GSE, then /reload.")
    return
end

local sequenceNames = {
${names}
}

-- Each entry is a self-contained !GSE3! export (never !GSE3!+, no Checksum).
-- GSE.RegisterAddon imports them on first load and on a version change.
local sequences = {
${strings}
}

GSE.RegisterAddon(${luaQuote(p.packName)}, ${luaQuote(p.version)}, sequenceNames, sequences)
`;
}

/** Collapse any CR/LF/tab to a single space for a `##`/print context. */
function oneLine(value: string): string {
  return value.replace(/[\r\n\t]+/g, " ").trim();
}

/**
 * A safe Lua double-quoted string literal for arbitrary text. Names come from
 * the store, which can hold anything a player, an import or the AI produced, so
 * every metacharacter is escaped; control bytes become `\ddd` decimal escapes.
 */
export function luaQuote(value: string): string {
  let out = '"';
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === "\\") out += "\\\\";
    else if (ch === '"') out += '\\"';
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (ch === "\t") out += "\\t";
    else if (code < 0x20 || code === 0x7f) out += `\\${code}`;
    else out += ch;
  }
  return out + '"';
}

/** Escape text for embedding inside an already-quoted Lua string (the print line). */
function luaBareString(value: string): string {
  return oneLine(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

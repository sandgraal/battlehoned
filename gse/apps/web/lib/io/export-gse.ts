/**
 * The export panel's encode + gate step (M2-04): a stored creation's body →
 * the `!GSE3!` string, its validation report, its length against Discord's
 * limits, and a human-readable wrapper + activation guide. Pure; no React, no
 * clipboard — the panel and its tests share it.
 *
 * Hard invariants (AGENTS.md), all enforced by `@gse/core`, asserted here:
 * - **Only `!GSE3!` out.** `encode()` never emits `!GSE3!+` (a DRM envelope),
 *   never a `Checksum` (it is dropped), never a legacy string. Nothing in this
 *   module builds a string itself.
 * - **The gate is the validator.** `blocked` is `true` while the model has any
 *   `error`-severity finding; the panel disables copy on it so a player can
 *   never copy a macro GSE will reject. Warnings never block.
 * - **Length is shown, not enforced.** The `!GSE3!` string is reported against
 *   Discord's 2000 / 4000-character limits; going over is a warning with the
 *   addon-pack path, never a silent truncation.
 * - **No combat-state claims.** The wrapper says GSE plays a fixed click
 *   sequence and cannot read combat state; it never implies reactivity.
 */
import {
  DISCORD_MESSAGE_LIMIT,
  DISCORD_NITRO_MESSAGE_LIMIT,
  encode,
  kindOf,
  validate,
  type GseObject,
  type GseObjectKind,
  type ValidationReport,
  type Version,
} from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";

import { KIND_META } from "@/lib/workspace/kinds";

export interface DiscordLength {
  /** The `!GSE3!` string length, in characters. */
  length: number;
  limit: number;
  nitroLimit: number;
  /** Over 2000: needs Nitro or the addon-pack path to paste in one Discord message. */
  overLimit: boolean;
  /** Over 4000: too long even for a Nitro message. */
  overNitro: boolean;
}

export interface ExportSuccess {
  ok: true;
  /** The creation's GSE kind, as classified by `@gse/core`. */
  kind: GseObjectKind;
  /** The decoded body, re-emitted (via `@gse/core`) for the file and addon-pack paths. */
  body: GseObject;
  /** The `!GSE3!` import string. Always decodes and, when `!blocked`, validates. */
  encoded: string;
  report: ValidationReport;
  /** `true` while any error-severity finding exists — copy must stay disabled. */
  blocked: boolean;
  discord: DiscordLength;
  /** Human-readable lines describing the export, shown wrapped around the string. */
  wrapper: string[];
  /** Step-by-step guide to importing the string into GSE in the game. */
  activationSteps: string[];
}

export interface ExportFailure {
  ok: false;
  message: string;
}

export type ExportOutcome = ExportSuccess | ExportFailure;

/** An Embed resolves to an empty version so validation never throws on one. */
function resolveEmbedAsEmpty(): Version {
  return { Actions: [] };
}

function displayName(body: GseObject): string {
  const record = body as Record<string, unknown>;
  const metadata = record["MetaData"];
  if (
    typeof metadata === "object" &&
    metadata !== null &&
    typeof (metadata as Record<string, unknown>)["Name"] === "string"
  ) {
    const name = (metadata as Record<string, unknown>)["Name"] as string;
    if (name.trim()) return name.trim();
  }
  if (typeof record["name"] === "string" && record["name"].trim()) {
    return (record["name"] as string).trim();
  }
  return "Untitled";
}

/**
 * Human-readable wrapper lines. Not the machine string — a short, honest
 * description a player reads before importing. It never claims GSE reacts to
 * combat state.
 */
function buildWrapper(kind: string, name: string, blocked: boolean): string[] {
  const kindLabel = KIND_META[kind as keyof typeof KIND_META]?.singular ?? kind;
  const lines = [
    `${name} — a GSE ${kindLabel.toLowerCase()}`,
    `Built with GSE-Architect for World of Warcraft ${CURRENT_GAME_VERSION}.`,
    "GSE plays a fixed sequence of clicks; it cannot read buffs, cooldowns, resources or health.",
  ];
  if (blocked) {
    lines.push("This export has validation errors — fix them before you import it in game.");
  }
  return lines;
}

/** How to get the string into GSE, in the game. */
function buildActivationSteps(): string[] {
  return [
    "Copy the import string above.",
    "In World of Warcraft, open GSE (type /gse).",
    'Click "Import" and paste the string.',
    'Click "Import" again to save it, then drag its icon to an action bar.',
    "Press the button repeatedly — each press fires the next step; it does not react to combat.",
  ];
}

/**
 * Encode `body` to `!GSE3!` and gather everything the panel shows. `encode()`
 * throws only for content we may not emit (protected `!GSE3!+`, a Lua-truthy
 * `noExport`) or a body that fails its schema; those become an `ExportFailure`
 * rather than a thrown error, so the panel can explain instead of crashing.
 */
export function buildExport(body: GseObject): ExportOutcome {
  let kind: ReturnType<typeof kindOf>;
  let encoded: string;
  try {
    kind = kindOf(body);
    encoded = encode(kind, body);
  } catch (cause) {
    return {
      ok: false,
      message:
        cause instanceof Error
          ? `This creation cannot be exported: ${cause.message}`
          : "This creation cannot be exported.",
    };
  }

  let report: ValidationReport;
  try {
    report = validate(body, {
      gameVersion: CURRENT_GAME_VERSION,
      source: "editor",
      resolveEmbed: resolveEmbedAsEmpty,
    });
  } catch (cause) {
    return {
      ok: false,
      message:
        cause instanceof Error
          ? `This creation cannot be validated for export: ${cause.message}`
          : "This creation cannot be validated for export.",
    };
  }

  const blocked = report.errors.length > 0;
  const length = encoded.length;

  return {
    ok: true,
    kind,
    body,
    encoded,
    report,
    blocked,
    discord: {
      length,
      limit: DISCORD_MESSAGE_LIMIT,
      nitroLimit: DISCORD_NITRO_MESSAGE_LIMIT,
      overLimit: length > DISCORD_MESSAGE_LIMIT,
      overNitro: length > DISCORD_NITRO_MESSAGE_LIMIT,
    },
    wrapper: buildWrapper(kind, displayName(body), blocked),
    activationSteps: buildActivationSteps(),
  };
}

/** Total compiled steps across every version in the report (0 for a non-sequence). */
export function totalStepCount(report: ValidationReport): number {
  return Object.values(report.stepCount).reduce((sum, n) => sum + n, 0);
}

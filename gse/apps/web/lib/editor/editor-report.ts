/**
 * The editor's live validation + step-count read (M2-03).
 *
 * Every number the editor shows — the compiled step count, each block's macro
 * length, the `E_…` / `W_…` findings — comes from `@gse/core`, never from a
 * hand-rolled counter (AGENTS.md, ".claude/rules/web.md"): `validate()` runs the
 * M1-06 rule catalogue and folds in `compileVersion()`'s per-version
 * `stepCount`, `blockLengths` and compile-time findings. The editor only slices
 * that report by version key and block path.
 *
 * The compiler cannot expand an `Embed` into a sequence it cannot see, and a
 * single-sequence editor has no siblings to resolve one against. So embeds are
 * resolved to an empty version here: they never throw and contribute no steps,
 * and the editor says so next to an Embed block rather than pretending to count
 * it. Cross-sequence embed expansion is a Collection concern, left as a seam.
 */
import { validate, type Finding, type ValidationReport, type Version } from "@gse/core";
import type { GseObject } from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";

import { GSE_STEP_LIMIT, GSE_BLOCK_CHAR_LIMIT } from "./limits";

export interface EditorReport {
  /** The `@gse/core` report, or `undefined` when validation threw. */
  report: ValidationReport | undefined;
  /** A human message when validation could not run at all (never expected in normal editing). */
  error: string | undefined;
}

/** An Embed resolves to an empty version: no steps, no throw, honestly not expanded. */
function resolveEmbedAsEmpty(): Version {
  return { Actions: [] };
}

/** Run the validator over the working model. Never throws; a failure is reported as `error`. */
export function buildEditorReport(model: GseObject): EditorReport {
  try {
    const report = validate(model, {
      gameVersion: CURRENT_GAME_VERSION,
      source: "editor",
      resolveEmbed: resolveEmbedAsEmpty,
    });
    return { report, error: undefined };
  } catch (cause) {
    return {
      report: undefined,
      error: cause instanceof Error ? cause.message : "The sequence could not be compiled.",
    };
  }
}

/** The compiled step count for a version, or `undefined` if unknown. */
export function stepCountForVersion(
  report: ValidationReport | undefined,
  key: number,
): number | undefined {
  return report?.stepCount[String(key)];
}

/** `true` when a version compiles past GSE's 255-step limit. */
export function overStepLimit(count: number | undefined): boolean {
  return count !== undefined && count > GSE_STEP_LIMIT;
}

/** Per-block compiled macro lengths for a version, keyed by dotted block path. */
export function blockLengthsForVersion(
  report: ValidationReport | undefined,
  key: number,
): Record<string, number> {
  return report?.blockLengths[String(key)] ?? {};
}

/** `true` when a block's compiled macro text is over WoW's 255-character limit. */
export function overBlockLimit(length: number | undefined): boolean {
  return length !== undefined && length > GSE_BLOCK_CHAR_LIMIT;
}

/** All findings (errors then warnings) that belong to one block in one version. */
export function findingsForBlock(
  report: ValidationReport | undefined,
  key: number,
  blockPath: string,
): Finding[] {
  if (!report) return [];
  const match = (f: Finding) => f.versionKey === key && f.blockPath === blockPath;
  return [...report.errors.filter(match), ...report.warnings.filter(match)];
}

/** Version-level findings (no block path) for one version. */
export function findingsForVersion(report: ValidationReport | undefined, key: number): Finding[] {
  if (!report) return [];
  const match = (f: Finding) => f.versionKey === key && f.blockPath === undefined;
  return [...report.errors.filter(match), ...report.warnings.filter(match)];
}

/** Sequence-level findings (no version key, no block path) — e.g. export-length warnings. */
export function sequenceFindings(report: ValidationReport | undefined): Finding[] {
  if (!report) return [];
  const match = (f: Finding) => f.versionKey === undefined;
  return [...report.errors.filter(match), ...report.warnings.filter(match)];
}

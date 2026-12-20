/**
 * The import box's decode step (M2-04): any supported format in → the decoded
 * `@gse/core` model, its kind and a display name, or a clearly-categorised
 * failure. No storage, no React — a pure function the box and its tests share.
 *
 * Import is UNTRUSTED INPUT (AGENTS.md): the string is parsed as data by
 * `@gse/core`, never `eval`'d, never fetched, never written to a path. Every
 * supported format decodes here — a `!GSE3!` sequence, collection, variable or
 * macro, and a legacy pre-3.2.28 string (no prefix) — and every unrecognised
 * key the model carries is preserved by `decode()`, so re-export is lossless.
 *
 * A string the decoder rejects, or one carrying an unrecognised `!GSE…!`
 * prefix, is a STOP-AND-ASK: it is surfaced with `needsAttention` so the box
 * can tell the player "this came out of the game but we could not read it" and
 * ask them to report it, rather than silently dropping or "fixing" it
 * (docs/GSE_FORMAT.md §9; the constitution's "Stop and ask").
 */
import {
  decode,
  MalformedExportError,
  ProtectedContentError,
  SizeLimitError,
  UnknownPrefixError,
  type Finding,
  type GseObject,
  type GseObjectKind,
} from "@gse/core";

import { KIND_META } from "@/lib/workspace/kinds";

/** Why a paste could not be imported. Drives the message and whether we escalate. */
export type ImportFailureCategory =
  "empty" | "unknown-prefix" | "protected" | "too-large" | "malformed";

export interface ImportSuccess {
  ok: true;
  kind: GseObjectKind;
  /** A display name derived from the model, always non-empty. */
  name: string;
  /** The decoded model, every unknown key preserved for lossless re-export. */
  body: GseObject;
  /** Decode-time findings (e.g. ADR-0011 `W_PROTO_KEY_DROPPED`), never dropped. */
  findings: readonly Finding[];
}

export interface ImportFailure {
  ok: false;
  category: ImportFailureCategory;
  message: string;
  /**
   * `true` when the input looks like it came from the game but we could not
   * read it — an unrecognised `!GSE…!` prefix or a decoder rejection. The box
   * surfaces these as "please report", the constitution's stop-and-ask.
   */
  needsAttention: boolean;
}

export type ImportOutcome = ImportSuccess | ImportFailure;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A human name for an imported model. A sequence and a collection member carry
 * it in `MetaData.Name`; a standalone Variable or Macro carries `name`. When
 * none is set we fall back to the kind label so the tree row is never blank.
 */
export function nameForImport(kind: GseObjectKind, body: GseObject): string {
  const record = body as Record<string, unknown>;
  const metadata = record["MetaData"];
  if (isRecord(metadata) && typeof metadata["Name"] === "string" && metadata["Name"].trim()) {
    return metadata["Name"].trim();
  }
  if (typeof record["name"] === "string" && record["name"].trim()) {
    return record["name"].trim();
  }
  return `Imported ${KIND_META[kind].singular.toLowerCase()}`;
}

/**
 * Decode a pasted export string. Never throws: every `@gse/core` decode error
 * is mapped to a categorised `ImportFailure`. A successful decode returns the
 * model, its kind, a display name and the decode findings.
 */
export function analyzeImport(raw: string): ImportOutcome {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      category: "empty",
      message: "Paste a GSE export string first.",
      needsAttention: false,
    };
  }

  try {
    const decoded = decode(trimmed);
    return {
      ok: true,
      kind: decoded.kind,
      name: nameForImport(decoded.kind, decoded.value),
      body: decoded.value,
      findings: decoded.findings,
    };
  } catch (cause) {
    return toFailure(cause);
  }
}

function toFailure(cause: unknown): ImportFailure {
  if (cause instanceof UnknownPrefixError) {
    return {
      ok: false,
      category: "unknown-prefix",
      message: `This string starts with "${cause.prefix}", a GSE prefix this tool does not recognise. We will not guess at it. If it came out of the game, please report it so we can add support — your string is untouched.`,
      needsAttention: true,
    };
  }
  if (cause instanceof ProtectedContentError) {
    return {
      ok: false,
      category: "protected",
      message:
        "This is a protected (!GSE3!+) export. Protected content is never decoded, stored or re-exported — ask its author for an unprotected export.",
      needsAttention: false,
    };
  }
  if (cause instanceof SizeLimitError) {
    return {
      ok: false,
      category: "too-large",
      message:
        "This string is larger than GSE exports can be. Double-check you pasted a single export and nothing more.",
      needsAttention: false,
    };
  }
  if (cause instanceof MalformedExportError) {
    return {
      ok: false,
      category: "malformed",
      message: `We could not read this as a GSE export: ${cause.message} If you pasted a real in-game export, please report it — we do not silently drop or "fix" a string.`,
      needsAttention: true,
    };
  }
  // Any other decode error (a codec subclass, e.g. depth/item caps): surface it,
  // do not swallow it. A real export that trips this is worth reporting.
  const message = cause instanceof Error ? cause.message : "Unknown error.";
  return {
    ok: false,
    category: "malformed",
    message: `We could not read this as a GSE export: ${message} If you pasted a real in-game export, please report it.`,
    needsAttention: true,
  };
}

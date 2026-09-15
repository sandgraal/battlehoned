/**
 * Local-first store — record types (M2-01).
 *
 * These mirror the domain model in `docs/IMPLEMENTATION_PLAN.md` §5 and the
 * Dexie tables in §9. Three hard invariants shape them:
 *
 * - **Revisions are immutable.** A save is a new `RevisionRecord` row; there is
 *   no update path. History, diffing and the AI feedback loop depend on it.
 * - **Game data is versioned.** Every revision records the `gameVersion` it was
 *   built against so a revision authored three patches ago still renders.
 * - **Unknown fields are preserved.** `RevisionRecord.body` is the decoded
 *   `@gse/core` model with every unrecognised key intact; the store never
 *   reshapes it.
 *
 * A `RevisionRecord` is content-addressed by `contentHash` — the SHA-256 of the
 * canonical CBOR of `body`, computed by `@gse/core`'s `contentHash`, never
 * recomputed here. Two saves with the same meaning share a hash and dedupe on
 * the unique `[creationId+contentHash]` index (§9).
 */
import type { GseObject, GseObjectKind } from "@gse/core";

/**
 * The decoded GSE model stored as a revision's `body`: a sequence, collection,
 * variable or macro, with every unknown key preserved. A store-local alias for
 * `@gse/core`'s `GseObject` so call sites read as store code.
 */
export type GseBody = GseObject;

/** A creation is one of the four things a `!GSE3!` string can carry. */
export type CreationKind = GseObjectKind;

/** Where a revision came from (§5). Never combat state — GSE cannot read it. */
export type RevisionSource = "editor" | "wizard" | "ai" | "import";

/** A local workspace, or one later claimed by an account (cloud sync is M6). */
export type WorkspaceKind = "local" | "claimed";

export interface WorkspaceRecord {
  id: string;
  kind: WorkspaceKind;
  /** ISO-8601 UTC timestamp. */
  createdAt: string;
}

export interface CreationRecord {
  id: string;
  workspaceId: string;
  kind: CreationKind;
  name: string;
  /** The id of the newest revision, or `null` before the first save. */
  latestRevisionId: string | null;
  /**
   * Soft delete: an ISO-8601 timestamp once the creation is trashed, else
   * `null`. The row and its revisions are kept so the delete can be undone and
   * history survives.
   */
  deletedAt: string | null;
}

export interface RevisionRecord {
  id: string;
  creationId: string;
  /** The revision this one was saved from, or `null` for the first. */
  parentRevisionId: string | null;
  /** SHA-256 of the canonical CBOR of `body` (`@gse/core` `contentHash`). */
  contentHash: string;
  /** The decoded GSE model, unknown keys included. Never mutated in place. */
  body: GseBody;
  /** The `@gse/wow-data` game version this revision was built against. */
  gameVersion: string;
  /** The `GSEVersion` the codec would emit for this body (e.g. 3300). */
  gseVersionEmitted: number;
  /** A free-text note the author attached to this save. */
  note: string;
  source: RevisionSource;
  /** ISO-8601 UTC timestamp. */
  createdAt: string;
}

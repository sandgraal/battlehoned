/**
 * `saveRevision` — the one write path for revisions (M2-01).
 *
 * A save is a new immutable row (`docs/IMPLEMENTATION_PLAN.md` §5), addressed by
 * the `@gse/core` `contentHash` of its body. Two invariants meet here:
 *
 * - **Immutable, content-addressed.** The identity is the SHA-256 of the
 *   canonical CBOR of `body`, computed by `@gse/core` — never reimplemented and
 *   never recomputed differently here.
 * - **Deduplicated by `[creationId+contentHash]`.** Saving content identical to
 *   an existing revision *of the same creation* returns that revision instead of
 *   writing a duplicate row; `latestRevisionId` and the parent chain are left
 *   as they are. This is the unique compound index in `db.ts` (§9).
 *
 * A genuinely new save links to the creation's current `latestRevisionId` as its
 * `parentRevisionId` (unless the caller pins a different parent) and then
 * advances `latestRevisionId`, so history is a walkable chain.
 */
import { contentHash } from "@gse/core";

import type { WorkspaceDatabase } from "./db";
import { newId, nowIso } from "./ids";
import type { GseBody, RevisionRecord, RevisionSource } from "./types";

export interface SaveRevisionInput {
  creationId: string;
  /** The decoded GSE model to store, unknown keys included. */
  body: GseBody;
  gameVersion: string;
  gseVersionEmitted: number;
  source: RevisionSource;
  note?: string;
  /**
   * Override the parent. Defaults to the creation's current
   * `latestRevisionId`, which is the normal "save on top of what I had" case.
   */
  parentRevisionId?: string | null;
}

export interface SaveRevisionResult {
  revision: RevisionRecord;
  /** `true` when an existing revision was returned rather than a row written. */
  deduped: boolean;
}

/**
 * Save `body` as a new revision of `creationId`, or return the existing one if
 * its content hash already exists for that creation.
 *
 * @throws Error if the creation does not exist.
 */
export async function saveRevision(
  db: WorkspaceDatabase,
  input: SaveRevisionInput,
): Promise<SaveRevisionResult> {
  const hash = contentHash(input.body);

  return db.transaction("rw", db.creations, db.revisions, async () => {
    const creation = await db.creations.get(input.creationId);
    if (!creation) {
      throw new Error(`saveRevision: unknown creation ${input.creationId}`);
    }

    const existing = await db.revisions
      .where("[creationId+contentHash]")
      .equals([input.creationId, hash])
      .first();
    if (existing) {
      return { revision: existing, deduped: true };
    }

    const parentRevisionId =
      input.parentRevisionId === undefined ? creation.latestRevisionId : input.parentRevisionId;

    const revision: RevisionRecord = {
      id: newId(),
      creationId: input.creationId,
      parentRevisionId,
      contentHash: hash,
      body: input.body,
      gameVersion: input.gameVersion,
      gseVersionEmitted: input.gseVersionEmitted,
      note: input.note ?? "",
      source: input.source,
      createdAt: nowIso(),
    };

    await db.revisions.add(revision);
    await db.creations.put({ ...creation, latestRevisionId: revision.id });

    return { revision, deduped: false };
  });
}

export interface RestoreRevisionInput {
  creationId: string;
  /** The older revision whose content becomes current again. */
  revisionId: string;
  /**
   * Provenance recorded if the restore ever writes a row. In practice it always
   * dedupes (an existing revision's content is already stored), so this is
   * informational only. Defaults to `"editor"`.
   */
  source?: RevisionSource;
  note?: string;
}

/**
 * Restore an older revision as the creation's current one (M9-02).
 *
 * "History you can come back to" without breaking immutability: a restore never
 * mutates or deletes a revision. It re-saves the chosen revision's body through
 * the one immutable write path — which, because that content already exists for
 * the creation, dedupes onto the existing row rather than writing a duplicate
 * (`[creationId+contentHash]` is unique, §9) — and then advances the creation's
 * `latestRevisionId` to the restored revision so its content is current again.
 * A dedupe leaves the pointer where `saveRevision` found it, so promoting it
 * here is what makes the restore take effect (this is the "dedupe-revert" the
 * history view already models as `currentIsNewest === false`).
 *
 * The restored revision keeps its original `parentRevisionId` — the parent
 * linkage is immutable and stays correct. No new row is written when the
 * content is unchanged, so the parent chain and every existing revision are
 * left exactly as they were.
 *
 * @throws Error if the creation or the revision does not exist, or the revision
 * belongs to a different creation.
 */
export async function restoreRevision(
  db: WorkspaceDatabase,
  input: RestoreRevisionInput,
): Promise<SaveRevisionResult> {
  const source = await db.revisions.get(input.revisionId);
  if (!source || source.creationId !== input.creationId) {
    throw new Error(
      `restoreRevision: revision ${input.revisionId} is not part of creation ${input.creationId}`,
    );
  }

  // Re-save the old body. Identical content dedupes onto the existing row, so
  // this proves the dedupe path still holds and never duplicates a revision.
  const result = await saveRevision(db, {
    creationId: input.creationId,
    body: source.body,
    gameVersion: source.gameVersion,
    gseVersionEmitted: source.gseVersionEmitted,
    source: input.source ?? "editor",
    note: input.note ?? "",
  });

  // Promote the exact revision the player chose to current. A dedupe left the
  // pointer untouched, so without this the restore would not take effect.
  await db.creations.update(input.creationId, { latestRevisionId: input.revisionId });

  return { revision: source, deduped: result.deduped };
}

/** One revision by id, or `undefined` if the id is unknown. Read-only. */
export async function getRevision(
  db: WorkspaceDatabase,
  revisionId: string,
): Promise<RevisionRecord | undefined> {
  return db.revisions.get(revisionId);
}

/** Every revision of a creation, oldest first. */
export async function listRevisions(
  db: WorkspaceDatabase,
  creationId: string,
): Promise<RevisionRecord[]> {
  const all = await db.revisions.where("creationId").equals(creationId).toArray();
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

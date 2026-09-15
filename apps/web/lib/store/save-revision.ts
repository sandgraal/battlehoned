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

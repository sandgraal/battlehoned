/**
 * Bridge from the M2-01 local store to the addon-pack generator (M7-03).
 *
 * The generator ({@link generateAddonPack}) is pure and takes a plain list of
 * `{ kind, name, body }`. These helpers resolve that list from a workspace: the
 * latest revision's body for each live (non-soft-deleted) creation, from either
 * a {@link WorkspaceExport} snapshot or the live Dexie database. A creation with
 * no saved revision yet is skipped — there is nothing to pack.
 */
import type { WorkspaceDatabase } from "@/lib/store/db";
import type { CreationRecord, RevisionRecord, WorkspaceExport } from "@/lib/store";

import type { PackCreation } from "./pack";

/** Pick the revision a creation currently points at, or its newest by time. */
function latestRevision(
  creation: CreationRecord,
  revisions: readonly RevisionRecord[],
): RevisionRecord | undefined {
  if (creation.latestRevisionId) {
    const pinned = revisions.find((r) => r.id === creation.latestRevisionId);
    if (pinned) return pinned;
  }
  const own = revisions.filter((r) => r.creationId === creation.id);
  if (own.length === 0) return undefined;
  return own.reduce((newest, r) => (r.createdAt > newest.createdAt ? r : newest));
}

/**
 * Resolve packable creations from a workspace export snapshot. Soft-deleted
 * creations and creations with no revision are dropped; order follows the
 * export's creation order.
 */
export function packCreationsFromExport(snapshot: WorkspaceExport): PackCreation[] {
  const out: PackCreation[] = [];
  for (const creation of snapshot.creations) {
    if (creation.deletedAt) continue;
    const revision = latestRevision(creation, snapshot.revisions);
    if (!revision) continue;
    out.push({ kind: creation.kind, name: creation.name, body: revision.body });
  }
  return out;
}

/**
 * Resolve packable creations from the live database for one workspace. Same
 * rules as {@link packCreationsFromExport}.
 */
export async function packCreationsFromDatabase(
  db: WorkspaceDatabase,
  workspaceId: string,
): Promise<PackCreation[]> {
  return db.transaction("r", db.workspaces, db.creations, db.revisions, async () => {
    const creations = await db.creations.where("workspaceId").equals(workspaceId).toArray();
    const creationIds = new Set(creations.map((c) => c.id));
    const revisions = (await db.revisions.toArray()).filter((r) => creationIds.has(r.creationId));
    const out: PackCreation[] = [];
    for (const creation of creations) {
      if (creation.deletedAt) continue;
      const revision = latestRevision(creation, revisions);
      if (!revision) continue;
      out.push({ kind: creation.kind, name: creation.name, body: revision.body });
    }
    return out;
  });
}

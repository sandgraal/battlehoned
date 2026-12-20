/**
 * Workspace and creation lifecycle for the local store (M2-01).
 *
 * A creation is trashed by a **soft delete**: `deletedAt` is stamped and the
 * row plus its immutable revisions stay in the database, so the delete can be
 * undone and history is never lost (`docs/IMPLEMENTATION_PLAN.md` §5).
 */
import type { WorkspaceDatabase } from "./db";
import { newId, nowIso } from "./ids";
import type { CreationKind, CreationRecord, WorkspaceKind, WorkspaceRecord } from "./types";

export async function createWorkspace(
  db: WorkspaceDatabase,
  options: { kind?: WorkspaceKind; id?: string } = {},
): Promise<WorkspaceRecord> {
  const workspace: WorkspaceRecord = {
    id: options.id ?? newId(),
    kind: options.kind ?? "local",
    createdAt: nowIso(),
  };
  await db.workspaces.add(workspace);
  return workspace;
}

/**
 * The workspace the UI works in, created on first use. The local app has a
 * single implicit workspace until an account claims one (cloud sync is M6), so
 * this returns the earliest-created workspace or makes one. Keeping the lookup
 * here means components never open a Dexie table themselves.
 */
export async function ensureDefaultWorkspace(db: WorkspaceDatabase): Promise<WorkspaceRecord> {
  return db.transaction("rw", db.workspaces, async () => {
    const existing = await db.workspaces.orderBy("createdAt").first();
    if (existing) return existing;
    const workspace: WorkspaceRecord = {
      id: newId(),
      kind: "local",
      createdAt: nowIso(),
    };
    await db.workspaces.add(workspace);
    return workspace;
  });
}

export async function createCreation(
  db: WorkspaceDatabase,
  input: { workspaceId: string; kind: CreationKind; name: string; id?: string },
): Promise<CreationRecord> {
  const creation: CreationRecord = {
    id: input.id ?? newId(),
    workspaceId: input.workspaceId,
    kind: input.kind,
    name: input.name,
    latestRevisionId: null,
    deletedAt: null,
  };
  await db.creations.add(creation);
  return creation;
}

/**
 * Rename a creation. Only the mutable `name` field changes; the creation's
 * revisions are immutable and untouched. Whitespace is trimmed; an empty or
 * whitespace-only name is rejected so the tree never shows a nameless row.
 * Returns the updated record, or `undefined` if the id is unknown.
 */
export async function renameCreation(
  db: WorkspaceDatabase,
  creationId: string,
  name: string,
): Promise<CreationRecord | undefined> {
  const trimmed = name.trim();
  if (trimmed.length === 0) {
    throw new Error("A creation name cannot be empty.");
  }
  return db.transaction("rw", db.creations, async () => {
    const creation = await db.creations.get(creationId);
    if (!creation) return undefined;
    if (creation.name === trimmed) return creation;
    const updated: CreationRecord = { ...creation, name: trimmed };
    await db.creations.put(updated);
    return updated;
  });
}

/**
 * Soft-delete a creation: stamp `deletedAt`. Idempotent — re-deleting keeps the
 * first timestamp. Returns the updated record, or `undefined` if the id is
 * unknown. Revisions are left untouched (immutable, and needed for undo).
 */
export async function softDeleteCreation(
  db: WorkspaceDatabase,
  creationId: string,
  at: string = nowIso(),
): Promise<CreationRecord | undefined> {
  return db.transaction("rw", db.creations, async () => {
    const creation = await db.creations.get(creationId);
    if (!creation) return undefined;
    if (creation.deletedAt !== null) return creation;
    const updated: CreationRecord = { ...creation, deletedAt: at };
    await db.creations.put(updated);
    return updated;
  });
}

/** Undo a soft delete: clear `deletedAt`. Returns the updated record. */
export async function restoreCreation(
  db: WorkspaceDatabase,
  creationId: string,
): Promise<CreationRecord | undefined> {
  return db.transaction("rw", db.creations, async () => {
    const creation = await db.creations.get(creationId);
    if (!creation) return undefined;
    if (creation.deletedAt === null) return creation;
    const updated: CreationRecord = { ...creation, deletedAt: null };
    await db.creations.put(updated);
    return updated;
  });
}

/**
 * List creations in a workspace. Trashed creations are hidden unless
 * `includeDeleted` is set.
 */
export async function listCreations(
  db: WorkspaceDatabase,
  workspaceId: string,
  options: { includeDeleted?: boolean } = {},
): Promise<CreationRecord[]> {
  const all = await db.creations.where("workspaceId").equals(workspaceId).toArray();
  const kept = options.includeDeleted ? all : all.filter((c) => c.deletedAt === null);
  return kept.sort((a, b) => a.name.localeCompare(b.name));
}

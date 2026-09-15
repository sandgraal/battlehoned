import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createCreation,
  createWorkspace,
  listCreations,
  restoreCreation,
  softDeleteCreation,
} from "./creations";
import type { WorkspaceDatabase } from "./db";
import { saveRevision } from "./save-revision";
import { fixtureBody, freshDb } from "./test-support";

describe("creation soft delete", () => {
  let db: WorkspaceDatabase;
  let workspaceId: string;

  beforeEach(async () => {
    db = freshDb();
    workspaceId = (await createWorkspace(db)).id;
  });

  afterEach(async () => {
    await db.delete();
  });

  it("stamps deletedAt and hides the creation from the active list", async () => {
    const keep = await createCreation(db, { workspaceId, kind: "sequence", name: "Keep" });
    const trash = await createCreation(db, { workspaceId, kind: "macro", name: "Trash" });

    const deleted = await softDeleteCreation(db, trash.id, "2026-09-15T00:00:00.000Z");
    expect(deleted?.deletedAt).toBe("2026-09-15T00:00:00.000Z");

    const active = await listCreations(db, workspaceId);
    expect(active.map((c) => c.id)).toEqual([keep.id]);

    // The row and its data are retained, not removed.
    const withDeleted = await listCreations(db, workspaceId, { includeDeleted: true });
    expect(withDeleted.map((c) => c.id).sort()).toEqual([keep.id, trash.id].sort());
    expect(await db.creations.get(trash.id)).toBeDefined();
  });

  it("keeps a soft-deleted creation's revisions", async () => {
    const creation = await createCreation(db, { workspaceId, kind: "sequence", name: "Ret" });
    const saved = await saveRevision(db, {
      creationId: creation.id,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });

    await softDeleteCreation(db, creation.id);

    // Immutable revisions survive the soft delete (needed for undo + history).
    expect(await db.revisions.get(saved.revision.id)).toBeDefined();
  });

  it("is idempotent: a second delete keeps the first timestamp", async () => {
    const creation = await createCreation(db, { workspaceId, kind: "macro", name: "M" });
    const first = await softDeleteCreation(db, creation.id, "2026-09-15T00:00:00.000Z");
    const second = await softDeleteCreation(db, creation.id, "2026-09-16T00:00:00.000Z");
    expect(second?.deletedAt).toBe(first?.deletedAt);
  });

  it("restores a soft-deleted creation", async () => {
    const creation = await createCreation(db, { workspaceId, kind: "macro", name: "M" });
    await softDeleteCreation(db, creation.id);
    const restored = await restoreCreation(db, creation.id);
    expect(restored?.deletedAt).toBeNull();
    expect((await listCreations(db, workspaceId)).map((c) => c.id)).toEqual([creation.id]);
  });

  it("returns undefined for an unknown id", async () => {
    expect(await softDeleteCreation(db, "nope")).toBeUndefined();
  });
});

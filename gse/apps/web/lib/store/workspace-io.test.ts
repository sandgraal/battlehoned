import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createCreation, createWorkspace, listCreations, softDeleteCreation } from "./creations";
import type { WorkspaceDatabase } from "./db";
import { listRevisions, saveRevision } from "./save-revision";
import { editedBody, fixtureBody, freshDb } from "./test-support";
import { exportWorkspace, exportWorkspaceJson, importWorkspace } from "./workspace-io";

async function seed(db: WorkspaceDatabase): Promise<string> {
  const workspace = await createWorkspace(db);
  const ret = await createCreation(db, {
    workspaceId: workspace.id,
    kind: "sequence",
    name: "Ret",
  });
  await saveRevision(db, {
    creationId: ret.id,
    body: fixtureBody(),
    gameVersion: "12.1.0",
    gseVersionEmitted: 3300,
    source: "editor",
  });
  await saveRevision(db, {
    creationId: ret.id,
    body: editedBody("v2"),
    gameVersion: "12.1.0",
    gseVersionEmitted: 3300,
    source: "editor",
  });
  const trashed = await createCreation(db, {
    workspaceId: workspace.id,
    kind: "macro",
    name: "Old",
  });
  await softDeleteCreation(db, trashed.id);
  return workspace.id;
}

describe("workspace export/import", () => {
  let db: WorkspaceDatabase;

  beforeEach(() => {
    db = freshDb();
  });

  afterEach(async () => {
    await db.delete();
  });

  it("round-trips a workspace into a fresh database, preserving body and history", async () => {
    const workspaceId = await seed(db);
    const dump = await exportWorkspace(db, workspaceId);
    expect(dump.creations).toHaveLength(2);
    expect(dump.revisions).toHaveLength(2);

    const target = freshDb();
    try {
      const result = await importWorkspace(target, dump);
      expect(result).toEqual({ workspaceId, creations: 2, revisions: 2 });

      // Bodies (including any unknown keys) survive verbatim.
      const original = await listRevisions(db, dump.creations[0]!.id);
      const restored = await listRevisions(target, dump.creations[0]!.id);
      expect(restored.map((r) => r.body)).toEqual(original.map((r) => r.body));
      expect(restored.map((r) => r.contentHash)).toEqual(original.map((r) => r.contentHash));

      // The soft-deleted creation stays soft-deleted after import.
      expect(await listCreations(target, workspaceId)).toHaveLength(1);
      expect(await listCreations(target, workspaceId, { includeDeleted: true })).toHaveLength(2);
    } finally {
      await target.delete();
    }
  });

  it("is idempotent: importing the same file twice writes no duplicates", async () => {
    const workspaceId = await seed(db);
    const json = await exportWorkspaceJson(db, workspaceId);

    const target = freshDb();
    try {
      await importWorkspace(target, json);
      await importWorkspace(target, json);
      expect(await target.creations.count()).toBe(2);
      expect(await target.revisions.count()).toBe(2);
    } finally {
      await target.delete();
    }
  });

  it("rejects a malformed import as untrusted input", async () => {
    await expect(importWorkspace(db, { formatVersion: 1 })).rejects.toThrow();
    await expect(
      importWorkspace(db, {
        formatVersion: 1,
        exportedAt: "2026-09-15T00:00:00.000Z",
        workspace: { id: "w", kind: "invalid", createdAt: "t" },
        creations: [],
        revisions: [],
      }),
    ).rejects.toThrow();
  });
});

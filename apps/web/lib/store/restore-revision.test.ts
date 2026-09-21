import "fake-indexeddb/auto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createCreation, createWorkspace } from "./creations";
import type { WorkspaceDatabase } from "./db";
import { listRevisions, restoreRevision, saveRevision } from "./save-revision";
import { editedBody, fixtureBody, freshDb } from "./test-support";

describe("restoreRevision", () => {
  let db: WorkspaceDatabase;
  let creationId: string;

  beforeEach(async () => {
    db = freshDb();
    const workspace = await createWorkspace(db);
    const creation = await createCreation(db, {
      workspaceId: workspace.id,
      kind: "sequence",
      name: "Ret",
    });
    creationId = creation.id;
  });

  afterEach(async () => {
    await db.delete();
  });

  async function seedTwo() {
    const first = await saveRevision(db, {
      creationId,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "import",
    });
    const second = await saveRevision(db, {
      creationId,
      body: editedBody("second"),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    return { first: first.revision, second: second.revision };
  }

  it("makes the older revision current without writing or mutating a row", async () => {
    const { first, second } = await seedTwo();
    const before = await listRevisions(db, creationId);

    const result = await restoreRevision(db, { creationId, revisionId: first.id });

    // The restore deduped onto the existing older revision — no new row.
    expect(result.deduped).toBe(true);
    expect(result.revision.id).toBe(first.id);
    const after = await listRevisions(db, creationId);
    expect(after).toHaveLength(before.length);
    expect(after.map((r) => r.id).sort()).toEqual([first.id, second.id].sort());

    // The creation's current pointer now resolves to the restored, older content.
    const creation = await db.creations.get(creationId);
    expect(creation?.latestRevisionId).toBe(first.id);
  });

  it("leaves the restored revision's original parent linkage intact", async () => {
    const { first, second } = await seedTwo();
    expect(first.parentRevisionId).toBeNull();
    expect(second.parentRevisionId).toBe(first.id);

    await restoreRevision(db, { creationId, revisionId: first.id });

    // Immutable: both rows keep the exact parent links they were saved with.
    const restored = await db.revisions.get(first.id);
    const other = await db.revisions.get(second.id);
    expect(restored?.parentRevisionId).toBeNull();
    expect(other?.parentRevisionId).toBe(first.id);
    // Content of the restored revision is byte-for-byte its original content.
    expect(restored?.contentHash).toBe(first.contentHash);
    expect(restored?.body).toEqual(first.body);
  });

  it("is a no-op-safe replay: restoring the current revision keeps it current", async () => {
    const { second } = await seedTwo();
    const before = await listRevisions(db, creationId);

    const result = await restoreRevision(db, { creationId, revisionId: second.id });

    expect(result.deduped).toBe(true);
    expect(await listRevisions(db, creationId)).toHaveLength(before.length);
    const creation = await db.creations.get(creationId);
    expect(creation?.latestRevisionId).toBe(second.id);
  });

  it("rejects a revision that belongs to a different creation", async () => {
    const { first } = await seedTwo();
    const workspaceId = (await db.creations.get(creationId))!.workspaceId;
    const other = await createCreation(db, { workspaceId, kind: "sequence", name: "Prot" });

    await expect(
      restoreRevision(db, { creationId: other.id, revisionId: first.id }),
    ).rejects.toThrow(/not part of creation/);
  });

  it("rejects an unknown revision id", async () => {
    await expect(restoreRevision(db, { creationId, revisionId: "does-not-exist" })).rejects.toThrow(
      /not part of creation/,
    );
  });
});

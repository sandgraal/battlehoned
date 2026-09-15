import "fake-indexeddb/auto";

import { contentHash } from "@gse/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createCreation, createWorkspace } from "./creations";
import type { WorkspaceDatabase } from "./db";
import { listRevisions, saveRevision } from "./save-revision";
import { editedBody, fixtureBody, freshDb } from "./test-support";

describe("saveRevision", () => {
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

  it("addresses a revision by the @gse/core content hash of its body", async () => {
    const body = fixtureBody();
    const { revision } = await saveRevision(db, {
      creationId,
      body,
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "import",
    });
    expect(revision.contentHash).toBe(contentHash(body));
  });

  it("deduplicates a re-save of identical content by [creationId+contentHash]", async () => {
    const body = fixtureBody();
    const first = await saveRevision(db, {
      creationId,
      body,
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const again = await saveRevision(db, {
      creationId,
      body: structuredClone(body),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });

    expect(first.deduped).toBe(false);
    expect(again.deduped).toBe(true);
    expect(again.revision.id).toBe(first.revision.id);
    // No duplicate row was written.
    expect(await listRevisions(db, creationId)).toHaveLength(1);
  });

  it("keeps the same content as distinct revisions under different creations", async () => {
    const workspaceId = (await db.creations.get(creationId))!.workspaceId;
    const other = await createCreation(db, {
      workspaceId,
      kind: "sequence",
      name: "Prot",
    });
    const body = fixtureBody();

    const a = await saveRevision(db, {
      creationId,
      body,
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const b = await saveRevision(db, {
      creationId: other.id,
      body: structuredClone(body),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });

    expect(b.deduped).toBe(false);
    expect(b.revision.contentHash).toBe(a.revision.contentHash);
    expect(b.revision.id).not.toBe(a.revision.id);
  });

  it("links a new revision to the creation's previous latest as its parent", async () => {
    const first = await saveRevision(db, {
      creationId,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const second = await saveRevision(db, {
      creationId,
      body: editedBody("second"),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const third = await saveRevision(db, {
      creationId,
      body: editedBody("third"),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });

    expect(first.revision.parentRevisionId).toBeNull();
    expect(second.revision.parentRevisionId).toBe(first.revision.id);
    expect(third.revision.parentRevisionId).toBe(second.revision.id);

    // The creation now points at the newest revision.
    const creation = await db.creations.get(creationId);
    expect(creation?.latestRevisionId).toBe(third.revision.id);
  });

  it("does not advance the parent chain or latest pointer on a dedupe", async () => {
    const first = await saveRevision(db, {
      creationId,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const second = await saveRevision(db, {
      creationId,
      body: editedBody("second"),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    // Re-save the first body: a dedupe hit on an older revision.
    const replay = await saveRevision(db, {
      creationId,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });

    expect(replay.deduped).toBe(true);
    expect(replay.revision.id).toBe(first.revision.id);
    const creation = await db.creations.get(creationId);
    expect(creation?.latestRevisionId).toBe(second.revision.id);
  });

  it("honours an explicit parent override", async () => {
    const first = await saveRevision(db, {
      creationId,
      body: fixtureBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
    });
    const branched = await saveRevision(db, {
      creationId,
      body: editedBody("branch"),
      gameVersion: "12.1.0",
      gseVersionEmitted: 3300,
      source: "editor",
      parentRevisionId: null,
    });
    expect(branched.revision.parentRevisionId).toBeNull();
    expect(first.revision.id).not.toBe(branched.revision.id);
  });

  it("rejects a save against an unknown creation", async () => {
    await expect(
      saveRevision(db, {
        creationId: "does-not-exist",
        body: fixtureBody(),
        gameVersion: "12.1.0",
        gseVersionEmitted: 3300,
        source: "editor",
      }),
    ).rejects.toThrow(/unknown creation/);
  });
});

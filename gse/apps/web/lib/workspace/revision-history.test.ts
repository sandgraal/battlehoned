import "fake-indexeddb/auto";

import { contentHash } from "@gse/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createCreation, createWorkspace, listRevisions, saveRevision } from "@/lib/store";
import type { WorkspaceDatabase } from "@/lib/store";
import { editedBody, fixtureBody, freshDb } from "@/lib/store/test-support";
import type { RevisionRecord } from "@/lib/store";

import { buildRevisionHistory, findDedupeTarget } from "./revision-history";

/** A minimal revision record for the pure-builder tests. */
function rev(over: Partial<RevisionRecord> & { id: string }): RevisionRecord {
  return {
    id: over.id,
    creationId: "c1",
    parentRevisionId: over.parentRevisionId ?? null,
    contentHash: over.contentHash ?? `hash-${over.id}`,
    body: over.body ?? (fixtureBody() as RevisionRecord["body"]),
    gameVersion: "12.1.0",
    gseVersionEmitted: 3300,
    note: over.note ?? "",
    source: over.source ?? "editor",
    createdAt: over.createdAt ?? "2026-09-15T00:00:00.000Z",
  };
}

describe("buildRevisionHistory (pure)", () => {
  it("orders the chain newest first and marks the root", () => {
    const revisions = [
      rev({ id: "r1", parentRevisionId: null, createdAt: "2026-09-15T00:00:01.000Z" }),
      rev({ id: "r2", parentRevisionId: "r1", createdAt: "2026-09-15T00:00:02.000Z" }),
      rev({ id: "r3", parentRevisionId: "r2", createdAt: "2026-09-15T00:00:03.000Z" }),
    ];
    const history = buildRevisionHistory(revisions, "r3");

    expect(history.nodes.map((n) => n.revision.id)).toEqual(["r3", "r2", "r1"]);
    expect(history.nodes.map((n) => n.depth)).toEqual([2, 1, 0]);
    expect(history.nodes.find((n) => n.revision.id === "r1")?.isRoot).toBe(true);
    expect(history.nodes.find((n) => n.revision.id === "r3")?.isRoot).toBe(false);
    expect(history.currentIsNewest).toBe(true);
  });

  it("reads parent-before-child even when saves share a timestamp", () => {
    const same = "2026-09-15T00:00:00.000Z";
    const revisions = [
      rev({ id: "aaa", parentRevisionId: null, createdAt: same }),
      rev({ id: "bbb", parentRevisionId: "aaa", createdAt: same }),
      rev({ id: "ccc", parentRevisionId: "bbb", createdAt: same }),
    ];
    const history = buildRevisionHistory(revisions, "ccc");
    expect(history.nodes.map((n) => n.revision.id)).toEqual(["ccc", "bbb", "aaa"]);
  });

  it("flags a branch point where the chain forks", () => {
    const revisions = [
      rev({ id: "r1", parentRevisionId: null, createdAt: "2026-09-15T00:00:01.000Z" }),
      rev({ id: "r2", parentRevisionId: "r1", createdAt: "2026-09-15T00:00:02.000Z" }),
      // r3 was saved from r1 as well — a fork.
      rev({ id: "r3", parentRevisionId: "r1", createdAt: "2026-09-15T00:00:03.000Z" }),
    ];
    const history = buildRevisionHistory(revisions, "r3");

    const r1 = history.nodes.find((n) => n.revision.id === "r1")!;
    expect(r1.isBranchPoint).toBe(true);
    expect(r1.childIds.sort()).toEqual(["r2", "r3"]);
    expect(history.branchPointIds).toEqual(["r1"]);
  });

  it("reports current as not-newest after a dedupe-revert keeps the pointer on an older row", () => {
    const revisions = [
      rev({ id: "r1", parentRevisionId: null, createdAt: "2026-09-15T00:00:01.000Z" }),
      rev({ id: "r2", parentRevisionId: "r1", createdAt: "2026-09-15T00:00:02.000Z" }),
    ];
    // The current pointer sits on the older r1 (e.g. a save that deduped and
    // never advanced latestRevisionId).
    const history = buildRevisionHistory(revisions, "r1");
    expect(history.nodes[0]?.revision.id).toBe("r2");
    expect(history.currentIsNewest).toBe(false);
    expect(history.nodes.find((n) => n.revision.id === "r1")?.isCurrent).toBe(true);
  });

  it("finds the revision a save would dedupe onto by content hash", () => {
    const body = fixtureBody();
    const revisions = [rev({ id: "r1", contentHash: "wrong", body: editedBody("x") })];
    // No match yet.
    expect(findDedupeTarget(revisions, body)).toBeUndefined();

    // findDedupeTarget hashes the body itself, so the stored contentHash must
    // be the real one for a match — the same value the store addresses by.
    const withReal: RevisionRecord[] = [rev({ id: "r2", body, contentHash: contentHash(body) })];
    expect(findDedupeTarget(withReal, body)?.id).toBe("r2");
  });
});

describe("revision history over the store (integration)", () => {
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

  it("renders the parent-linked chain with a branch point and dedupes a re-save", async () => {
    const save = (body: RevisionRecord["body"], parentRevisionId?: string | null) =>
      saveRevision(db, {
        creationId,
        body,
        gameVersion: "12.1.0",
        gseVersionEmitted: 3300,
        source: "editor",
        parentRevisionId,
      });

    const r1 = (await save(fixtureBody())).revision;
    const r2 = (await save(editedBody("two"))).revision;
    // A fork: save r3 from r1, not from the current latest (r2).
    const r3 = (await save(editedBody("three"), r1.id)).revision;

    expect(r2.parentRevisionId).toBe(r1.id);
    expect(r3.parentRevisionId).toBe(r1.id);

    const creation = await db.creations.get(creationId);
    const revisions = await listRevisions(db, creationId);
    const history = buildRevisionHistory(revisions, creation?.latestRevisionId ?? null);

    // Three rows, newest first, r1 the root, parent-before-child.
    expect(history.nodes).toHaveLength(3);
    const order = history.nodes.map((n) => n.revision.id);
    expect(order.indexOf(r2.id)).toBeLessThan(order.indexOf(r1.id));
    expect(order.indexOf(r3.id)).toBeLessThan(order.indexOf(r1.id));
    const rootNode = history.nodes.find((n) => n.revision.id === r1.id)!;
    expect(rootNode.isRoot).toBe(true);
    expect(rootNode.isBranchPoint).toBe(true);
    expect(rootNode.childIds.sort()).toEqual([r2.id, r3.id].sort());

    // Dedupe: re-saving r2's content writes no new row and reuses r2.
    const again = await save(editedBody("two"));
    expect(again.deduped).toBe(true);
    expect(again.revision.id).toBe(r2.id);

    const afterDedupe = await listRevisions(db, creationId);
    expect(afterDedupe).toHaveLength(3);
    expect(findDedupeTarget(afterDedupe, editedBody("two"))?.id).toBe(r2.id);
  });
});

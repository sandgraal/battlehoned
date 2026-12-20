import "fake-indexeddb/auto";

import { contentHash, EMITTED_GSE_VERSION, type Sequence } from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { Proposal } from "@/lib/ai/proposal";
import { InMemoryRateLimiter } from "@/lib/ai/rate-limit";
import { createReviseHandler, type ReviseResponse } from "@/lib/ai/revise-handler";
import {
  captureSink,
  jsonRequest,
  loadFixture,
  replayTransport,
  TEST_ENV,
} from "@/lib/ai/test-support";
import {
  createCreation,
  createWorkspace,
  listRevisions,
  saveRevision,
  type WorkspaceDatabase,
} from "@/lib/store";
import { freshDb } from "@/lib/store/test-support";

import {
  acceptableRevision,
  acceptAiRevision,
  UnacceptableRevisionError,
} from "./accept-ai-revision";
import { buildRevisionHistory } from "./revision-history";

/**
 * Accepting an AI revision (M5-04) writes a new immutable revision (M2-01 /
 * M2-05) and touches nothing else. The response comes from the replayed
 * revise route so the whole loop — report → grounded proposal → accept →
 * history — runs on the real fixture, never on a hand-built proposal.
 */

const reviseFixture = loadFixture("revise-ret-30");
const hostileFixture = loadFixture("hostile-revise");

async function replayed(fixture: typeof reviseFixture): Promise<ReviseResponse> {
  const transport = replayTransport(fixture.turns);
  const handler = createReviseHandler({
    env: TEST_ENV,
    fetch: transport.fetch,
    limiter: new InMemoryRateLimiter(10, 60_000),
    sink: captureSink().sink,
  });
  const response = await handler(jsonRequest("/api/ai/revise", fixture.request));
  return (await response.json()) as ReviseResponse;
}

describe("acceptAiRevision", () => {
  let db: WorkspaceDatabase;
  let creationId: string;
  let originalId: string;
  const original = reviseFixture.request["sequence"] as Sequence;

  beforeEach(async () => {
    db = freshDb();
    const workspace = await createWorkspace(db);
    const creation = await createCreation(db, {
      workspaceId: workspace.id,
      kind: "sequence",
      name: "AIO-70",
    });
    creationId = creation.id;
    const saved = await saveRevision(db, {
      creationId,
      body: structuredClone(original),
      gameVersion: CURRENT_GAME_VERSION,
      gseVersionEmitted: EMITTED_GSE_VERSION,
      source: "wizard",
    });
    originalId = saved.revision.id;
  });

  afterEach(async () => {
    await db.delete();
  });

  it("saves the accepted proposal as a new immutable revision with source ai and the verify note, leaving the original untouched", async () => {
    const response = await replayed(reviseFixture);
    expect(response.applied).toBe(false);
    const { revision, deduped } = await acceptAiRevision(db, { creationId, response });

    expect(deduped).toBe(false);
    expect(revision.source).toBe("ai");
    expect(revision.parentRevisionId).toBe(originalId);
    expect(revision.gameVersion).toBe(CURRENT_GAME_VERSION);
    expect(revision.gseVersionEmitted).toBe(EMITTED_GSE_VERSION);
    expect(revision.body).toEqual(reviseFixture.expectedRevision);
    expect(revision.contentHash).toBe(contentHash(reviseFixture.expectedRevision as Sequence));
    expect(revision.note).toContain("AI-proposed revision from an in-game report; verify in game.");
    expect(revision.note).toContain("level 30, version 1, nothing happened at click 5");

    // Immutable: the original row is byte-for-byte what was saved; there are now exactly two.
    const all = await listRevisions(db, creationId);
    expect(all.map((r) => r.id)).toEqual([originalId, revision.id]);
    expect(all[0]?.body).toEqual(original);
    expect(all[0]?.source).toBe("wizard");
    expect(all[0]?.note).toBe("");
    const creation = await db.creations.get(creationId);
    expect(creation?.latestRevisionId).toBe(revision.id);

    // The M2-05 history shows the AI revision as the current child of the original.
    const history = buildRevisionHistory(all, creation?.latestRevisionId ?? null);
    expect(history.currentId).toBe(revision.id);
    expect(history.nodes.map((n) => [n.revision.id, n.depth, n.isCurrent])).toEqual([
      [revision.id, 1, true],
      [originalId, 0, false],
    ]);
  });

  it("dedupes a second accept of the same content by [creationId+contentHash]", async () => {
    const response = await replayed(reviseFixture);
    const first = await acceptAiRevision(db, { creationId, response });
    const again = await acceptAiRevision(db, { creationId, response });
    expect(again.deduped).toBe(true);
    expect(again.revision.id).toBe(first.revision.id);
    expect((await listRevisions(db, creationId)).length).toBe(2);
  });

  it("forks the history when pinned to an older parent", async () => {
    const response = await replayed(reviseFixture);
    const edited = structuredClone(original);
    edited.MetaData.Name = "AIO-70 edited";
    const later = await saveRevision(db, {
      creationId,
      body: edited,
      gameVersion: CURRENT_GAME_VERSION,
      gseVersionEmitted: EMITTED_GSE_VERSION,
      source: "editor",
    });
    const { revision } = await acceptAiRevision(db, {
      creationId,
      response,
      parentRevisionId: originalId,
    });
    expect(revision.parentRevisionId).toBe(originalId);
    const history = buildRevisionHistory(await listRevisions(db, creationId), revision.id);
    expect(history.branchPointIds).toEqual([originalId]);
    expect(later.revision.parentRevisionId).toBe(originalId);
  });

  it("refuses a rejected proposal, a missing proposal, an applied flag and a tampered revision, writing nothing", async () => {
    const hostile = await replayed(hostileFixture);
    expect(hostile.proposal?.status).toBe("rejected");
    await expect(acceptAiRevision(db, { creationId, response: hostile })).rejects.toThrow(
      UnacceptableRevisionError,
    );

    const good = await replayed(reviseFixture);
    const valid = good.proposal as Extract<Proposal, { status: "valid" }>;
    const cases: [ReviseResponse, RegExp][] = [
      [{ ...good, proposal: null, accept: null }, /no proposal/],
      [{ ...good, applied: true as unknown as false }, /unapplied/],
      [{ ...good, accept: null }, /valid/],
      [
        { ...good, accept: { ...good.accept!, source: "editor" as unknown as "ai" } },
        /not marked as an AI revision/,
      ],
      [{ ...good, accept: { ...good.accept!, gameVersion: "0.0.0" } }, /game version/],
      [
        {
          ...good,
          proposal: { ...valid, revision: "!GSE3!AAAA" as unknown as Sequence },
        },
        /not a sequence model/,
      ],
      [
        {
          ...good,
          proposal: {
            ...valid,
            revision: {
              ...valid.revision,
              Versions: {
                "1": { Actions: [{ Type: "Action", type: "macro", macro: "/run print(1)" }] },
              },
            },
          },
        },
        /fails the validator: E_UNKNOWN_COMMAND/,
      ],
    ];
    for (const [response, message] of cases) {
      expect(() => acceptableRevision(response)).toThrow(message);
      await expect(acceptAiRevision(db, { creationId, response })).rejects.toThrow(message);
    }
    expect((await listRevisions(db, creationId)).length).toBe(1);
  });
});

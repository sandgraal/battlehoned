import "fake-indexeddb/auto";

import { EMITTED_GSE_VERSION } from "@gse/core";
import { describe, expect, it } from "vitest";

import {
  createCreation,
  ensureDefaultWorkspace,
  saveRevision,
  softDeleteCreation,
  type WorkspaceExport,
} from "@/lib/store";
import { freshDb } from "@/lib/store/test-support";

import { generateAddonPack } from "./pack";
import { packCreationsFromDatabase, packCreationsFromExport } from "./from-workspace";
import { macroBody, sequenceBody, variableBody } from "./test-support";

function snapshot(overrides: Partial<WorkspaceExport> = {}): WorkspaceExport {
  return {
    formatVersion: 1,
    exportedAt: "2026-09-16T00:00:00.000Z",
    workspace: { id: "w1", kind: "local", createdAt: "2026-09-16T00:00:00.000Z" },
    creations: [],
    revisions: [],
    ...overrides,
  };
}

describe("packCreationsFromExport", () => {
  it("resolves the latest revision body for each live creation", () => {
    const data = snapshot({
      creations: [
        {
          id: "c1",
          workspaceId: "w1",
          kind: "sequence",
          name: "Ret",
          latestRevisionId: "r2",
          deletedAt: null,
        },
      ],
      revisions: [
        {
          id: "r1",
          creationId: "c1",
          parentRevisionId: null,
          contentHash: "h1",
          body: variableBody("Old"),
          gameVersion: "12.1.0",
          gseVersionEmitted: EMITTED_GSE_VERSION,
          note: "",
          source: "editor",
          createdAt: "2026-09-16T00:00:00.000Z",
        },
        {
          id: "r2",
          creationId: "c1",
          parentRevisionId: "r1",
          contentHash: "h2",
          body: sequenceBody(),
          gameVersion: "12.1.0",
          gseVersionEmitted: EMITTED_GSE_VERSION,
          note: "",
          source: "editor",
          createdAt: "2026-09-16T01:00:00.000Z",
        },
      ],
    });
    const packable = packCreationsFromExport(data);
    expect(packable).toHaveLength(1);
    expect(packable[0]?.name).toBe("Ret");
    expect(packable[0]?.body).toBe(data.revisions[1]?.body);
  });

  it("skips soft-deleted creations and creations with no revision", () => {
    const data = snapshot({
      creations: [
        {
          id: "c1",
          workspaceId: "w1",
          kind: "macro",
          name: "Trashed",
          latestRevisionId: "r1",
          deletedAt: "2026-09-16T02:00:00.000Z",
        },
        {
          id: "c2",
          workspaceId: "w1",
          kind: "macro",
          name: "Empty",
          latestRevisionId: null,
          deletedAt: null,
        },
      ],
      revisions: [
        {
          id: "r1",
          creationId: "c1",
          parentRevisionId: null,
          contentHash: "h1",
          body: macroBody(),
          gameVersion: "12.1.0",
          gseVersionEmitted: EMITTED_GSE_VERSION,
          note: "",
          source: "editor",
          createdAt: "2026-09-16T00:00:00.000Z",
        },
      ],
    });
    expect(packCreationsFromExport(data)).toEqual([]);
  });
});

describe("packCreationsFromDatabase", () => {
  it("resolves live creations and feeds a real pack", async () => {
    const db = freshDb();
    const ws = await ensureDefaultWorkspace(db);
    const seq = await createCreation(db, { workspaceId: ws.id, kind: "sequence", name: "Ret" });
    await saveRevision(db, {
      creationId: seq.id,
      body: sequenceBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: EMITTED_GSE_VERSION,
      source: "editor",
    });
    const mac = await createCreation(db, { workspaceId: ws.id, kind: "macro", name: "Sa" });
    await saveRevision(db, {
      creationId: mac.id,
      body: macroBody(),
      gameVersion: "12.1.0",
      gseVersionEmitted: EMITTED_GSE_VERSION,
      source: "editor",
    });
    // A soft-deleted creation with a revision must not reach the pack.
    const gone = await createCreation(db, { workspaceId: ws.id, kind: "macro", name: "Gone" });
    await saveRevision(db, {
      creationId: gone.id,
      body: macroBody("Gone"),
      gameVersion: "12.1.0",
      gseVersionEmitted: EMITTED_GSE_VERSION,
      source: "editor",
    });
    await softDeleteCreation(db, gone.id);

    const packable = await packCreationsFromDatabase(db, ws.id);
    expect(packable.map((p) => p.name).sort()).toEqual(["Ret", "Sa"]);

    const pack = generateAddonPack(packable, { packName: "Live Pack" });
    expect(pack.entries).toHaveLength(2);
    for (const entry of pack.entries) {
      expect(entry.encoded.startsWith("!GSE3!+")).toBe(false);
      expect(entry.encoded.startsWith("!GSE3!")).toBe(true);
    }
  });
});

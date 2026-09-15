/**
 * Local-first Dexie database (M2-01), the tables of
 * `docs/IMPLEMENTATION_PLAN.md` §9. IndexedDB in the browser; the tests point
 * it at `fake-indexeddb`.
 *
 * No `@supabase/*` import lives anywhere under `apps/web` before cloud sync
 * (M6) — the app must build, validate, simulate and export fully offline
 * (`.claude/rules/web.md`). The lint rule in `@gse/eslint-config/next` enforces
 * it; `no-supabase-import.test.ts` proves the rule fires.
 */
import Dexie, { type Table } from "dexie";

import type { CreationRecord, RevisionRecord, WorkspaceRecord } from "./types";

export class WorkspaceDatabase extends Dexie {
  workspaces!: Table<WorkspaceRecord, string>;
  creations!: Table<CreationRecord, string>;
  revisions!: Table<RevisionRecord, string>;

  constructor(name = "gse-architect") {
    super(name);
    // `&[creationId+contentHash]` is the unique compound index that makes a
    // re-save of identical content dedupe rather than duplicate (§9). Fields
    // marked here are the indexed ones; `body`, `note` and the like are stored
    // but not indexed.
    // Soft delete is a nullable `deletedAt` field, filtered in JS (IndexedDB
    // does not index null keys), so it is not an index here.
    this.version(1).stores({
      workspaces: "id, kind, createdAt",
      creations: "id, workspaceId, name",
      revisions:
        "id, creationId, parentRevisionId, createdAt, contentHash, &[creationId+contentHash]",
    });
  }
}

/**
 * Open a fresh, named database. The browser app uses the default name; each
 * test passes a unique name so suites never share IndexedDB state.
 */
export function createWorkspaceDatabase(name?: string): WorkspaceDatabase {
  return new WorkspaceDatabase(name);
}

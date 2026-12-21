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

import type {
  CharacterRecord,
  CreationRecord,
  PreferencesRecord,
  RevisionRecord,
  WorkspaceRecord,
} from "./types";

export class WorkspaceDatabase extends Dexie {
  workspaces!: Table<WorkspaceRecord, string>;
  creations!: Table<CreationRecord, string>;
  revisions!: Table<RevisionRecord, string>;
  // M9-05 — local-first preferences and character roster. Additive tables on a
  // version bump; the existing tables are inherited unchanged.
  preferences!: Table<PreferencesRecord, string>;
  characters!: Table<CharacterRecord, string>;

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
    // Version 2 (M9-05): the preferences singleton and the character roster.
    // `preferences` is keyed by a fixed id (one row per local workspace).
    // `characters` is keyed by id and ordered by `savedAt`; identity dedupe is
    // by a case-normalised region/realm/name done in a transaction in
    // `saveCharacter`, so the player's display casing on the label is preserved
    // and re-saving the same character refreshes it in place.
    this.version(2).stores({
      preferences: "id",
      characters: "id, savedAt",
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

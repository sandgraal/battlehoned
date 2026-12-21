"use client";

/**
 * Client-side workspace data layer for the `/workspace` shell (M2-02).
 *
 * This hook is the *only* thing the workspace UI uses to talk to storage: it
 * owns one `WorkspaceDatabase` for its lifetime, ensures the single local
 * workspace exists, and exposes creation CRUD that re-reads the tree after each
 * change. Components call these methods and never open a Dexie table
 * themselves; all persistence rules (soft delete, immutable revisions) stay in
 * `@/lib/store`.
 *
 * The block editor (M2-03) and the AIO wizard (M4) plug in later: the editor
 * behind `onOpenCreation` in the tree, the wizard as another `source` on the
 * revisions it saves. Neither is wired here.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { EMITTED_GSE_VERSION } from "@gse/core";
import type { GseObject } from "@gse/core";
import { CURRENT_GAME_VERSION } from "@gse/wow-data";

import {
  createCreation as storeCreateCreation,
  createWorkspaceDatabase,
  ensureDefaultWorkspace,
  getRevision as storeGetRevision,
  listCreations,
  listRevisions as storeListRevisions,
  renameCreation as storeRenameCreation,
  restoreCreation as storeRestoreCreation,
  restoreRevision as storeRestoreRevision,
  saveRevision as storeSaveRevision,
  softDeleteCreation as storeSoftDeleteCreation,
  type CreationKind,
  type CreationRecord,
  type GseBody,
  type RevisionRecord,
  type WorkspaceDatabase,
} from "@/lib/store";
import { analyzeImport, type ImportFailure } from "@/lib/io/import-gse";

export type WorkspaceStatus = "loading" | "ready" | "error";

/**
 * The result of importing a pasted export string: either the failure the box
 * surfaces, or the new creation the import produced.
 */
export type ImportCreationResult =
  ImportFailure | { ok: true; creation: CreationRecord; findingCount: number };

export interface UseWorkspaceResult {
  status: WorkspaceStatus;
  error: string | null;
  /** Active (not soft-deleted) creations, sorted by name. */
  active: CreationRecord[];
  /** Soft-deleted creations, sorted by name — the trash. */
  trashed: CreationRecord[];
  create(input: { kind: CreationKind; name: string }): Promise<CreationRecord | undefined>;
  /**
   * Import a pasted export string (M2-04): decode with `@gse/core`, and on
   * success create a creation and save its body as the first immutable revision
   * with `source: "import"`. Every unknown key the decoder preserved is stored
   * verbatim. A decode failure returns the categorised `ImportFailure` and
   * writes nothing.
   */
  importCreation(raw: string): Promise<ImportCreationResult>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  /**
   * Every revision of a creation, oldest first (the read the history/diff view
   * arranges). Read-only: revisions are immutable, so this never writes.
   */
  loadRevisions(creationId: string): Promise<RevisionRecord[]>;
  /**
   * The latest revision body of a creation, or `null` when it has no revision
   * yet. The block editor (M2-03) seeds a fresh sequence when this is `null`.
   */
  loadBody(creationId: string): Promise<GseBody | null>;
  /**
   * One revision's stored body by id, or `null` if unknown. Lets the export
   * panel export a specific older revision, not only the current one (M9-02).
   */
  loadRevisionBody(revisionId: string): Promise<GseBody | null>;
  /**
   * Restore an older revision as the creation's current one (M9-02): re-save its
   * body (which dedupes onto the existing row — no revision is mutated, deleted
   * or duplicated) and advance the creation's current pointer to it. Refreshes
   * the tree so the moved pointer is reflected.
   */
  restoreRevision(creationId: string, revisionId: string): Promise<void>;
  /**
   * Save a body as a new immutable revision from the editor. Never mutates an
   * existing revision (`saveRevision`); refreshes the tree so a first save
   * updates the creation's `latestRevisionId`.
   */
  saveBody(creationId: string, body: GseObject): Promise<void>;
  /**
   * The AIO wizard's save path (M4-01): create a new `sequence` creation and
   * write `body` as its first immutable revision with `source: "wizard"`,
   * recording the `gameVersion` the bundle was generated against. Returns the
   * new creation, or `undefined` before the workspace is open.
   */
  saveBundle(input: {
    name: string;
    body: GseObject;
    gameVersion: string;
  }): Promise<CreationRecord | undefined>;
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Something went wrong opening your workspace.";
}

/**
 * @param makeDb factory for the backing database. Defaults to the browser's
 * IndexedDB; tests inject a `fake-indexeddb`-backed database. Called once, when
 * the hook mounts.
 */
export function useWorkspace(
  makeDb: () => WorkspaceDatabase = () => createWorkspaceDatabase(),
): UseWorkspaceResult {
  const dbRef = useRef<WorkspaceDatabase | null>(null);
  const workspaceIdRef = useRef<string | null>(null);
  const [status, setStatus] = useState<WorkspaceStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<CreationRecord[]>([]);
  const [trashed, setTrashed] = useState<CreationRecord[]>([]);

  const refresh = useCallback(async () => {
    const db = dbRef.current;
    const workspaceId = workspaceIdRef.current;
    if (!db || !workspaceId) return;
    const all = await listCreations(db, workspaceId, { includeDeleted: true });
    setActive(all.filter((c) => c.deletedAt === null));
    setTrashed(all.filter((c) => c.deletedAt !== null));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const db = makeDb();
    dbRef.current = db;
    void (async () => {
      try {
        const workspace = await ensureDefaultWorkspace(db);
        if (cancelled) return;
        workspaceIdRef.current = workspace.id;
        await refresh();
        if (!cancelled) setStatus("ready");
      } catch (cause) {
        if (!cancelled) {
          setError(errorMessage(cause));
          setStatus("error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // The database is created once for the hook's lifetime; `makeDb` is
    // intentionally not a dependency so re-renders never reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const create = useCallback(
    async (input: { kind: CreationKind; name: string }) => {
      const db = dbRef.current;
      const workspaceId = workspaceIdRef.current;
      if (!db || !workspaceId) return undefined;
      const created = await storeCreateCreation(db, {
        workspaceId,
        kind: input.kind,
        name: input.name.trim(),
      });
      await refresh();
      return created;
    },
    [refresh],
  );

  const importCreation = useCallback(
    async (raw: string): Promise<ImportCreationResult> => {
      const db = dbRef.current;
      const workspaceId = workspaceIdRef.current;
      if (!db || !workspaceId) {
        return {
          ok: false,
          category: "malformed",
          message: "The workspace is not open yet — try again in a moment.",
          needsAttention: false,
        };
      }
      const outcome = analyzeImport(raw);
      if (!outcome.ok) return outcome;

      const creation = await storeCreateCreation(db, {
        workspaceId,
        kind: outcome.kind,
        name: outcome.name,
      });
      await storeSaveRevision(db, {
        creationId: creation.id,
        body: outcome.body,
        gameVersion: CURRENT_GAME_VERSION,
        gseVersionEmitted: EMITTED_GSE_VERSION,
        source: "import",
      });
      await refresh();
      return { ok: true, creation, findingCount: outcome.findings.length };
    },
    [refresh],
  );

  const rename = useCallback(
    async (id: string, name: string) => {
      const db = dbRef.current;
      if (!db) return;
      await storeRenameCreation(db, id, name);
      await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      await storeSoftDeleteCreation(db, id);
      await refresh();
    },
    [refresh],
  );

  const restore = useCallback(
    async (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      await storeRestoreCreation(db, id);
      await refresh();
    },
    [refresh],
  );

  const loadRevisions = useCallback(async (creationId: string) => {
    const db = dbRef.current;
    if (!db) return [];
    return storeListRevisions(db, creationId);
  }, []);

  const loadBody = useCallback(async (creationId: string): Promise<GseBody | null> => {
    const db = dbRef.current;
    if (!db) return null;
    const creation = await db.creations.get(creationId);
    if (!creation?.latestRevisionId) return null;
    const revision = await storeGetRevision(db, creation.latestRevisionId);
    return revision ? revision.body : null;
  }, []);

  const loadRevisionBody = useCallback(async (revisionId: string): Promise<GseBody | null> => {
    const db = dbRef.current;
    if (!db) return null;
    const revision = await storeGetRevision(db, revisionId);
    return revision ? revision.body : null;
  }, []);

  const restoreRevision = useCallback(
    async (creationId: string, revisionId: string) => {
      const db = dbRef.current;
      if (!db) throw new Error("The workspace is not open.");
      await storeRestoreRevision(db, { creationId, revisionId });
      await refresh();
    },
    [refresh],
  );

  const saveBody = useCallback(
    async (creationId: string, body: GseObject) => {
      const db = dbRef.current;
      if (!db) throw new Error("The workspace is not open.");
      await storeSaveRevision(db, {
        creationId,
        body,
        gameVersion: CURRENT_GAME_VERSION,
        gseVersionEmitted: EMITTED_GSE_VERSION,
        source: "editor",
      });
      await refresh();
    },
    [refresh],
  );

  const saveBundle = useCallback(
    async (input: { name: string; body: GseObject; gameVersion: string }) => {
      const db = dbRef.current;
      const workspaceId = workspaceIdRef.current;
      if (!db || !workspaceId) return undefined;
      const creation = await storeCreateCreation(db, {
        workspaceId,
        kind: "sequence",
        name: input.name.trim(),
      });
      await storeSaveRevision(db, {
        creationId: creation.id,
        body: input.body,
        gameVersion: input.gameVersion,
        gseVersionEmitted: EMITTED_GSE_VERSION,
        source: "wizard",
      });
      await refresh();
      return creation;
    },
    [refresh],
  );

  return {
    status,
    error,
    active,
    trashed,
    create,
    importCreation,
    rename,
    remove,
    restore,
    loadRevisions,
    loadBody,
    loadRevisionBody,
    restoreRevision,
    saveBody,
    saveBundle,
  };
}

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

import {
  createCreation as storeCreateCreation,
  createWorkspaceDatabase,
  ensureDefaultWorkspace,
  listCreations,
  listRevisions as storeListRevisions,
  renameCreation as storeRenameCreation,
  restoreCreation as storeRestoreCreation,
  softDeleteCreation as storeSoftDeleteCreation,
  type CreationKind,
  type CreationRecord,
  type RevisionRecord,
  type WorkspaceDatabase,
} from "@/lib/store";

export type WorkspaceStatus = "loading" | "ready" | "error";

export interface UseWorkspaceResult {
  status: WorkspaceStatus;
  error: string | null;
  /** Active (not soft-deleted) creations, sorted by name. */
  active: CreationRecord[];
  /** Soft-deleted creations, sorted by name — the trash. */
  trashed: CreationRecord[];
  create(input: { kind: CreationKind; name: string }): Promise<CreationRecord | undefined>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  /**
   * Every revision of a creation, oldest first (the read the history/diff view
   * arranges). Read-only: revisions are immutable, so this never writes.
   */
  loadRevisions(creationId: string): Promise<RevisionRecord[]>;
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

  return { status, error, active, trashed, create, rename, remove, restore, loadRevisions };
}

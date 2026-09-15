"use client";

import { useState } from "react";

import { useWorkspace } from "@/lib/workspace/use-workspace";
import type { WorkspaceDatabase } from "@/lib/store";

import { CollectionsTree } from "./CollectionsTree";
import { CreateCreationForm } from "./CreateCreationForm";
import { RevisionHistoryPanel } from "./RevisionHistoryPanel";
import { TrashList } from "./TrashList";

export interface WorkspaceViewProps {
  /**
   * Test seam: inject a `fake-indexeddb`-backed database. The app leaves this
   * undefined so the hook opens the browser's IndexedDB.
   */
  makeDb?: () => WorkspaceDatabase;
}

/**
 * The workspace shell (M2-02): create a creation, see the collections tree
 * grouped by kind, rename, soft-delete and restore. All storage goes through
 * `useWorkspace`; this component holds no persistence logic of its own.
 *
 * Out of scope by design (seams left, not filled): the block editor (M2-03)
 * opens a creation, the AIO wizard (M4) is another way to create one.
 */
export function WorkspaceView({ makeDb }: WorkspaceViewProps) {
  // `makeDb` is undefined in the app (the hook opens the browser's IndexedDB)
  // and injected by tests. It never changes across a mount, so calling the hook
  // unconditionally with it obeys the rules of hooks.
  const workspace = useWorkspace(makeDb);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const historyCreation = workspace.active.find((c) => c.id === historyId) ?? null;

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Workspace</h1>
        <p className="mt-2 max-w-2xl text-sm text-fg-muted">
          Your sequences, collections, variables and macros live here on this device — no account
          needed. Everything is kept as immutable revisions, so you can always come back and revise.
        </p>
      </header>

      <section aria-labelledby="create-heading" className="mb-8">
        <h2 id="create-heading" className="sr-only">
          Create
        </h2>
        <CreateCreationForm onCreate={workspace.create} />
      </section>

      {workspace.status === "loading" ? (
        <p data-testid="workspace-loading" className="text-sm text-fg-muted">
          Opening your workspace…
        </p>
      ) : null}

      {workspace.status === "error" ? (
        <p
          role="alert"
          data-testid="workspace-error"
          className="rounded-md border border-danger bg-surface p-4 text-sm text-danger"
        >
          {workspace.error ?? "Something went wrong opening your workspace."}
        </p>
      ) : null}

      {workspace.status === "ready" ? (
        <div className="space-y-8">
          <section aria-labelledby="tree-heading">
            <h2 id="tree-heading" className="sr-only">
              Your creations
            </h2>
            <CollectionsTree
              creations={workspace.active}
              onRename={workspace.rename}
              onDelete={workspace.remove}
              onViewHistory={setHistoryId}
            />
          </section>
          {historyCreation ? (
            <section aria-labelledby="revision-history-heading">
              <RevisionHistoryPanel
                key={historyCreation.id}
                creation={historyCreation}
                loadRevisions={workspace.loadRevisions}
                onClose={() => setHistoryId(null)}
              />
            </section>
          ) : null}
          <TrashList creations={workspace.trashed} onRestore={workspace.restore} />
        </div>
      ) : null}
    </main>
  );
}

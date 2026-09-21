"use client";

import Link from "next/link";
import { useCallback, useState } from "react";

import type { Sequence } from "@gse/core";

import { BlockEditor } from "@/components/editor/BlockEditor";
import { WizardModal, type WizardSaveInput } from "@/components/wizard/WizardModal";
import { useWorkspace } from "@/lib/workspace/use-workspace";
import { usePreferences } from "@/lib/store/use-preferences";
import type { RevisionRecord, WorkspaceDatabase } from "@/lib/store";

import { CollectionsTree } from "./CollectionsTree";
import { CreateCreationForm } from "./CreateCreationForm";
import { ExportPanel } from "./ExportPanel";
import { ImportBox } from "./ImportBox";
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
 * Two complementary seams hang off a creation row: `onOpen` opens the block
 * editor (M2-03), `onViewHistory` opens the revision history panel (M2-05). The
 * AIO wizard (M4) is another way to create one.
 */
export function WorkspaceView({ makeDb }: WorkspaceViewProps) {
  // `makeDb` is undefined in the app (the hook opens the browser's IndexedDB)
  // and injected by tests. It never changes across a mount, so calling the hook
  // unconditionally with it obeys the rules of hooks.
  const workspace = useWorkspace(makeDb);
  // Local-first preferences and character roster (M9-05). Shares the same local
  // database as the workspace (the default name, or the test-injected one), so
  // the wizard resumes the last spec/level/habits and offers saved characters.
  // No account, no Supabase — ADR-0006.
  const preferences = usePreferences(makeDb);
  const [openId, setOpenId] = useState<string | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [exportId, setExportId] = useState<string | null>(null);
  // When set, the export panel exports this specific revision rather than the
  // creation's current one (M9-02). Cleared whenever the export target changes.
  const [exportRevisionId, setExportRevisionId] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  // The AIO wizard's save seam (M4-01): wrap the bundle's Sequence model into a
  // new immutable revision under a fresh creation. Kept additive and distinct
  // from the import/export seam (M2-04) so a rebase stays trivial.
  const saveBundle = useCallback(
    async ({ name, outcome }: WizardSaveInput) => {
      const creation = await workspace.saveBundle({
        name,
        body: outcome.bundle.sequence,
        gameVersion: outcome.gameVersion,
      });
      if (!creation) {
        throw new Error("The workspace is still opening — try again in a moment.");
      }
    },
    [workspace],
  );

  const openCreation = workspace.active.find((c) => c.id === openId) ?? null;
  const historyCreation = workspace.active.find((c) => c.id === historyId) ?? null;
  const exportCreation = workspace.active.find((c) => c.id === exportId) ?? null;

  const loadExportBody = useCallback(async () => {
    if (exportRevisionId) {
      const body = await workspace.loadRevisionBody(exportRevisionId);
      return body ?? null;
    }
    if (!exportId) return null;
    const body = await workspace.loadBody(exportId);
    return body ?? null;
  }, [exportId, exportRevisionId, workspace]);

  // Open the export panel for the current creation's latest revision (tree control).
  const openLatestExport = useCallback((id: string) => {
    setExportRevisionId(null);
    setExportId(id);
  }, []);

  // Open the export panel for one specific revision (history panel control).
  const openRevisionExport = useCallback(
    (revision: RevisionRecord) => {
      setExportRevisionId(revision.id);
      setExportId(historyId);
    },
    [historyId],
  );

  const closeExport = useCallback(() => {
    setExportId(null);
    setExportRevisionId(null);
  }, []);

  const restoreRevision = useCallback(
    (revisionId: string) => {
      if (!historyId) return Promise.resolve();
      return workspace.restoreRevision(historyId, revisionId);
    },
    [historyId, workspace],
  );

  const loadBody = useCallback(async () => {
    if (!openId) return null;
    const body = await workspace.loadBody(openId);
    return (body ?? null) as Sequence | null;
  }, [openId, workspace]);

  const saveBody = useCallback(
    async (body: Sequence) => {
      if (!openId) return;
      await workspace.saveBody(openId, body);
    },
    [openId, workspace],
  );

  if (openCreation && openCreation.kind === "sequence") {
    return (
      <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
        {/* `key` remounts the editor when a different creation is opened. */}
        <BlockEditor
          key={openCreation.id}
          creationName={openCreation.name}
          load={loadBody}
          save={saveBody}
          onClose={() => setOpenId(null)}
          clickRateMs={preferences.clickRateMs ?? undefined}
          onClickRateChange={preferences.saveClickRate}
        />
      </main>
    );
  }

  if (openCreation) {
    return (
      <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
        <button
          type="button"
          onClick={() => setOpenId(null)}
          className="mb-3 text-xs text-fg-muted hover:text-fg"
        >
          ← Back to workspace
        </button>
        <p
          data-testid="editor-unsupported"
          className="rounded-md border border-line bg-surface p-4 text-sm text-fg-muted"
        >
          The block editor is for sequences. Editing a {openCreation.kind} is coming later; your{" "}
          {openCreation.kind} is safe and unchanged.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-5 py-12 sm:px-8">
      <header className="mb-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Workspace</h1>
        <p className="mt-2 max-w-2xl text-sm text-fg-muted">
          Your sequences, collections, variables and macros live here on this device — no account
          needed. Everything is kept as immutable revisions, so you can always come back and revise.
        </p>
        <p className="mt-2 text-sm text-fg-muted">
          Want an ordinary WoW macro instead of a GSE sequence?{" "}
          <Link
            href="/macros"
            data-testid="macros-link"
            className="font-medium text-accent hover:underline"
          >
            Open the plain macro builder
          </Link>
          .
        </p>
      </header>

      <section aria-labelledby="create-heading" className="mb-8 grid gap-4 lg:grid-cols-2">
        <h2 id="create-heading" className="sr-only">
          Create or import
        </h2>
        <CreateCreationForm onCreate={workspace.create} />
        <ImportBox onImport={workspace.importCreation} />
        <div className="lg:col-span-2">
          <button
            type="button"
            data-testid="wizard-launch"
            onClick={() => setWizardOpen(true)}
            className="rounded-md border border-line bg-background px-4 py-2 text-sm font-semibold text-fg hover:border-accent"
          >
            Build a rotation with the wizard
          </button>
        </div>
      </section>

      <WizardModal
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onSave={saveBundle}
        wizardDefaults={preferences.wizardDefaults}
        onWizardDefaultsChange={preferences.saveWizardDefaults}
        savedCharacters={preferences.characters}
        onSaveCharacter={preferences.saveCharacter}
        onRemoveCharacter={preferences.removeCharacter}
      />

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
              onOpen={setOpenId}
              onViewHistory={setHistoryId}
              onExport={openLatestExport}
            />
          </section>
          {exportCreation ? (
            <section aria-labelledby="export-heading">
              <ExportPanel
                key={exportRevisionId ?? exportCreation.id}
                creationName={
                  exportRevisionId
                    ? `${exportCreation.name} · revision #${exportRevisionId.slice(0, 8)}`
                    : exportCreation.name
                }
                load={loadExportBody}
                onClose={closeExport}
              />
            </section>
          ) : null}
          {historyCreation ? (
            <section aria-labelledby="revision-history-heading">
              <RevisionHistoryPanel
                key={historyCreation.id}
                creation={historyCreation}
                loadRevisions={workspace.loadRevisions}
                onRestore={restoreRevision}
                onExport={openRevisionExport}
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

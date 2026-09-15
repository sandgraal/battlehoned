"use client";

import { useEffect, useRef, useState } from "react";

import type { CreationRecord } from "@/lib/store";

export interface CreationRowProps {
  creation: CreationRecord;
  onRename(id: string, name: string): Promise<unknown> | void;
  onDelete(id: string): Promise<unknown> | void;
  /**
   * Seam for the block editor (M2-03): opening a creation. Undefined for now,
   * which renders the name as static text instead of a control.
   */
  onOpen?(id: string): void;
  /**
   * Seam for the revision history/diff view (M2-05): a separate entry from
   * `onOpen` so the editor and history never contend for the same control.
   * Undefined hides the button.
   */
  onViewHistory?(id: string): void;
  /**
   * Seam for the export panel (M2-04): a separate entry from `onOpen` so
   * exporting and editing never contend for the same control. Undefined hides
   * the button.
   */
  onExport?(id: string): void;
}

/**
 * A single creation in the tree, with inline rename and soft-delete. Rename
 * edits only the creation's `name`; the creation's revisions are immutable and
 * never touched here.
 */
export function CreationRow({
  creation,
  onRename,
  onDelete,
  onOpen,
  onViewHistory,
  onExport,
}: CreationRowProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(creation.name);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  function startEditing() {
    setDraft(creation.name);
    setError(null);
    setEditing(true);
  }

  async function commit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setError("Name cannot be empty.");
      return;
    }
    await onRename(creation.id, trimmed);
    setEditing(false);
  }

  if (editing) {
    return (
      <li
        data-testid="creation-row"
        data-creation-id={creation.id}
        data-kind={creation.kind}
        className="bg-surface px-3 py-2"
      >
        <form onSubmit={commit} className="flex items-center gap-2">
          <input
            ref={inputRef}
            aria-label={`New name for ${creation.name}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setEditing(false);
            }}
            className="flex-1 rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
          />
          <button
            type="submit"
            className="rounded-md bg-accent px-3 py-1 text-xs font-semibold text-background"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setEditing(false)}
            className="rounded-md border border-line px-3 py-1 text-xs text-fg-muted"
          >
            Cancel
          </button>
          {error ? (
            <span role="alert" className="text-xs text-danger">
              {error}
            </span>
          ) : null}
        </form>
      </li>
    );
  }

  return (
    <li
      data-testid="creation-row"
      data-creation-id={creation.id}
      data-kind={creation.kind}
      className="flex items-center justify-between gap-3 bg-surface px-3 py-2"
    >
      {onOpen ? (
        <button
          type="button"
          onClick={() => onOpen(creation.id)}
          data-testid="creation-name"
          className="truncate text-left text-sm text-fg hover:underline"
        >
          {creation.name}
        </button>
      ) : (
        <span data-testid="creation-name" className="truncate text-sm text-fg">
          {creation.name}
        </span>
      )}
      <span className="flex shrink-0 items-center gap-2">
        {onExport ? (
          <button
            type="button"
            onClick={() => onExport(creation.id)}
            aria-label={`Export ${creation.name}`}
            className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg"
          >
            Export
          </button>
        ) : null}
        {onViewHistory ? (
          <button
            type="button"
            onClick={() => onViewHistory(creation.id)}
            aria-label={`Revision history for ${creation.name}`}
            className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg"
          >
            History
          </button>
        ) : null}
        <button
          type="button"
          onClick={startEditing}
          aria-label={`Rename ${creation.name}`}
          className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg"
        >
          Rename
        </button>
        <button
          type="button"
          onClick={() => onDelete(creation.id)}
          aria-label={`Move ${creation.name} to trash`}
          className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-danger"
        >
          Delete
        </button>
      </span>
    </li>
  );
}

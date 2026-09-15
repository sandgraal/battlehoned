"use client";

import type { CreationRecord } from "@/lib/store";
import { KIND_META } from "@/lib/workspace/kinds";

export interface TrashListProps {
  creations: CreationRecord[];
  onRestore(id: string): Promise<unknown> | void;
}

/**
 * Soft-deleted creations, kept so a delete can be undone. The section is hidden
 * entirely when the trash is empty. Restoring clears `deletedAt`; the creation
 * and its immutable revisions were never removed.
 */
export function TrashList({ creations, onRestore }: TrashListProps) {
  if (creations.length === 0) return null;

  return (
    <section data-testid="trash" aria-label="Trash" className="space-y-2">
      <div className="flex items-baseline justify-between gap-2 border-b border-line pb-1">
        <h3 className="text-sm font-semibold tracking-wide text-fg-muted uppercase">Trash</h3>
        <span className="text-xs text-fg-muted">{creations.length}</span>
      </div>
      <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-line bg-line">
        {creations.map((creation) => (
          <li
            key={creation.id}
            data-testid="trash-row"
            data-creation-id={creation.id}
            data-kind={creation.kind}
            className="flex items-center justify-between gap-3 bg-surface px-3 py-2"
          >
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-sm text-fg-muted line-through">{creation.name}</span>
              <span className="shrink-0 text-xs text-fg-muted">
                {KIND_META[creation.kind].singular}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onRestore(creation.id)}
              aria-label={`Restore ${creation.name}`}
              className="shrink-0 rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg"
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

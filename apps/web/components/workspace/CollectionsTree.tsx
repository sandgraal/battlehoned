"use client";

import type { CreationRecord } from "@/lib/store";
import { CREATION_KINDS, KIND_META } from "@/lib/workspace/kinds";

import { CreationRow } from "./CreationRow";

export interface CollectionsTreeProps {
  creations: CreationRecord[];
  onRename(id: string, name: string): Promise<unknown> | void;
  onDelete(id: string): Promise<unknown> | void;
  onOpen?(id: string): void;
  /** Seam for the revision history/diff view (M2-05); passed through to each row. */
  onViewHistory?(id: string): void;
  /** Seam for the export panel (M2-04); passed through to each row. */
  onExport?(id: string): void;
}

/**
 * The collections tree: active creations grouped by kind, in the fixed order
 * `CREATION_KINDS`. A group only renders when it has at least one creation, so
 * the tree stays quiet until the player has made something of that kind.
 */
export function CollectionsTree({
  creations,
  onRename,
  onDelete,
  onOpen,
  onViewHistory,
  onExport,
}: CollectionsTreeProps) {
  if (creations.length === 0) {
    return (
      <p
        data-testid="tree-empty"
        className="rounded-md border border-line bg-surface p-4 text-sm text-fg-muted"
      >
        Nothing here yet. Create a sequence, collection, variable or macro to get started.
      </p>
    );
  }

  const byKind = CREATION_KINDS.map((kind) => ({
    kind,
    items: creations.filter((c) => c.kind === kind),
  })).filter((group) => group.items.length > 0);

  return (
    <div data-testid="collections-tree" className="space-y-6">
      {byKind.map(({ kind, items }) => {
        const meta = KIND_META[kind];
        return (
          <section key={kind} data-testid="tree-group" data-kind={kind} aria-label={meta.plural}>
            <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-line pb-1">
              <h3 className="text-sm font-semibold tracking-wide uppercase">{meta.plural}</h3>
              <span className="text-xs text-fg-muted">{items.length}</span>
            </div>
            <ul className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-line bg-line">
              {items.map((creation) => (
                <CreationRow
                  key={creation.id}
                  creation={creation}
                  onRename={onRename}
                  onDelete={onDelete}
                  onOpen={onOpen}
                  onViewHistory={onViewHistory}
                  onExport={onExport}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

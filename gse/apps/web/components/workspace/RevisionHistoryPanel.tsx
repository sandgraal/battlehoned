"use client";

import { useEffect, useMemo, useState } from "react";

import type { CreationRecord, RevisionRecord } from "@/lib/store";
import { diffModels, type ChangeRole, type StructuralChange } from "@/lib/workspace/revision-diff";
import { buildRevisionHistory, type RevisionHistory } from "@/lib/workspace/revision-history";

export interface RevisionHistoryPanelProps {
  creation: CreationRecord;
  /** Reads a creation's revisions; injected by the workspace hook (or a test). */
  loadRevisions(creationId: string): Promise<RevisionRecord[]>;
  /**
   * Restore an older revision as the creation's current one (M9-02). The store
   * keeps immutability: it re-saves the old body (which dedupes onto the
   * existing row) and moves the current pointer — no revision is edited or
   * deleted. Resolves once the current pointer has moved.
   */
  onRestore(revisionId: string): void | Promise<void>;
  /** Export one specific revision's stored body (M9-02). */
  onExport(revision: RevisionRecord): void;
  onClose(): void;
}

type Status = "loading" | "ready" | "error";

const ROLE_LABEL: Record<ChangeRole, string> = {
  version: "Version tab",
  block: "Block",
  member: "Collection member",
  field: "Field",
};

const ROLE_ORDER: ChangeRole[] = ["version", "block", "member", "field"];

const KIND_LABEL = { added: "Added", removed: "Removed", changed: "Changed" } as const;

function shortId(id: string): string {
  return id.slice(0, 8);
}

function savedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function preview(value: unknown): string {
  if (value === undefined) return "—";
  if (typeof value === "string") return value;
  const json = JSON.stringify(value);
  if (json === undefined) return String(value);
  return json.length > 160 ? `${json.slice(0, 157)}…` : json;
}

function optionLabel(revision: RevisionRecord): string {
  return `#${shortId(revision.id)} · ${revision.source} · ${savedAt(revision.createdAt)}`;
}

export function RevisionHistoryPanel({
  creation,
  loadRevisions,
  onRestore,
  onExport,
  onClose,
}: RevisionHistoryPanelProps) {
  const [status, setStatus] = useState<Status>("loading");
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  // `null` means "use the default"; a set value is the player's explicit choice.
  const [fromSel, setFromSel] = useState<string | null>(null);
  const [toSel, setToSel] = useState<string | null>(null);

  // `status` starts at "loading"; the panel is mounted per creation
  // (`key={creation.id}` at the call site), so a switch remounts fresh rather
  // than needing a synchronous reset here.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const rows = await loadRevisions(creation.id);
        if (cancelled) return;
        setRevisions(rows);
        setStatus("ready");
      } catch {
        if (!cancelled) setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [creation.id, loadRevisions]);

  const history: RevisionHistory = useMemo(
    () => buildRevisionHistory(revisions, creation.latestRevisionId),
    [revisions, creation.latestRevisionId],
  );

  const byId = useMemo(() => new Map(revisions.map((r) => [r.id, r])), [revisions]);

  // The default comparison is "the newest change": newest vs its parent. It is
  // derived during render (never written into state from an effect), so the two
  // dropdowns start meaningful without a cascading re-render, and a stale
  // selection from a previous creation falls back to the default.
  const defaults = useMemo(() => {
    if (history.nodes.length < 2) {
      return { from: null as string | null, to: history.nodes[0]?.revision.id ?? null };
    }
    const newest = history.nodes[0]!.revision;
    const parentId =
      newest.parentRevisionId && byId.has(newest.parentRevisionId)
        ? newest.parentRevisionId
        : history.nodes[1]!.revision.id;
    return { from: parentId, to: newest.id };
  }, [history, byId]);

  const fromId = fromSel && byId.has(fromSel) ? fromSel : defaults.from;
  const toId = toSel && byId.has(toSel) ? toSel : defaults.to;
  const from = fromId ? byId.get(fromId) : undefined;
  const to = toId ? byId.get(toId) : undefined;
  const diff = useMemo(() => (from && to ? diffModels(from.body, to.body) : null), [from, to]);

  const grouped = useMemo(() => {
    if (!diff) return [];
    return ROLE_ORDER.map((role) => ({
      role,
      changes: diff.changes.filter((c) => c.role === role),
    })).filter((g) => g.changes.length > 0);
  }, [diff]);

  async function handleRestore(revisionId: string) {
    setRestoringId(revisionId);
    try {
      await onRestore(revisionId);
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <section
      role="dialog"
      aria-modal="true"
      aria-labelledby="revision-history-heading"
      data-testid="revision-history"
      className="rounded-md border border-line bg-surface p-5"
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 id="revision-history-heading" className="text-lg font-semibold tracking-tight">
            History — {creation.name}
          </h2>
          <p className="mt-1 text-sm text-fg-muted">
            A timeline of your saved revisions and a structural diff of the blocks, version tabs and
            fields that changed between two of them. Restoring an older revision brings its content
            back as the current one; because revisions are immutable, nothing here is ever edited or
            deleted. You can also export any single revision.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-line px-3 py-1 text-xs text-fg-muted hover:text-fg"
        >
          Close
        </button>
      </div>

      {status === "loading" ? (
        <p data-testid="revision-history-loading" className="text-sm text-fg-muted">
          Loading revisions…
        </p>
      ) : null}

      {status === "error" ? (
        <p
          role="alert"
          data-testid="revision-history-error"
          className="rounded-md border border-danger bg-surface p-4 text-sm text-danger"
        >
          Could not load this creation&rsquo;s revisions.
        </p>
      ) : null}

      {status === "ready" && history.nodes.length === 0 ? (
        <p data-testid="revision-history-empty" className="text-sm text-fg-muted">
          No revisions yet. Save this creation to start its history.
        </p>
      ) : null}

      {status === "ready" && history.nodes.length > 0 ? (
        <div className="space-y-6">
          <ol data-testid="revision-timeline" className="space-y-2">
            {history.nodes.map((node) => (
              <li
                key={node.revision.id}
                data-testid="revision-entry"
                data-revision-id={node.revision.id}
                className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-md border border-line bg-background px-3 py-2 text-sm"
              >
                <span className="font-mono text-xs text-fg-muted">
                  #{shortId(node.revision.id)}
                </span>
                <time dateTime={node.revision.createdAt} className="text-fg">
                  {savedAt(node.revision.createdAt)}
                </time>
                <span className="text-xs text-fg-muted">{node.revision.source}</span>
                <span className="text-xs text-fg-muted">game {node.revision.gameVersion}</span>
                {node.revision.note ? (
                  <span className="text-fg-muted">“{node.revision.note}”</span>
                ) : null}
                {node.isCurrent ? (
                  <span
                    data-testid="badge-current"
                    className="rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-background"
                  >
                    current
                  </span>
                ) : null}
                {node.isRoot ? (
                  <span
                    data-testid="badge-root"
                    className="rounded-full border border-line px-2 py-0.5 text-[10px] text-fg-muted"
                  >
                    first save
                  </span>
                ) : null}
                {node.isBranchPoint ? (
                  <span
                    data-testid="badge-branch"
                    className="rounded-full border border-line px-2 py-0.5 text-[10px] text-fg-muted"
                  >
                    branch point ({node.childIds.length})
                  </span>
                ) : null}
                <span className="ml-auto flex shrink-0 items-center gap-2">
                  {node.isCurrent ? null : (
                    <button
                      type="button"
                      data-testid="restore-revision"
                      data-revision-id={node.revision.id}
                      disabled={restoringId !== null}
                      onClick={() => handleRestore(node.revision.id)}
                      aria-label={`Restore revision #${shortId(node.revision.id)}`}
                      className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {restoringId === node.revision.id ? "Restoring…" : "Restore"}
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="export-revision"
                    data-revision-id={node.revision.id}
                    onClick={() => onExport(node.revision)}
                    aria-label={`Export revision #${shortId(node.revision.id)}`}
                    className="rounded-md border border-line px-2 py-1 text-xs text-fg-muted hover:text-fg"
                  >
                    Export
                  </button>
                </span>
              </li>
            ))}
          </ol>

          {history.nodes.length < 2 ? (
            <p data-testid="diff-needs-two" className="text-sm text-fg-muted">
              Save another revision to compare two versions.
            </p>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-end gap-4">
                <label className="flex flex-col gap-1 text-xs text-fg-muted">
                  Compare from
                  <select
                    data-testid="diff-from"
                    value={fromId ?? ""}
                    onChange={(event) => setFromSel(event.target.value)}
                    className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
                  >
                    {revisions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {optionLabel(r)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-fg-muted">
                  to
                  <select
                    data-testid="diff-to"
                    value={toId ?? ""}
                    onChange={(event) => setToSel(event.target.value)}
                    className="rounded-md border border-line bg-background px-2 py-1 text-sm text-fg"
                  >
                    {revisions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {optionLabel(r)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {diff && diff.identical ? (
                <p data-testid="diff-identical" className="text-sm text-fg-muted">
                  These two revisions have identical content.
                </p>
              ) : null}

              {diff && !diff.identical ? (
                <div data-testid="diff-changes" className="space-y-4">
                  {grouped.map((group) => (
                    <div key={group.role}>
                      <h3 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">
                        {ROLE_LABEL[group.role]}
                      </h3>
                      <ul className="space-y-1">
                        {group.changes.map((change) => (
                          <ChangeRow key={`${change.kind}:${change.dottedPath}`} change={change} />
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

function ChangeRow({ change }: { change: StructuralChange }) {
  return (
    <li
      data-testid="diff-change"
      data-kind={change.kind}
      data-role={change.role}
      data-path={change.dottedPath}
      className="rounded-md border border-line bg-background px-3 py-2 text-sm"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <span
          className="rounded-full border border-line px-2 py-0.5 text-[10px] font-semibold text-fg-muted"
          data-testid="change-kind"
        >
          {KIND_LABEL[change.kind]}
        </span>
        <span className="font-mono text-xs text-fg">{change.dottedPath}</span>
        {change.unknownField ? (
          <span
            data-testid="badge-unknown-field"
            className="rounded-full border border-line px-2 py-0.5 text-[10px] text-fg-muted"
            title="A field we do not model, preserved from your import"
          >
            preserved field
          </span>
        ) : null}
      </div>
      {change.kind === "changed" ? (
        <p className="mt-1 font-mono text-xs text-fg-muted">
          <span data-testid="change-before">{preview(change.before)}</span>
          {" → "}
          <span data-testid="change-after">{preview(change.after)}</span>
        </p>
      ) : (
        <p className="mt-1 font-mono text-xs text-fg-muted">
          {preview(change.kind === "added" ? change.after : change.before)}
        </p>
      )}
    </li>
  );
}

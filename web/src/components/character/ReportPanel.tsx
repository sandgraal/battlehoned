import type { ReactNode } from "react";

import { formatDate } from "@/lib/format";
import { kindSlug, type PageKind } from "@/lib/reports";

/** The command a kind is the `--json` report of: the kind is the command's words. */
export function reportCommand(kind: PageKind): string {
  return `wowlab ${kind}`;
}

/** When a report was synced, or that it was not. */
export function SyncedLine({ synced, kind }: { synced: string | null; kind: PageKind }) {
  if (synced === null) return null;
  return (
    <p className="synced" data-testid={`synced-${kindSlug(kind)}`}>
      <span className="synced-dot" aria-hidden="true" />
      Synced <time dateTime={synced}>{formatDate(synced)}</time>
    </p>
  );
}

export function NotSynced({ kind, unreadable }: { kind: PageKind; unreadable: boolean }) {
  return (
    <div className="not-synced" data-testid={`not-synced-${kindSlug(kind)}`}>
      {unreadable ? (
        <p>
          <strong>This report could not be read.</strong> The companion sent a{" "}
          <code>{reportCommand(kind)}</code> report in a shape this page does not know. It shows
          again after the next sync with a current companion.
        </p>
      ) : (
        <p>
          <strong>Not synced yet.</strong> This panel fills in when the companion sends this
          character&apos;s <code>{reportCommand(kind)}</code> report, after your next logout with
          the reports scope turned on.
        </p>
      )}
    </div>
  );
}

/**
 * A panel drawn from one synced report: its title, when the report was
 * synced, and its body; or, with no report, a plain "not synced yet".
 */
export function ReportPanel({
  id,
  title,
  kind,
  synced,
  unreadable = false,
  className,
  actions,
  children,
}: {
  id: string;
  title: string;
  kind: PageKind;
  synced: string | null;
  unreadable?: boolean;
  className?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  const has = synced !== null && !unreadable;
  return (
    <section
      id={id}
      className={`panel report-panel${className ? ` ${className}` : ""}`}
      aria-labelledby={`${id}-title`}
      data-testid={`panel-${kindSlug(kind)}`}
    >
      <header className="report-head">
        <h2 id={`${id}-title`}>{title}</h2>
        {has && actions ? <div className="report-actions">{actions}</div> : null}
      </header>
      <SyncedLine synced={has ? synced : null} kind={kind} />
      {has ? children : <NotSynced kind={kind} unreadable={unreadable} />}
    </section>
  );
}

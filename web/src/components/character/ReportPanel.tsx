import type { ReactNode } from "react";

import { formatDate } from "@/lib/format";
import type { ReportKind } from "@/lib/reports";

/** The command each kind is the `--json` report of, for the panel's footnote. */
export const REPORT_COMMAND: Record<ReportKind, string> = {
  "char-gear": "wowlab char gear",
  "char-twink": "wowlab char twink",
  "talents-char": "wowlab talents char",
  "char-spells": "wowlab char spells",
  "char-simc": "wowlab char simc",
  "char-history": "wowlab char history",
};

/** When a report was synced, or that it was not. */
export function SyncedLine({ synced, kind }: { synced: string | null; kind: ReportKind }) {
  if (synced === null) return null;
  return (
    <p className="synced" data-testid={`synced-${kind}`}>
      <span className="synced-dot" aria-hidden="true" />
      Synced <time dateTime={synced}>{formatDate(synced)}</time>
    </p>
  );
}

export function NotSynced({ kind, unreadable }: { kind: ReportKind; unreadable: boolean }) {
  return (
    <div className="not-synced" data-testid={`not-synced-${kind}`}>
      {unreadable ? (
        <p>
          <strong>This report could not be read.</strong> The companion sent a{" "}
          <code>{REPORT_COMMAND[kind]}</code> report in a shape this page does not know. It shows
          again after the next sync with a current companion.
        </p>
      ) : (
        <p>
          <strong>Not synced yet.</strong> This panel fills in when the companion sends this
          character&apos;s <code>{REPORT_COMMAND[kind]}</code> report, after your next logout with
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
  kind: ReportKind;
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
      data-testid={`panel-${kind}`}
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

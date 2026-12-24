import type { ReactNode } from "react";

import { formatDate } from "@/lib/format";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { LocalTime } from "@/components/ui/LocalTime";
import { UNREADABLE, needsAddon, needsTables, notSent, whatOf } from "@/lib/syncwords";
import { kindSlug, type PageKind } from "@/lib/reports";

/** When a report was last sent (an unchanged one is not sent again), or nothing with none. */
export function SyncedLine({ synced, kind, local = false }: { synced: string | null; kind: PageKind; local?: boolean }) {
  if (synced === null) return null;
  return (
    <p className="synced" data-testid={`synced-${kindSlug(kind)}`}>
      <span className="synced-dot" aria-hidden="true" />
      Last sent {local ? <LocalTime iso={synced} /> : <time dateTime={synced}>{formatDate(synced)}</time>}
    </p>
  );
}

export function NotSynced({
  kind,
  unreadable,
  character = null,
}: {
  kind: PageKind;
  unreadable: boolean;
  /** The character folder the page knows; null: the commands say NAME. */
  character?: string | null;
}) {
  return (
    <div className="not-synced" data-testid={`not-synced-${kindSlug(kind)}`}>
      {unreadable ? (
        <p>
          <strong>This could not be read.</strong> {UNREADABLE}
        </p>
      ) : (
        <SyncSteps
          scope="reports"
          says={notSent(whatOf(kind))}
          character={character}
          tables={needsTables(kind)}
          addon={needsAddon(kind)}
        />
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
  character = null,
  className,
  actions,
  children,
}: {
  id: string;
  title: string;
  kind: PageKind;
  synced: string | null;
  unreadable?: boolean;
  /** The character folder the page knows, for the commands. */
  character?: string | null;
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
      {has ? children : <NotSynced kind={kind} unreadable={unreadable} character={character} />}
    </section>
  );
}

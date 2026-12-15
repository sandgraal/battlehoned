import type { ReactNode } from "react";

import { SyncedAt } from "./SyncedAt";

/** One card of a page, with its title and, for synced data, its age. */
export function Panel({
  id,
  title,
  synced,
  className,
  children,
}: {
  id?: string;
  title: string;
  /** Leave out for a panel that shows no synced data. */
  synced?: string | null;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className={className ? `panel ${className}` : "panel"} aria-label={title}>
      <div className="panel-head">
        <h2>{title}</h2>
        {synced !== undefined ? <SyncedAt at={synced} /> : null}
      </div>
      {children}
    </section>
  );
}

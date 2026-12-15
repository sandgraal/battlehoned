import type { AddonRow, Chip, FlavorView } from "@/lib/addons";

import { CommandList, CommandsFold } from "./Commands";
import styles from "./addons.module.css";

const CHIP_CLASS: Record<Chip["kind"], string | undefined> = {
  ok: styles.chipOk,
  error: styles.chipError,
  unchecked: styles.chipUnchecked,
  needs: styles.chipNeeds,
  late: styles.chipLate,
  flagged: styles.chipFlagged,
  partial: styles.chipUnchecked,
  clean: styles.chipClean,
  update: styles.chipUpdate,
};

export function StatusChip({ chip }: { chip: Chip }) {
  return (
    <span
      className={`${styles.chip} ${CHIP_CLASS[chip.kind] ?? ""}`}
      title={chip.title}
      data-chip={chip.kind}
    >
      {chip.text}
    </span>
  );
}

function Row({ row }: { row: AddonRow }) {
  return (
    <tr data-testid="addon-row" data-addon={row.name}>
      <th scope="row" data-label="Name" className={styles.nameCell}>
        <span className={styles.name}>{row.name}</span>
        {row.title ? (
          <small className={styles.subtitle}>{row.title}</small>
        ) : null}
      </th>
      <td data-label="Version" className="mono">
        {row.version ?? <span className="muted">—</span>}
      </td>
      <td data-label="Source">
        {row.source || <span className="muted">Not recorded</span>}
      </td>
      <td data-label="Status" className={styles.statusCell}>
        <span className={styles.chips}>
          {row.chips.map((c) => (
            <StatusChip key={`${c.kind}:${c.text}`} chip={c} />
          ))}
        </span>
        {row.scan ? (
          <details className={styles.flags} data-testid="scan-detail">
            <summary>{row.scan.summary}</summary>
            <ul>
              {row.scan.lines.map((line, i) => (
                // The scan's lines may repeat word for word; their place is their key.
                <li key={i}>{line}</li>
              ))}
            </ul>
            {row.scan.limits ? (
              <p className={styles.flagsLimits}>{row.scan.limits}</p>
            ) : null}
          </details>
        ) : null}
      </td>
      <td
        data-label="Size"
        className={`mono ${styles.right}`}
        title={row.sizeTitle || undefined}
      >
        {row.size}
      </td>
      <td
        data-label="Last changed"
        className="mono"
        title={row.changedTitle || undefined}
      >
        {row.changed}
      </td>
      <td data-label="Actions" className={styles.actionsCell}>
        <CommandsFold actions={row.actions} summary="Commands" />
      </td>
    </tr>
  );
}

/** One game folder's addons: the local page's table, the same columns. */
export function AddonsTable({ view }: { view: FlavorView }) {
  return (
    <div data-testid="addons-table-block" data-flavor={view.flavor}>
      <details className={styles.toolbar}>
        <summary>Commands for every addon in {view.flavor}</summary>
        <CommandList actions={view.toolbar} />
      </details>
      {view.tableSaid ? (
        <p className="muted" data-testid="addons-table-said">
          {view.tableSaid}
        </p>
      ) : null}
      {view.rows?.length ? (
        <div className={styles.scroll}>
          <table className={`table ${styles.table}`} data-testid="addons-table">
            <caption className={styles.unseen}>Addons in {view.flavor}</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Version</th>
                <th scope="col">Source</th>
                <th scope="col">Status</th>
                <th scope="col" className={styles.right}>
                  Size
                </th>
                <th scope="col" title="The newest file time on disk">
                  Last changed
                </th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((row) => (
                <Row key={row.path} row={row} />
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {view.scanSaid ? (
        <p className={`small muted ${styles.below}`} data-testid="scan-said">
          {view.scanSaid}
        </p>
      ) : null}
    </div>
  );
}

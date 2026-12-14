import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import type { CommandAction } from "@/lib/addons";

import { CopyCommand } from "./CopyCommand";
import styles from "./addons.module.css";

/** One action: what it does, its exact local command, and what to know. */
export function CommandItem({ action, labelled = true }: { action: CommandAction; labelled?: boolean }) {
  return (
    <li className={styles.action}>
      {labelled ? <span className={styles.actionLabel}>{action.label}</span> : null}
      <CopyCommand
        command={action.command}
        label={action.label}
        refused={action.refused}
        powershell={action.powershell}
        powershellRefused={action.powershellRefused}
      />
      {action.plan && !action.refused ? <ApplyOnMyPc plan={action.plan} /> : null}
      {action.note ? <span className={styles.actionNote}>{action.note}</span> : null}
    </li>
  );
}

export function CommandList({ actions }: { actions: CommandAction[] }) {
  if (!actions.length) return null;
  return (
    <ul className={styles.actions}>
      {actions.map((a) => (
        <CommandItem key={`${a.label}\u0000${a.command}`} action={a} />
      ))}
    </ul>
  );
}

/** A row's actions, folded so the table stays a table. */
export function CommandsFold({ actions, summary }: { actions: CommandAction[]; summary: string }) {
  if (!actions.length) return <span className="muted small">None</span>;
  return (
    <details className={styles.fold}>
      <summary>{summary}</summary>
      <CommandList actions={actions} />
    </details>
  );
}

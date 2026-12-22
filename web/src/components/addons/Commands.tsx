import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { ScopedApply } from "./PlanScope";
import { localCommand, type CommandAction } from "@/lib/addons";

import {
  flavorOf,
  isProfileList,
  pinnedAddon,
  planForCommand,
} from "./actionPlans";
import { CopyCommand } from "./CopyCommand";
import { RestoreCopy } from "./RestoreCopy";
import styles from "./addons.module.css";

/** An unpin next to every pin, which the page cannot tell is in force. */
export function withUnpin(actions: CommandAction[]): CommandAction[] {
  return actions.flatMap((a) => {
    const addon = pinnedAddon(a.command);
    const flavor = flavorOf(a.command);
    if (addon === null) return [a];
    const args = [
      "addons",
      "pin",
      "--off",
      ...(flavor ? [`--flavor=${flavor}`] : []),
      "--",
      addon,
    ];
    return [
      a,
      {
        label: `Unpin ${addon}`,
        ...localCommand(...args),
        note: "Update all then updates it again. Pins are kept in battlehoned's data folder; nothing in the game folder changes.",
      },
    ];
  });
}

/** One action: what it does, its exact local command, and what to know. */
export function CommandItem({
  action,
  labelled = true,
}: {
  action: CommandAction;
  labelled?: boolean;
}) {
  // `plan: null` was set on purpose by the page's own builder; unset, the command is read.
  const plan =
    action.plan !== undefined
      ? action.plan
      : action.refused
        ? null
        : planForCommand(action.command);
  return (
    <li className={styles.action}>
      {labelled ? (
        <span className={styles.actionLabel}>{action.label}</span>
      ) : null}
      <CopyCommand
        command={action.command}
        label={action.label}
        refused={action.refused}
        powershell={action.powershell}
        powershellRefused={action.powershellRefused}
      />
      {plan && !action.refused ? (
        action.plan !== undefined ? <ApplyOnMyPc plan={plan} /> : <ScopedApply plan={plan} />
      ) : null}
      {isProfileList(action.command) ? <RestoreCopy /> : null}
      {action.note ? (
        <span className={styles.actionNote}>{action.note}</span>
      ) : null}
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
export function CommandsFold({
  actions,
  summary,
}: {
  actions: CommandAction[];
  summary: string;
}) {
  if (!actions.length) return <span className="muted small">None</span>;
  return (
    <details className={styles.fold}>
      <summary>{summary}</summary>
      <CommandList actions={actions} />
    </details>
  );
}

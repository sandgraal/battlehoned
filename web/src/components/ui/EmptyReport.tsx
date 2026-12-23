import { needsAddon, type SyncScope } from "@/lib/syncwords";

import { LabAddonLink } from "./LabAddonLink";
import { LocalCommand } from "./LocalCommand";
import { SyncSteps } from "./SyncSteps";

/** A report the player has not synced (or that could not be read): what to run. */
export function EmptyReport({
  words,
  label,
  unreadable = false,
  scope = "reports",
  character = null,
}: {
  words: readonly string[];
  label: string;
  unreadable?: boolean;
  /** The sync scope that feeds this report; null: it is not a synced report, no steps. */
  scope?: SyncScope | null;
  /** The character folder the page knows, for the scopes command. */
  character?: string | null;
}) {
  return (
    <div className="empty-report" data-testid="empty-report">
      <p>
        {unreadable
          ? "This report was synced but could not be read. Update battlehoned on your computer and sync again. To see it there now:"
          : "Not synced yet. Or see it on your computer now:"}
      </p>
      <details className="backup-fold" data-testid="empty-report-advanced">
        <summary>Advanced: run it from a terminal</summary>
        <LocalCommand words={words} label={label} />
      </details>
      {unreadable || scope === null ? null : <SyncSteps scope={scope} character={character} subject="This panel" />}
      {!unreadable && needsAddon(words) ? <LabAddonLink /> : null}
    </div>
  );
}

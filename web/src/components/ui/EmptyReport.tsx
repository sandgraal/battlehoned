import { UNREADABLE, needsAddon, notSent, whatOf, type SyncScope } from "@/lib/syncwords";

import { InTerminal } from "./InTerminal";
import { LocalCommand } from "./LocalCommand";
import { SyncSteps } from "./SyncSteps";

/** A report the player has not sent (or that could not be read): what is missing and what to do. */
export function EmptyReport({
  words,
  label,
  unreadable = false,
  scope = "reports",
  character = null,
  what = whatOf(words),
  sends = false,
}: {
  words: readonly string[];
  label: string;
  unreadable?: boolean;
  /** The sync scope that feeds this report; null: it is not a synced report, no steps. */
  scope?: SyncScope | null;
  /** The character folder the page knows, for the scopes command. */
  character?: string | null;
  /** What is missing, where the command's own name for it would be wrong. */
  what?: string;
  /** The command sends the report rather than printing it: it is not offered as a way to see it. */
  sends?: boolean;
}) {
  const own = (
    <>
      {sends ? null : <p className="small">To see it on your computer now:</p>}
      <LocalCommand words={words} label={label} />
    </>
  );
  return (
    <div className="empty-report" data-testid="empty-report">
      {unreadable || scope === null ? (
        <>
          <p>{unreadable ? `This could not be read. ${UNREADABLE}` : notSent(what)}</p>
          <InTerminal>{own}</InTerminal>
        </>
      ) : (
        <SyncSteps scope={scope} what={what} character={character} addon={needsAddon(words)}>
          {/* The steps below end with the send: it is not printed twice. */}
          {sends ? null : own}
        </SyncSteps>
      )}
    </div>
  );
}

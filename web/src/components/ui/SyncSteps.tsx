import { FIRST_SEND, TABLES_WHAT, fedBy, scopeWords, sendWords, tablesWords, type SyncScope } from "@/lib/syncwords";

import { LocalCommand } from "./LocalCommand";
import { SetupNote } from "./SetupNote";

/**
 * What to run when a panel has nothing synced: the scope it needs, the two
 * commands, and that the first send asks first. `character` is the folder the
 * page knows (else the command says NAME).
 */
export function SyncSteps({
  scope,
  character = null,
  subject = "This",
  tables = false,
}: {
  scope: SyncScope;
  character?: string | null;
  subject?: string;
  /** The report is built from game tables: add the one download first. */
  tables?: boolean;
}) {
  return (
    <div className="sync-steps" data-testid="sync-steps" data-scope={scope}>
      <SetupNote adds={`${fedBy(subject, scope)} The companion on your computer sends it, and setting it up also adds the lab-addon.`} />
      <details className="backup-fold" data-testid="sync-steps-advanced">
        <summary>Advanced: do it from a terminal</summary>
        <p className="small">
          On your computer, turn it on for {character ? "this character" : "your character (replace NAME with its folder name)"}, then send:
        </p>
        <LocalCommand words={scopeWords(scope, character)} label={`Turn on ${scope}`} />
        {tables ? (
          <>
            <p className="small">{TABLES_WHAT}</p>
            <LocalCommand words={tablesWords(character)} label="Run it once" />
          </>
        ) : null}
        <LocalCommand words={sendWords()} label="Send" />
        <p className="muted small">{FIRST_SEND}</p>
      </details>
    </div>
  );
}

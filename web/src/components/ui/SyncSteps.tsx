import type { ReactNode } from "react";

import { FIRST_SEND, TABLES_WHAT, addonWords, scopeWords, sendWords, tablesWords, type SyncScope } from "@/lib/syncwords";

import { InTerminal } from "./InTerminal";
import { LocalCommand } from "./LocalCommand";
import { SetupNote } from "./SetupNote";

/**
 * An empty state fed by sync: what is missing, the button that sets the
 * computer up, and, closed, the commands. `character` is the folder the page
 * knows (else the command says NAME).
 */
export function SyncSteps({
  scope,
  says,
  character = null,
  tables = false,
  addon = false,
  children,
}: {
  scope: SyncScope;
  /** The one sentence: see `notSent`. */
  says: ReactNode;
  character?: string | null;
  /** The report is built from game tables: add the one download first. */
  tables?: boolean;
  /** The report is built from what the addon records: add its install. */
  addon?: boolean;
  /** Commands of the section's own, shown first; the first of them has the system switch. */
  children?: ReactNode;
}) {
  return (
    <div className="sync-steps" data-testid="sync-steps" data-scope={scope}>
      <SetupNote adds={says} />
      <InTerminal>
        {children}
        <p className="small">
          Turn it on for {character ? "this character" : "your character (replace NAME with its folder name)"}, then send:
        </p>
        <LocalCommand words={scopeWords(scope, character)} label="Turn it on" switcher={!children} />
        {tables ? (
          <>
            <p className="small">{TABLES_WHAT}</p>
            <LocalCommand words={tablesWords(character)} label="Run it once" switcher={false} />
          </>
        ) : null}
        {addon ? (
          <>
            <p className="small">It also needs the Battlehoned addon in your game. Setup installs it; by hand:</p>
            <LocalCommand words={addonWords()} label="Install the addon" switcher={false} />
          </>
        ) : null}
        <LocalCommand words={sendWords()} label="Send" switcher={false} />
        <p className="muted small">{FIRST_SEND}</p>
      </InTerminal>
    </div>
  );
}

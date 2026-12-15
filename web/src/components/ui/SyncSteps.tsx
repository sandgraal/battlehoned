import { FIRST_SEND, fedBy, scopeWords, sendWords, type SyncScope } from "@/lib/syncwords";

import { LocalCommand } from "./LocalCommand";

/**
 * What to run when a panel has nothing synced: the scope it needs, the two
 * commands, and that the first send asks first. `character` is the folder the
 * page knows (else the command says NAME).
 */
export function SyncSteps({
  scope,
  character = null,
  subject = "This",
}: {
  scope: SyncScope;
  character?: string | null;
  subject?: string;
}) {
  return (
    <div className="sync-steps" data-testid="sync-steps" data-scope={scope}>
      <p className="small">
        {fedBy(subject, scope)} On your computer, turn it on for{" "}
        {character ? "this character" : "your character (replace NAME with its folder name)"}, then send:
      </p>
      <LocalCommand words={scopeWords(scope, character)} label={`Turn on ${scope}`} />
      <LocalCommand words={sendWords()} label="Send" />
      <p className="muted small">{FIRST_SEND}</p>
    </div>
  );
}

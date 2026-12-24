import { BATTLEHONED } from "@/lib/command";
import { CopyButton } from "@/components/character/CopyButton";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { sentAt } from "@/components/ui/SyncedAt";
import { isAdvise, isSimExport, reportCharacter } from "@/lib/assistant";
import { planSetup } from "@/lib/player";
import { getCharacterReports } from "@/lib/reportstore";
import { visible, visibleLines } from "@/lib/safetext";

import { ProposalDrop } from "./ProposalDrop";

/** The `char advise` packet to copy, and the box for the proposal that comes back. */
export async function AssistantSlot({ characterId }: { characterId: string }) {
  const result = await getCharacterReports(characterId, ["char advise", "char sim-export"], {
    checks: { "char advise": isAdvise, "char sim-export": isSimExport },
  });
  if (result.kind !== "ok") return null;
  const { report, synced_at, unreadable } = result.reports["char advise"];
  const spec = reportCharacter(report?.character, result.reports["char sim-export"].report?.character);
  const missing = report ? report.sections.filter((s) => !s.included) : [];
  return (
    <Panel id="assistant" title="Ask an assistant" synced={sentAt(synced_at, unreadable)}>
      {report ? (
        <div className="simc" data-testid="advise">
          <div className="simc-bar">
            <CopyButton text={report.text} label="Copy the packet" testId="advise-copy" allowNewlines />
          </div>
          <p className="small muted">
            Paste it into the assistant you use. It reads your character, keys and macros there, and answers with a
            proposal file.
          </p>
          <details>
            <summary>Read the packet</summary>
            <pre className="simc-text" tabIndex={0} data-testid="advise-text">
              {visibleLines(report.text)}
            </pre>
          </details>
          {missing.length ? (
            <ul className="simc-left small">
              {missing.map((s) => (
                <li key={s.name}>
                  Not in the packet: {visible(s.name)}
                  {s.why ? ` (${visible(s.why)})` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <EmptyReport words={[...BATTLEHONED, "char", "advise"]} label="Advice packet" unreadable={unreadable} />
      )}
      <ProposalDrop spec={spec} setup={await planSetup()} />
    </Panel>
  );
}

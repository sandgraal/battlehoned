import { BATTLEHONED } from "@/lib/command";
import { CopyButton } from "@/components/character/CopyButton";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { sentAt } from "@/components/ui/SyncedAt";
import { isSimExport, wowsimsUrl } from "@/lib/assistant";
import { getCharacterReports } from "@/lib/reportstore";
import { visible, visibleLines } from "@/lib/safetext";

/** The WoWSims export and link, from the synced `char sim-export`. No sim runs here. */
export async function SimsSlot({ characterId }: { characterId: string }) {
  const result = await getCharacterReports(characterId, ["char sim-export"], {
    checks: { "char sim-export": isSimExport },
  });
  if (result.kind !== "ok") return null;
  const { report, synced_at, unreadable } = result.reports["char sim-export"];
  const url = report ? wowsimsUrl(report.link.url) : null;
  const leftOut = report
    ? [...new Set([...report.sim.left_out, ...report.link.left_out].map((l) => `${visible(l.what)}: ${visible(l.why)}`))]
    : [];
  return (
    <Panel id="wowsims" title="WoWSims" synced={sentAt(synced_at, unreadable)}>
      {report ? (
        <div className="simc" data-testid="sims">
          <div className="simc-bar">
            <CopyButton text={report.sim.text} label="Copy for WoWSims" testId="sim-copy" allowNewlines />
            {url ? (
              <a className="button button-ghost" href={url} target="_blank" rel="noopener noreferrer" data-testid="sim-open">
                Open in WoWSims
              </a>
            ) : null}
          </div>
          <p className="small muted">
            Paste the copy into WoWSims&apos; Addon Import, on the page for this class.
            {url ? " Opening the link replaces the gear set up on that page." : null}
          </p>
          {!url && report.link.why ? (
            <p className="small warn" data-testid="sim-no-link">
              No link: {visible(report.link.why)}
            </p>
          ) : null}
          <pre className="simc-text" tabIndex={0} data-testid="sim-text">
            {visibleLines(report.sim.text)}
          </pre>
          {leftOut.length ? (
            <ul className="simc-left small" data-testid="sim-left-out">
              {leftOut.map((l) => (
                <li key={l}>Left out: {l}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <EmptyReport words={[...BATTLEHONED, "char", "sim-export"]} label="WoWSims export" unreadable={unreadable} />
      )}
    </Panel>
  );
}

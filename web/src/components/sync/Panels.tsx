import { BATTLEHONED } from "@/lib/command";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { Panel } from "@/components/ui/Panel";
import { SetupNote } from "@/components/ui/SetupNote";
import { formatDate } from "@/lib/format";
import type { LoadedReport } from "@/lib/reportstore";

import { RemoveDevice } from "./RemoveDevice";
import type { Device, SyncEntry } from "./rows";
import styles from "./sync.module.css";
import { deviceLabel, doctorView, mcpView, scopeWords, sentBy, sentWords, sizeWords } from "./views";

const battlehoned = (...words: string[]): string[] => [...BATTLEHONED, ...words];

const UNREAD = <p role="alert">This list could not be read. Reload the page in a minute.</p>;

/** The player's computers. `canRemove` is false in the demo, which has nothing to remove. */
export function Devices({ devices, canRemove }: { devices: Device[] | null; canRemove: boolean }) {
  return (
    <Panel id="devices" title="Your computers">
      {devices === null ? (
        UNREAD
      ) : devices.length === 0 ? (
        <div data-testid="no-devices">
          <SetupNote adds="No computer is connected yet. Setting up the companion connects one and adds the lab-addon." />
        </div>
      ) : (
        <>
          <div className={styles.scroll}>
            <table className="table" data-testid="devices">
              <thead>
                <tr>
                  <th scope="col">Added</th>
                  <th scope="col">Last send</th>
                  <th scope="col">
                    <span className={styles.hidden}>Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => (
                  <tr key={d.id}>
                    <td>{formatDate(d.created_at)}</td>
                    <td>
                      {d.last_seen_at ? formatDate(d.last_seen_at) : "Never"}
                      {d.revoked_at ? " (no longer allowed to send)" : ""}
                    </td>
                    <td>{canRemove ? <RemoveDevice id={d.id} label={deviceLabel(d)} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            A removed computer can send nothing more. What it already sent stays on the site. To connect it again,
            press &ldquo;Make my setup line&rdquo; in <a href="#setup">Set up your computer</a>, below.
          </p>
        </>
      )}
    </Panel>
  );
}

export function SyncLog({ log, devices }: { log: SyncEntry[] | null; devices: Device[] | null }) {
  return (
    <Panel id="log" title="What your computers sent">
      {log === null ? (
        UNREAD
      ) : log.length === 0 ? (
        <p className="muted" data-testid="no-log">
          Nothing has been sent yet.
        </p>
      ) : (
        <div className={styles.scroll}>
          <table className="table" data-testid="sync-log">
            <thead>
              <tr>
                <th scope="col">Received</th>
                <th scope="col">From</th>
                <th scope="col">Sent</th>
                <th scope="col">Scopes</th>
                <th scope="col" className="num">
                  Size
                </th>
              </tr>
            </thead>
            <tbody>
              {log.map((e) => (
                <tr key={e.id}>
                  <td>{formatDate(e.received_at)}</td>
                  <td>{sentBy(e, devices)}</td>
                  <td>{sentWords(e)}</td>
                  <td>{scopeWords(e.scopes)}</td>
                  <td className="num">{sizeWords(e.packet_bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** Scopes and pause live on the player's computer; the site only names the commands. */
export function Settings() {
  const commands: [string, string[]][] = [
    ["Send now", battlehoned("sync")],
    ["See what each character sends", battlehoned("sync", "scopes")],
    ["How to change what is sent", battlehoned("sync", "scopes", "--help")],
    ["Pause sending", battlehoned("sync", "pause")],
    ["Start sending again", battlehoned("sync", "resume")],
  ];
  return (
    <Panel id="settings" title="What is sent, and pausing">
      <p>What is sent, and pausing, are set by the companion on your computer. The site cannot change them.</p>
      <details className="backup-fold" data-testid="settings-advanced">
        <summary>Advanced: the commands for it</summary>
        <ul className={styles.commands} data-testid="settings-commands">
          {commands.map(([label, words]) => (
            <li key={label}>
              <span>{label}</span>
              <LocalCommand words={words} label={label} />
            </li>
          ))}
        </ul>
      </details>
    </Panel>
  );
}

export function Doctor({ loaded }: { loaded: LoadedReport<unknown> }) {
  const view = loaded.report === null ? null : doctorView(loaded.report);
  return (
    <Panel id="doctor" title="Setup check" synced={view ? loaded.synced_at : undefined}>
      {view === null ? (
        <EmptyReport words={battlehoned("doctor")} label="Check the setup" unreadable={loaded.unreadable} />
      ) : (
        <div data-testid="doctor">
          <p>
            {[
              view.version ? `battlehoned ${view.version}.` : "",
              view.client ?? "",
              view.snapshots === null ? "" : `Snapshots kept: ${view.snapshots}.`,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
          {view.folders.length ? <p className="muted">Game folders: {view.folders.join(", ")}</p> : null}
          <ul className={styles.steps}>
            {view.steps.map((s, i) => (
              <li key={i}>
                <strong>{s.item}</strong>
                {s.folder ? ` (${s.folder})` : ""}: <span className={s.ok ? undefined : "warn"}>{s.state}</span>
                {s.detail ? <p className="muted small">{s.detail}</p> : null}
                {s.fix ? <p className="small">{s.fix}</p> : null}
              </li>
            ))}
          </ul>
          {view.steps.some((s) => s.fix.includes("<install>")) ? (
            <p className="muted small">In these commands, &lt;install&gt; stands for your game folder.</p>
          ) : null}
          {view.problems.length ? (
            <>
              <h3>Problems</h3>
              <ul data-testid="doctor-problems">
                {view.problems.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

export function McpLog({ loaded }: { loaded: LoadedReport<unknown> }) {
  const view = loaded.report === null ? null : mcpView(loaded.report);
  return (
    <Panel id="mcp" title="What your Claude Code asked for" synced={view ? loaded.synced_at : undefined}>
      {view === null ? (
        <EmptyReport words={battlehoned("mcp", "log")} label="Claude Code requests" unreadable={loaded.unreadable} />
      ) : view.calls.length === 0 ? (
        <p className="muted" data-testid="no-calls">
          No calls logged yet.
        </p>
      ) : (
        <div data-testid="mcp-log">
          <p className="muted">
            The newest {view.calls.length} of {view.total}. What was handed back is never kept.
            {view.unreadable ? ` ${view.unreadable} lines of the log could not be read.` : ""}
          </p>
          <div className={styles.scroll}>
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Tool</th>
                  <th scope="col">Outcome</th>
                  <th scope="col" className="num">
                    Returned
                  </th>
                </tr>
              </thead>
              <tbody>
                {view.calls.map((c, i) => (
                  <tr key={i}>
                    <td>{c.time}</td>
                    <td>
                      <code>{c.tool}</code>
                      {c.arguments ? <div className={`muted small ${styles.args}`}>{c.arguments}</div> : null}
                    </td>
                    <td>{c.outcome}</td>
                    <td className="num">{c.size}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Panel>
  );
}

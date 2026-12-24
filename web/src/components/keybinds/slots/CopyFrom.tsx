/**
 * "Copy from another character" on the Keybinds page (M27-14): pick one of the
 * player's other characters and see what would change here, from the two
 * `char binds` reports (`lib/copybinds`). The result goes into the
 * workbench's "Your changes" (`AddToChanges`), which makes the proposal.
 * Nothing on the site writes to the player's machine.
 *
 * A server component: the picker is one disclosure per character.
 */

import { BATTLEHONED } from "@/lib/command";
import { cookies } from "next/headers";

import { AddToChanges } from "@/components/keybinds/Workbench";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { SyncedAt } from "@/components/ui/SyncedAt";
import type { CharBindsReport } from "@/generated/reports";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { demoRoster } from "@/lib/characters";
import { characterFolder, rawName } from "@/lib/keybinds";
import { diffBinds, diffMacros, SKIP_WORDS, type MacroCopy } from "@/lib/copybinds";
import { supabaseConfig } from "@/lib/data";
import { getCharacterReports, loadRows, type LoadedReports } from "@/lib/reportstore";
import { readShellState } from "@/lib/shellstate";
import { visible } from "@/lib/safetext";

import exampleBinds from "../../../../fixtures/copybinds/other-binds.json";
import exampleMacros from "../../../../fixtures/copybinds/other-macros.json";

const KINDS = ["char binds", "char macros"] as const;
type Kinds = (typeof KINDS)[number];

const CHECKS = {
  "char binds": (body: Record<string, unknown>) => Array.isArray(body.keys),
  "char macros": (body: Record<string, unknown>) => Array.isArray(body.macros),
};

export interface CopySource {
  id: string;
  label: string;
  reports: LoadedReports<Kinds>;
}

async function reportsOf(id: string): Promise<LoadedReports<Kinds> | null> {
  const result = await getCharacterReports(id, KINDS, { checks: CHECKS });
  return result.kind === "ok" ? result.reports : null;
}

/** The player's other characters: in the demo, the other demo saves and a constructed example. */
async function others(id: string): Promise<CopySource[]> {
  const config = supabaseConfig(process.env);
  const roster = config
    ? await readShellState(config, (await cookies()).get(ACCESS_COOKIE)?.value).then((s) =>
        s.signedIn ? s.characters : [],
      )
    : demoRoster();
  const read = await Promise.all(
    roster.filter((c) => c.id !== id).map(async (c) => ({ id: c.id, label: c.label, reports: await reportsOf(c.id) })),
  );
  const out = read.flatMap((s) => (s.reports?.["char binds"].synced_at ? [{ ...s, reports: s.reports }] : []));
  if (!config) {
    out.push({
      id: "constructed-example",
      label: "Constructed example (not a real character)",
      reports: loadRows([exampleBinds, exampleMacros], KINDS, CHECKS),
    });
  }
  return out;
}

export async function CopyFromSlot({ characterId }: { characterId: string }) {
  const mine = await reportsOf(characterId);
  if (!mine) return null;
  const sources = mine["char binds"].report ? await others(characterId) : [];
  return <CopyFromView mine={mine} sources={sources} />;
}

export function CopyFromView({ mine, sources }: { mine: LoadedReports<Kinds>; sources: CopySource[] }) {
  const binds = mine["char binds"];
  return (
    <Panel id="copy-from" title="Copy from another character" synced={binds.synced_at} className="kb-changes">
      {!binds.report ? (
        <EmptyReport words={[...BATTLEHONED, "char", "binds"]} label="This character's keys" unreadable={binds.unreadable} />
      ) : sources.length === 0 ? (
        <p data-testid="copy-from-none">None of your other characters has synced its keys yet.</p>
      ) : (
        <div data-testid="copy-from-panel">
          <p className="muted small">Pick a character to see what would change here.</p>
          <details className="explain">
            <summary>How this works</summary>
            <p>
              A copy binds keys to the same commands; it moves nothing on the action bars. What you add joins Your changes
              above, and replaces a change you already made to the same key.
            </p>
          </details>
          {sources.map((s) => (
            <details key={s.id} name="copy-from" data-testid={`copy-source-${s.id}`}>
              <summary>
                {visible(s.label)}
                {folderOf(s) ? <span className="muted"> · {folderOf(s)}</span> : null}
              </summary>
              <Source mine={mine} source={s} />
            </details>
          ))}
        </div>
      )}
    </Panel>
  );
}

function folderOf(s: CopySource): string {
  return visible(characterFolder(s.reports["char binds"].report));
}

/** What a report says it could not see, so a short diff is not read as a full one. */
function caveats(who: string, report: CharBindsReport): string[] {
  const leftOut = (report.commands_left_out ?? 0) + (report.keys_left_out ?? 0) > 0 ? report.left_out_note : null;
  return [report.record_error, leftOut].flatMap((t) => (t ? [`${who}: ${visible(t)}`] : []));
}

function Source({ mine, source }: { mine: LoadedReports<Kinds>; source: CopySource }) {
  const binds = mine["char binds"].report;
  const theirs = source.reports["char binds"];
  if (!binds) return null;
  if (!theirs.report) {
    return <EmptyReport words={[...BATTLEHONED, "char", "binds"]} label="Their keys" unreadable={theirs.unreadable} />;
  }
  const diff = diffBinds(binds, theirs.report);
  const macros = diffMacros(mine["char macros"].report, source.reports["char macros"].report);
  const notes = [...caveats("Here", binds), ...caveats("Theirs", theirs.report)];

  return (
    <div data-testid="copy-diff">
      <h3>Keys</h3>
      <SyncedAt at={theirs.synced_at} />
      {diff.changed.length === 0 ? (
        <p data-testid="copy-no-change">No key to change from this character.</p>
      ) : (
        <>
          <div className="kb-scroll">
            <table className="codex-table" data-testid="copy-table">
              <caption className="small muted">
                {diff.changed.length === 1 ? "1 key changes" : `${diff.changed.length} keys change`}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col">Here now</th>
                  <th scope="col">After the copy</th>
                  <th scope="col">On theirs it</th>
                </tr>
              </thead>
              <tbody>
                {diff.changed.map((d) => (
                  <tr key={d.key} data-testid="copy-row">
                    <th scope="row" className="mono">
                      {d.key}
                    </th>
                    <td>
                      {d.here}
                      {d.hereDoes ? <div className="small muted">{d.hereDoes}</div> : null}
                    </td>
                    <td title={d.change.op === "bind" ? rawName(d.change.command) : undefined}>
                      {d.theirs}
                      {d.willDo ? <div className="small muted">{d.willDo}</div> : null}
                    </td>
                    <td className="small">
                      {d.theirsDoes || "—"}
                      {d.disagrees ? <div className="warn">their file and record disagree</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AddToChanges changes={diff.changed.map((d) => d.change)} label="Add these keys to my changes" testId="copy-keys-add" />
        </>
      )}
      <p className="small muted">
        {diff.same} of their keys already do the same here. {diff.onlyHere} keys here that theirs does not name stay as they
        are.
        {diff.theirsLeftOut ? " Their record left some bindings out, so one of those may not be empty on theirs." : ""}
      </p>
      {diff.skipped.length ? (
        <details className="small" data-testid="copy-skipped">
          <summary>{diff.skipped.length} left as they are</summary>
          <ul>
            {diff.skipped.map((s) => (
              <li key={s.key}>
                <span className="kbd">{s.key}</span> {s.theirs}: {SKIP_WORDS[s.reason]}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <h3>Their macros this character does not have</h3>
      {macros === null ? (
        <p className="muted small" data-testid="copy-macros-unsynced">
          Both characters need a synced macro list to compare.
        </p>
      ) : macros.length === 0 ? (
        <p className="muted small">None.</p>
      ) : (
        <>
          <p className="muted small">Add each one after you have read it. The icon is not copied.</p>
          <details className="explain">
            <summary>How this works</summary>
            <p>
              battlehoned checks your changes against this character and refuses the file if a macro names a spell it does
              not have: remove that one and download again.
            </p>
          </details>
          <ul className="macro-list">
            {macros.map((m, i) => (
              <Macro key={i} macro={m} />
            ))}
          </ul>
        </>
      )}
      {notes.length ? (
        <ul className="small muted">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** A macro's whole text, then what adds it: never one without the other. */
function Macro({ macro }: { macro: MacroCopy }) {
  return (
    <li className="macro" data-testid="copy-macro">
      <div className="macro-head">
        <strong className="macro-name">{macro.name.trim() ? macro.name : <span className="muted">(no name)</span>}</strong>
      </div>
      <pre className="macro-body mono" data-testid="copy-macro-body">
        {macro.bodyShown}
      </pre>
      {macro.sameName ? <p className="small warn">You have a macro of this name with other text; this adds a second.</p> : null}
      {macro.problem ? <p className="small warn">Not copied: {macro.problem}.</p> : null}
      {macro.change ? <AddToChanges changes={[macro.change]} label="Add to my changes" testId="copy-macro-add" /> : null}
    </li>
  );
}

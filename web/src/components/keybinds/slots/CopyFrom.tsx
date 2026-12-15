/**
 * "Copy from another character" on the Keybinds page (M27-14): pick one of the
 * player's other characters and see what would change here, from the two
 * `char binds` reports (`lib/copybinds`). The result is a proposal: a file to
 * download, **Apply on my PC** when the site can queue it, and the command.
 * Nothing on the site writes to the player's machine.
 *
 * A server component: the picker is one disclosure per character, and the
 * buttons are the shared client pieces.
 */

import { cookies } from "next/headers";

import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { PlanAction } from "@/components/ui/PlanAction";
import { SyncedAt } from "@/components/ui/SyncedAt";
import type { CharBindsReport } from "@/generated/reports";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { demoRoster } from "@/lib/characters";
import { characterFolder } from "@/lib/keybinds";
import { copyProposal, diffBinds, diffMacros, SKIP_WORDS, type MacroCopy, type Proposal } from "@/lib/copybinds";
import { supabaseConfig } from "@/lib/data";
import { planSetup, type PlanSetup } from "@/lib/plans";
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
  return <CopyFromView mine={mine} sources={sources} setup={planSetup()} />;
}

export function CopyFromView({
  mine,
  sources,
  setup,
}: {
  mine: LoadedReports<Kinds>;
  sources: CopySource[];
  setup?: PlanSetup;
}) {
  const binds = mine["char binds"];
  return (
    <Panel id="copy-from" title="Copy from another character" synced={binds.synced_at} className="kb-changes">
      {!binds.report ? (
        <EmptyReport words={["wowlab", "char", "binds"]} label="This character's keys" unreadable={binds.unreadable} />
      ) : sources.length === 0 ? (
        <p data-testid="copy-from-none">None of your other characters has synced its keys yet.</p>
      ) : (
        <div data-testid="copy-from-panel">
          <p className="muted small">
            Pick a character to see what would change here. A copy binds keys to the same commands; it moves nothing on the
            action bars. It makes its own proposal, apart from the changes listed above.
          </p>
          {sources.map((s) => (
            <details key={s.id} name="copy-from" data-testid={`copy-source-${s.id}`}>
              <summary>
                {visible(s.label)}
                {folderOf(s) ? <span className="muted"> · {folderOf(s)}</span> : null}
              </summary>
              <Source mine={mine} source={s} setup={setup} />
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

function Source({ mine, source, setup }: { mine: LoadedReports<Kinds>; source: CopySource; setup?: PlanSetup }) {
  const binds = mine["char binds"].report;
  const theirs = source.reports["char binds"];
  if (!binds) return null;
  if (!theirs.report) {
    return <EmptyReport words={["wowlab", "char", "binds"]} label="Their keys" unreadable={theirs.unreadable} />;
  }
  const diff = diffBinds(binds, theirs.report);
  const keys = copyProposal(binds, diff.changed.map((d) => d.change), "copied-keys");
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
                    <td>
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
          <Offer proposal={keys} label="Copy these keys" setup={setup} testId="copy-keys-offer" />
        </>
      )}
      <p className="small muted">
        {diff.same} of their keys already do the same here. {diff.onlyHere} keys here that theirs does not name stay as they
        are.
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
          <p className="muted small">
            Each is added by its own proposal, after you have read it. wowlab checks it against this character and refuses
            one that names a spell it does not have. The icon is not copied.
          </p>
          <ul className="macro-list">
            {macros.map((m, i) => (
              <Macro key={i} macro={m} proposal={m.change ? copyProposal(binds, [m.change], `copied-macro-${i + 1}`) : null} setup={setup} />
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
function Macro({ macro, proposal, setup }: { macro: MacroCopy; proposal: Proposal | null; setup?: PlanSetup }) {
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
      {proposal ? <Offer proposal={proposal} label="Add this macro" setup={setup} testId="copy-macro-offer" /> : null}
    </li>
  );
}

function Offer({ proposal, label, setup, testId }: { proposal: Proposal; label: string; setup?: PlanSetup; testId: string }) {
  if (proposal.toml === null) {
    return (
      <ul className="warn small" data-testid={testId}>
        {proposal.problems.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="proposal" data-testid={testId}>
      <div className="proposal-actions">
        <a
          className="button button-small"
          data-testid="copy-download"
          download={proposal.file}
          href={`data:application/toml;charset=utf-8,${encodeURIComponent(proposal.toml)}`}
        >
          Download {proposal.file}
        </a>
      </div>
      {proposal.words ? (
        <>
          <p className="small muted">
            Then, on your computer with the game closed. wowlab checks the file, shows the plan and asks first.
          </p>
          <PlanAction kind="proposal" body={proposal.plan} words={proposal.words} label={label} setup={setup} />
        </>
      ) : (
        <p className="small warn">
          The reports name this character in a way a command cannot carry: apply the file with wowlab and pick the character
          with --character.
        </p>
      )}
    </div>
  );
}

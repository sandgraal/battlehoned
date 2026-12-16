"use client";

import { useState } from "react";

import { planKey } from "@/components/addons/actionPlans";
import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { CopyButton } from "@/components/character/CopyButton";
import { usePlanSetup } from "@/components/PlanSetup";
import { ShellCopyLine } from "@/components/shell/ShellCopy";
import { PlanStateNote } from "@/components/ui/PlanStateNote";
import { profilePlan } from "@/lib/plans";
import { restoresSnapshot, type PlanRecord } from "@/lib/planstate";
import type { BackupsView, SnapshotView } from "@/lib/practice";
import { whenShown } from "@/lib/practice";

import { restorePlan } from "./backupPlans";

const PER_PAGE = 6;

/** One backup: what it is, the button that puts it back, and the commands behind it. */
function Snapshot({ s, i, plans }: { s: SnapshotView; i: number; plans: PlanRecord[] }) {
  const setup = usePlanSetup();
  const plan = restorePlan(s.id, null, null);
  const last = plans.find((p) => restoresSnapshot(p, s.id));
  const command = <ShellCopyLine forms={s.restoreForms} codeTestId={`restore-${i}`} copyTestId={`copy-restore-${i}`} />;
  return (
    <>
      <div className="snap-head">
        <strong>{s.label || "No label"}</strong>
        <span className="muted small">{whenShown(s.created)}</span>
        {plan ? <ApplyOnMyPc key={planKey(plan)} plan={plan} label="Restore" testId="restore-now" /> : null}
      </div>
      <p className="small muted snap-meta">
        {s.flavor} · {s.files}, {s.size}
        {s.clientRunning ? " · taken while the game ran, so it may hold the save from before" : ""}
      </p>
      <PlanStateNote plan={last} />
      {setup.kind === "on" ? null : <div className="snap-cmd">{command}</div>}
      {s.profile && s.profileApply ? (
        <div className="snap-cmd" data-testid={`profile-${i}`}>
          <code className="mono">{s.profileApply}</code>
          <CopyButton text={s.profileApply} label="Copy" testId={`copy-profile-${i}`} />
          <ApplyOnMyPc plan={profilePlan(s.profile)} testId={`apply-profile-${i}`} />
        </div>
      ) : null}
      <details className="snap-more">
        <summary>Details</summary>
        <p className="small muted mono">{s.idShown}</p>
        {setup.kind === "on" ? <div className="snap-cmd">{command}</div> : null}
        <p className="small muted">See what it holds first:</p>
        <div className="snap-cmd">
          <ShellCopyLine forms={s.showForms} copyTestId={`copy-show-${i}`} />
        </div>
      </details>
    </>
  );
}

/** Every backup, newest first, a page at a time, with a box to find one. */
export function BackupList({ view, plans }: { view: BackupsView; plans: PlanRecord[] }) {
  const [words, setWords] = useState("");
  const [page, setPage] = useState(0);
  const needle = words.trim().toLowerCase();
  const found = view.snapshots.filter((s) =>
    `${s.label} ${whenShown(s.created)} ${s.flavor} ${s.idShown}`.toLowerCase().includes(needle),
  );
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const at = Math.min(page, pages - 1);
  const onPage = new Set(found.slice(at * PER_PAGE, (at + 1) * PER_PAGE).map((s) => s.key));
  return (
    <>
      {view.snapshots.length > PER_PAGE ? (
        <input
          type="search"
          value={words}
          placeholder="Find by name or date"
          aria-label="Find a backup"
          data-testid="backup-find"
          onChange={(e) => {
            setWords(e.target.value);
            setPage(0);
          }}
        />
      ) : null}
      <ol className="snap-list">
        {view.snapshots.map((s, i) => (
          <li key={s.key} className="snap" data-testid="snapshot" hidden={!onPage.has(s.key)}>
            <Snapshot s={s} i={i} plans={plans} />
          </li>
        ))}
      </ol>
      {found.length === 0 ? <p className="muted">No backup matches.</p> : null}
      {pages > 1 ? (
        <div className="pager" data-testid="backup-pager">
          <button type="button" disabled={at === 0} onClick={() => { setPage(at - 1); }}>
            Newer
          </button>
          <span className="small muted">
            Page {at + 1} of {pages}
          </span>
          <button type="button" disabled={at >= pages - 1} onClick={() => { setPage(at + 1); }}>
            Older
          </button>
        </div>
      ) : null}
    </>
  );
}

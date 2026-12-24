"use client";

import { useState } from "react";

import { planKey } from "@/components/addons/actionPlans";
import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellCopyLine } from "@/components/shell/ShellCopy";
import { InTerminal } from "@/components/ui/InTerminal";
import { PlanStateNote } from "@/components/ui/PlanStateNote";
import { profilePlan } from "@/lib/plans";
import { restoresSnapshot, type PlanRecord } from "@/lib/planstate";
import type { BackupsView, SnapshotView } from "@/lib/practice";

import { restorePlan } from "./backupPlans";
import { useShownTime } from "./when";

const PER_PAGE = 6;

/** What a backup is called: its own label, else its date. */
function named(s: SnapshotView, when: (iso: string | null) => string): string {
  return s.label || `Backup of ${when(s.created)}`;
}

/** One backup: what it is, and the button that puts it back. */
function Snapshot({ s, i, plans, game }: { s: SnapshotView; i: number; plans: PlanRecord[]; game: boolean }) {
  const when = useShownTime();
  const plan = restorePlan(s.id, null, null);
  const last = plans.find((p) => restoresSnapshot(p, s.id));
  const meta = [s.label ? when(s.created) : "", game ? s.game : "", s.size, s.files].filter(Boolean).join(" · ");
  return (
    <>
      <div className="snap-head">
        <strong suppressHydrationWarning>{named(s, when)}</strong>
        {plan ? <ApplyOnMyPc key={planKey(plan)} plan={plan} label="Restore" testId="restore-now" /> : null}
      </div>
      <p className="small muted snap-meta" suppressHydrationWarning>
        {meta}
        {s.clientRunning ? " · taken while the game ran, so it may hold the save from before" : ""}
      </p>
      <PlanStateNote plan={last} />
      {s.profile && s.profileApply ? (
        <ApplyOnMyPc plan={profilePlan(s.profile)} label="Apply this saved profile" testId={`apply-profile-${i}`} />
      ) : null}
    </>
  );
}

/** The commands for one backup, inside the list's "In a terminal". */
function SnapshotCommands({ s, i }: { s: SnapshotView; i: number }) {
  const when = useShownTime();
  return (
    <>
      <p className="small" suppressHydrationWarning>
        <strong>{named(s, when)}</strong> <span className="muted mono">{s.idShown}</span>
      </p>
      <p className="small muted">Put it back:</p>
      <div className="snap-cmd">
        <ShellCopyLine forms={s.restoreForms} codeTestId={`restore-${i}`} copyTestId={`copy-restore-${i}`} />
      </div>
      <p className="small muted">See what it holds:</p>
      <div className="snap-cmd">
        <ShellCopyLine forms={s.showForms} copyTestId={`copy-show-${i}`} />
      </div>
      {s.profileApply ? (
        <div className="snap-cmd" data-testid={`profile-${i}`}>
          <code className="mono">{s.profileApply}</code>
          <CopyButton text={s.profileApply} label="Copy" testId={`copy-profile-${i}`} />
        </div>
      ) : null}
    </>
  );
}

/** Every backup, newest first, a page at a time, with a box to find one. */
export function BackupList({ view, plans }: { view: BackupsView; plans: PlanRecord[] }) {
  const [words, setWords] = useState("");
  const [page, setPage] = useState(0);
  const when = useShownTime();
  // The game version tells two backups apart only for a player with more than one.
  const game = new Set(view.snapshots.map((s) => s.game).filter(Boolean)).size > 1;
  const needle = words.trim().toLowerCase();
  const found = view.snapshots.filter((s) =>
    `${named(s, when)} ${when(s.created)} ${game ? s.game : ""} ${s.idShown}`.toLowerCase().includes(needle),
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
            <Snapshot s={s} i={i} plans={plans} game={game} />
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
      <InTerminal>
        {view.snapshots.map((s, i) => (
          <div key={s.key} hidden={!onPage.has(s.key)}>
            <SnapshotCommands s={s} i={i} />
          </div>
        ))}
      </InTerminal>
    </>
  );
}

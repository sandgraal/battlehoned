import type { Metadata } from "next";
import Link from "next/link";

import { PlanSetupProvider } from "@/components/PlanSetup";
import { TakeBackup, UndoLast } from "@/components/backups/BackupActions";
import { BackupActionsSection } from "@/components/backups/BackupActionsSection";
import { undoPlan } from "@/components/backups/backupPlans";
import { LocalTime } from "@/components/ui/LocalTime";
import { Backups, PracticePanel, Store } from "@/components/practice/Views";
import { SetupNote } from "@/components/ui/SetupNote";
import { attempt } from "@/lib/character";
import { LISTS_HOW } from "@/lib/plans";
import { backupSince, changedSince, undoneSince } from "@/lib/planstate";
import { ListsSaidProvider } from "@/components/plans/ListsSaid";
import { isDemo } from "@/lib/characters";
import { planSetup } from "@/lib/player";
import { backupsView, whenShown } from "@/lib/practice";
import { visible } from "@/lib/safetext";
import { getPlayerPractice } from "@/lib/practice-reports";
import { findCommand } from "@/lib/cliform";
import { recentPlans } from "@/lib/planstate-server";
import { UNREADABLE } from "@/lib/syncwords";
import { PlanStateNote } from "@/components/ui/PlanStateNote";

import { getBackupExtras } from "./data";

import "../c/character.css";
import "../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Backups" };

/** Backups: back up, restore and undo from here (a queued plan); the commands are in each section's terminal corner. */
export default async function BackupsPage() {
  const result = await getPlayerPractice();
  if (result.kind !== "ok") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Backups</h1>
        <p>
          Back up your game settings and put them back later. <Link href="/me">Sign in</Link> to see your backups; the
          app on your computer makes them.
        </p>
      </div>
    );
  }
  const unreadable = new Set(result.unreadable);
  const snap = result.reports["snap list"] ?? null;
  const doctor = result.reports.doctor ?? null;
  const mapped = snap ? attempt(() => backupsView(snap.body, doctor?.body ?? null)) : null;
  if (mapped && !mapped.ok) unreadable.add("snap list");
  const view = mapped?.ok ? mapped.value : null;

  const extras = await getBackupExtras();
  const [setup, plans] = [await planSetup(), await recentPlans()];
  const newest = view?.snapshots[0] ?? null;
  const lastTx = doctor?.body.store.last_transaction ?? null;
  const last =
    lastTx && lastTx.state === "committed" ? { id: lastTx.id, label: visible(lastTx.label), state: "done" } : null;
  const made = plans.find((p) => p.kind === "snap_create" || p.kind === "undo");
  // A companion from 0.8.2 on sends the list right after a plan, an older one does not: say when
  // this one is older than a backup.
  const since = snap ? backupSince(plans, snap.synced_at) : null;
  const undone = last && doctor ? undoneSince(plans, last.id, doctor.synced_at) : null;
  // A later change from this site: the report's "last change" is no longer the last one.
  const changed = doctor ? changedSince(plans, doctor.synced_at) : null;
  const behind = since !== null || changed !== null;
  // Whether the undo section's own sentence names the last change already.
  const named = last !== null && (undone !== null || (changed === null && undoPlan(last.id) !== null));
  const commandOnly = ["snap rm", "snap export", "snap import"].map((command) => ({
    command,
    why:
      findCommand(command.split(" "))?.command_line_only ??
      "it reads a file from anywhere on your computer, which this site never touches",
  }));
  return (
    <ListsSaidProvider said={behind}>
      <div className="practice-page" data-testid="backups-page">
        <header className="page-head">
          <p className="private-note" data-testid="private-note">
            <span aria-hidden="true">🔒</span> Only you see this page.
            {isDemo() ? " This preview shows demo backups." : null}
          </p>
          <h1>Backups</h1>
          {view ? (
            <p className="backup-status" data-testid="backup-status">
              {since !== null ? (
                <>
                  Last backup{" "}
                  <strong>
                    <LocalTime iso={since} />
                  </strong>
                  . The list below does not show it yet.
                </>
              ) : newest ? (
                <>
                  Last backup{" "}
                  <strong>{newest.created === null ? whenShown(null) : <LocalTime iso={newest.created} />}</strong>.{" "}
                  {view.snapshots.length} kept on your computer.
                </>
              ) : (
                "No backups yet."
              )}
            </p>
          ) : null}
          <PlanStateNote plan={made} />
          {behind ? (
            <p className="small muted" data-testid="backup-behind">
              To bring the list up to date, {LISTS_HOW}
            </p>
          ) : null}
        </header>
        <PlanSetupProvider setup={setup}>
          <TakeBackup />
        </PlanSetupProvider>
        <PracticePanel
          id="snapshots"
          title="Your backups"
          kind="snap list"
          synced={unreadable.has("snap list") ? null : (snap?.synced_at ?? null)}
          unreadable={unreadable.has("snap list")}
          empty={
            <div data-testid="not-synced-snap-list">
              {unreadable.has("snap list") ? (
                <p>
                  The list of backups could not be read. {UNREADABLE}
                </p>
              ) : (
                <SetupNote adds="Your backups show here once the app is on your computer. It makes and restores them." />
              )}
            </div>
          }
        >
          {view ? (
            <PlanSetupProvider setup={setup}>
              <Backups view={view} plans={plans} />
            </PlanSetupProvider>
          ) : null}
        </PracticePanel>
        <PlanSetupProvider setup={setup}>
          <UndoLast
            last={last}
            undone={undone === null ? null : <LocalTime iso={undone} />}
            newer={changed === null ? null : <LocalTime iso={changed} />}
            history={
              view?.store ? (
                <div data-testid="panel-store">
                  <Store store={view.store} named={named} behind={changed !== null} />
                </div>
              ) : null
            }
          />
        </PlanSetupProvider>
        <PlanSetupProvider setup={setup}>
          <BackupActionsSection
            snapshots={(view?.snapshots ?? []).map((x) => ({ id: x.id, label: x.label, created: x.created }))}
            verify={extras.verify}
            profiles={extras.profiles}
            commandOnly={commandOnly}
          />
        </PlanSetupProvider>
      </div>
    </ListsSaidProvider>
  );
}

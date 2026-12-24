import type { Metadata } from "next";
import Link from "next/link";

import { PageBanner } from "@/components/Scenery";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { Backups, PracticePanel, Store } from "@/components/practice/Views";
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
import { PlanStateNote } from "@/components/ui/PlanStateNote";
import { BackupActionsSection, BackupNow } from "@/components/backups/BackupActionsSection";

import { getBackupExtras } from "./data";

import "../c/character.css";
import "../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Backups" };

/** Backups: back up, undo and restore from here (a queued plan), or by the command beside each. */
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
  // The companion sends no new list after a plan, so say when this one is older than a backup.
  const since = snap ? backupSince(plans, snap.synced_at) : null;
  const undone = last && doctor ? undoneSince(plans, last.id, doctor.synced_at) : null;
  // A later change from this site: the report's "last change" is no longer the last one.
  const changed = doctor ? changedSince(plans, doctor.synced_at) : null;
  const behind = since !== null || changed !== null;
  const commandOnly = ["snap rm", "snap export", "snap import"].map((command) => ({
    command,
    why:
      findCommand(command.split(" "))?.command_line_only ??
      "it reads a file from anywhere on your computer, which this site never touches",
  }));
  return (
    <ListsSaidProvider said={behind}>
      <div className="practice-page" data-testid="backups-page">
        <PageBanner name="banner-backups" />
        <header className="page-head">
          <p className="private-note" data-testid="private-note">
            <span aria-hidden="true">🔒</span> Only you see this page.
            {isDemo() ? " In this preview it shows backups taken of a test install." : null}
          </p>
          <h1>Backups</h1>
          <p className="page-says" data-testid="page-says">
            Back up your game settings and put them back later; this needs the app on your computer, which makes and
            restores the backups while this page shows them and asks for one.
          </p>
          <p className="backup-status" data-testid="backup-status">
            {since !== null ? (
              <>
                Last backup <strong>{whenShown(since)}</strong>. The list below was sent before it and does not show it
                yet.
              </>
            ) : newest ? (
              <>
                Last backup <strong>{whenShown(newest.created)}</strong> ({newest.label || "no label"}).{" "}
                {view?.snapshots.length} kept on your computer.
              </>
            ) : (
              "The backups battlehoned keeps on your computer."
            )}
          </p>
          <PlanStateNote plan={made} />
          {behind ? (
            <p className="small muted" data-testid="backup-behind">
              To bring the list up to date, {LISTS_HOW}
            </p>
          ) : null}
        </header>
        <PlanSetupProvider setup={setup}>
          <BackupNow last={last} undone={undone === null ? null : whenShown(undone)} newer={changed === null ? null : whenShown(changed)} />
        </PlanSetupProvider>
        <PracticePanel
          id="snapshots"
          title="Your backups"
          kind="snap list"
          synced={unreadable.has("snap list") ? null : (snap?.synced_at ?? null)}
          unreadable={unreadable.has("snap list")}
        >
          {view ? (
            <PlanSetupProvider setup={setup}>
              <Backups view={view} plans={plans} />
            </PlanSetupProvider>
          ) : null}
        </PracticePanel>
        {view?.store ? (
          <section className="panel" aria-labelledby="store-title" data-testid="panel-store">
            <h2 id="store-title">Changes and undo</h2>
            <Store store={view.store} />
          </section>
        ) : null}
        <PlanSetupProvider setup={setup}>
          <BackupActionsSection
            snapshots={(view?.snapshots ?? []).map((x) => ({ id: x.id, label: x.label, when: whenShown(x.created) }))}
            verify={extras.verify}
            profiles={extras.profiles}
            commandOnly={commandOnly}
          />
        </PlanSetupProvider>
      </div>
    </ListsSaidProvider>
  );
}

import type { Metadata } from "next";
import Link from "next/link";

import { PlanSetupProvider } from "@/components/PlanSetup";
import { Backups, PracticePanel, Store } from "@/components/practice/Views";
import { attempt } from "@/lib/character";
import { isDemo } from "@/lib/characters";
import { planSetup } from "@/lib/player";
import { backupsView } from "@/lib/practice";
import { getPlayerPractice } from "@/lib/practice-reports";

import "../c/character.css";
import "../practice.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Backups" };

/** The local Backups section, read only: every snapshot and the command that restores it. */
export default async function BackupsPage() {
  const result = await getPlayerPractice();
  if (result.kind !== "ok") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Backups</h1>
        <p>
          Your snapshots are private to you. <Link href="/me">Sign in</Link> to see them.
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

  return (
    <div className="practice-page" data-testid="backups-page">
      <header className="page-head">
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
          {isDemo() ? " In this preview it shows snapshots wowlab took of a test install." : null}
        </p>
        <h1>Backups</h1>
        <p className="muted">
          The snapshots wowlab keeps on your computer. This page lists them; restoring one happens on your
          computer.
        </p>
      </header>
      <PracticePanel
        id="snapshots"
        title="Snapshots"
        kind="snap list"
        synced={unreadable.has("snap list") ? null : (snap?.synced_at ?? null)}
        unreadable={unreadable.has("snap list")}
      >
        {view ? (
          <PlanSetupProvider setup={await planSetup()}>
            <Backups view={view} />
          </PlanSetupProvider>
        ) : null}
      </PracticePanel>
      {view?.store ? (
        <section className="panel" aria-labelledby="store-title" data-testid="panel-store">
          <h2 id="store-title">Changes and undo</h2>
          <Store store={view.store} />
        </section>
      ) : null}
    </div>
  );
}

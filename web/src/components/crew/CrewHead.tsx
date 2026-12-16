import Link from "next/link";

import { SyncedAt } from "@/components/ui/SyncedAt";
import { SyncSteps } from "@/components/ui/SyncSteps";

import { isDemo } from "@/lib/characters";

import styles from "./crew.module.css";

const TABS = [
  ["/crew", "Crew book"],
  ["/crew/prices", "Trade prices"],
  ["/crew/spy", "Seen by Spy"],
] as const;

/** The heading and tabs every crew page opens with. */
export function CrewHead({ title, synced, back }: { title: string; synced?: string | null; back?: boolean }) {
  const demo = isDemo();
  return (
    <header className="page-head sub-head">
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
        {demo ? " In this preview its players are made up." : null}
      </p>
      <h1>{title}</h1>
      <nav className={styles.nav} aria-label="Crew pages" data-testid="crew-tabs">
        {TABS.map(([href, label]) => (
          <Link key={href} href={href}>
            {label}
          </Link>
        ))}
      </nav>
      {back ? (
        <p>
          <Link href="/crew">Back to the crew book</Link>
        </p>
      ) : null}
      {synced !== undefined ? <SyncedAt at={synced} /> : null}
    </header>
  );
}

/** Not signed in (Supabase configured): the crew book is private to its player. */
export function CrewSignedOut() {
  return (
    <div className="page-head" data-testid="signed-out">
      <h1>Crew</h1>
      <p>
        The crew book is private to the player who synced it. <Link href="/me">Sign in</Link> to see yours.
      </p>
    </div>
  );
}

/** What to run when nothing of a kind has been synced, in the site's common words. */
export function NothingSynced({ what }: { what: string }) {
  return (
    <div className="empty-report" data-testid="crew-empty">
      <p>Nothing synced yet{what ? ` for ${what}` : ""}.</p>
      <SyncSteps scope="crew" subject="This page" />
    </div>
  );
}

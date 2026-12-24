import Link from "next/link";

import { EmptyArt } from "@/components/Art";
import { SyncedAt } from "@/components/ui/SyncedAt";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { notSent } from "@/lib/syncwords";

import type { Owners } from "@/lib/crew";
import { isDemo } from "@/lib/characters";
import { visible } from "@/lib/safetext";

import { bookSearch } from "./crew";

import styles from "./crew.module.css";

const TABS = [
  ["/crew", "Crew book"],
  ["/crew/prices", "Trade prices"],
  ["/crew/spy", "Seen by Spy"],
] as const;

/** The heading and tabs every crew page opens with. */
export function CrewHead({
  title,
  synced,
  back,
  owners,
  book = "",
}: {
  title: string;
  synced?: string | null;
  back?: boolean;
  owners: Owners;
  /** The `book` of the address, carried by every link. */
  book?: string;
}) {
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
          <Link key={href} href={`${href}${bookSearch(book)}`}>
            {label}
          </Link>
        ))}
      </nav>
      {back ? (
        <p>
          <Link href={`/crew${bookSearch(book)}`}>Back to the crew book</Link>
        </p>
      ) : null}
      {owners.shown ? (
        <p className="small" data-testid="crew-owner">
          This is the crew book synced with {visible(owners.shown.name)}
          {owners.shown.realm ? ` (${visible(owners.shown.realm)})` : ""}. One book is shown at a time.
          {owners.all.length > 1 ? (
            <span data-testid="crew-books">
              {" "}
              Another:{" "}
              {owners.all
                .filter((o) => o.id !== owners.shown?.id)
                .map((o) => (
                  <Link key={o.id} href={`/crew${bookSearch(o.id)}`}>
                    {visible(o.name)}
                    {o.realm ? ` (${visible(o.realm)})` : ""}{" "}
                  </Link>
                ))}
              A change is applied to the game version and account `battlehoned sync apply` uses on your PC (its --flavor
              and --account options pick them).
            </span>
          ) : null}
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
      <EmptyArt name="crew" />
      <SyncSteps scope="crew" says={notSent(what || "your crew book", "crew")} />
    </div>
  );
}

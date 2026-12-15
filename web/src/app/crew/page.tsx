import type { Metadata } from "next";

import { BookActions } from "@/components/crew/Actions";
import { classesIn, pageOf, parseQuery, sideCards } from "@/components/crew/crew";
import { CrewHead, CrewSignedOut, NothingSynced } from "@/components/crew/CrewHead";
import { CrewTable } from "@/components/crew/CrewTable";
import { Filters, Pager } from "@/components/crew/Filters";
import { Sides } from "@/components/crew/Sides";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { Panel } from "@/components/ui/Panel";
import { getBook } from "@/lib/crew";
import { planSetup } from "@/lib/player";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Crew" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The crew book (M27-28): private to its player, read from the synced `crew list`. */
export default async function CrewPage({ searchParams }: Props) {
  const query = parseQuery(await searchParams);
  const got = await getBook();
  if (got.kind === "signed-out") return <CrewSignedOut />;
  const book = got.value;
  if (book === null) {
    return (
      <div data-testid="crew-page">
        <CrewHead title="Crew" synced={null} />
        <NothingSynced what="the crew book" />
        <PlanSetupProvider setup={await planSetup()}>
          <Panel title="Bring it up to date">
            <BookActions />
          </Panel>
        </PlanSetupProvider>
      </div>
    );
  }
  const page = pageOf(book.players, query);
  return (
    <div data-testid="crew-page">
      <CrewHead title="Crew" synced={book.syncedAt} />
      <p className="small muted" data-testid="crew-stale">
        This is the crew book as of the last sync, {book.players.length} of {book.total} players
        {book.cut > 0 ? ` (${book.cut} older players were left out for size)` : ""}. A player you forgot since then
        stays here until your next sync replaces these pages.
      </p>
      {book.missing.length > 0 ? (
        <p role="status" data-testid="crew-missing">
          Page{book.missing.length === 1 ? "" : "s"} {book.missing.join(", ")} of the synced book did not arrive, so
          some players are missing. Run <code>wowlab sync</code> again.
        </p>
      ) : null}
      <Sides cards={sideCards(book.players)} query={query} />
      <Panel title="Everyone in the crew book">
        <Filters query={query} classes={classesIn(book.players)} />
        {page.rows.length ? (
          <CrewTable rows={page.rows} />
        ) : (
          <p data-testid="crew-none">No player matches these filters.</p>
        )}
        <Pager query={query} page={page} />
      </Panel>
      <PlanSetupProvider setup={await planSetup()}>
        <Panel title="Changes">
          <BookActions />
        </Panel>
      </PlanSetupProvider>
    </div>
  );
}

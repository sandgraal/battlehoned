import type { Metadata } from "next";

import { bookOfQuery } from "@/components/crew/crew";
import { CrewHead, CrewSignedOut, NothingSynced } from "@/components/crew/CrewHead";
import { CrewTable } from "@/components/crew/CrewTable";
import { getSpy } from "@/lib/crew";

import "../../c/character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Seen by Spy" };

/** The players the Spy addon saw, as synced. */
export default async function SpyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const book = bookOfQuery(await searchParams);
  const got = await getSpy({}, book);
  if (got.kind === "signed-out") return <CrewSignedOut />;
  const spy = got.value;
  return (
    <div data-testid="crew-spy-page">
      <CrewHead title="Seen by Spy" synced={spy?.syncedAt ?? null} owners={got.owners} book={book} />
      {spy === null ? (
        <NothingSynced what="what Spy saw" />
      ) : (
        <>
          <p className="small muted">
            {spy.players.length} of {spy.total} players, latest sighting first
            {spy.cut > 0 ? `; ${spy.cut} older ones were left out` : ""}.
          </p>
          <CrewTable rows={spy.players} spy book={book} />
        </>
      )}
    </div>
  );
}

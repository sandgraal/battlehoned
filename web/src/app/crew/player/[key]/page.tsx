import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { PlayerActions } from "@/components/crew/Actions";
import { bookOfQuery, isoOf, keySized, lookupHref, timesAgainst, timesWith } from "@/components/crew/crew";
import { CrewHead, CrewSignedOut } from "@/components/crew/CrewHead";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { Panel } from "@/components/ui/Panel";
import { getPlayer } from "@/lib/crew";
import { formatDate } from "@/lib/format";
import { classByToken } from "@/lib/gamenames";
import { planSetup } from "@/lib/player";
import { visible } from "@/lib/safetext";

import "../../../c/character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Crew player" };

interface Props {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function When({ at }: { at: number | null }) {
  const iso = isoOf(at);
  return iso ? <time dateTime={iso}>{formatDate(iso)}</time> : <>never</>;
}

function keyOf(raw: string): string | null {
  try {
    const key = decodeURIComponent(raw);
    return key.length >= 1 && keySized(key) ? key : null;
  } catch {
    return null;
  }
}

/** One player of the crew book: their record, fights, matches, and the changes a plan can make. */
export default async function CrewPlayerPage({ params, searchParams }: Props) {
  const key = keyOf((await params).key);
  if (key === null) notFound();
  const book = bookOfQuery(await searchParams);
  const got = await getPlayer(key, {}, book);
  if (got.kind === "signed-out") return <CrewSignedOut />;
  const { player, show, matches } = got.value;
  if (!player) notFound();
  const lookup = lookupHref(player);
  return (
    <div data-testid="crew-player-page">
      <CrewHead title={visible(player.name)} synced={show?.syncedAt ?? null} back owners={got.owners} book={book} />
      <Panel title="Who">
        <ul>
          <li>
            {player.realm ? visible(player.realm) : "No realm kept"}
            {player.classToken ? `, ${classByToken(player.classToken)?.name ?? visible(player.classToken)}` : ""}
            {player.level ? `, level ${player.level}` : ""}
            {player.guild ? `, guild ${visible(player.guild)}` : ""}
          </li>
          <li data-testid="crew-player-rating">Your rating: {player.rating ?? "none"}{player.helpful ? ", tagged helpful" : ""}</li>
          <li data-testid="crew-player-note">Your note: {player.note ? visible(player.note) : "none"}</li>
          <li>
            Against you: {timesAgainst(player)} fights, your killing blows {player.kills}, theirs {player.deaths}
            {player.nemesis ? " (nemesis)" : ""}
          </li>
          <li>With you: {timesWith(player)} times</li>
          <li>
            Last seen <When at={player.last} />
          </li>
        </ul>
        {lookup ? (
          <p className="small">
            <Link href={lookup}>Look this character up on Blizzard&apos;s profile</Link> (Search asks Blizzard
            only when you open it).
          </p>
        ) : null}
        {!show ? (
          <p className="small muted" data-testid="crew-no-show">
            Only the crew book&apos;s own row is synced for this player: fights are kept for players you rated, noted or
            fought.
          </p>
        ) : null}
      </Panel>
      {show ? (
        <Panel title="Fights" synced={show.syncedAt}>
          {show.fights.length ? (
            <table className="table" data-testid="crew-fights">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Where</th>
                  <th scope="col">Source</th>
                  <th scope="col">Your blows</th>
                  <th scope="col">Theirs</th>
                  <th scope="col">Match</th>
                </tr>
              </thead>
              <tbody>
                {show.fights.map((f, i) => (
                  <tr key={`${f.at}-${i}`}>
                    <td>
                      <When at={f.at} />
                    </td>
                    <td>{f.place ? visible(f.place) : ""}</td>
                    <td>{f.source}</td>
                    <td>{f.kills}</td>
                    <td>{f.deaths}</td>
                    <td>{f.team ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No fights kept.</p>
          )}
          {show.fightsCut > 0 ? (
            <p className="small muted">{show.fightsCut} older fights were left out for size.</p>
          ) : null}
        </Panel>
      ) : null}
      <Panel title="Matches with them" synced={got.value.matchesSyncedAt}>
        {matches.length ? (
          <ul data-testid="crew-matches">
            {matches.map((m) => (
              <li key={m.at}>
                <When at={m.at} /> {m.map ? visible(m.map) : "a match"} ({m.kind}):{" "}
                {m.side === "foes" ? "against you" : "on your side"}
                {m.won === null ? "" : m.won ? ", won" : ", lost"}
              </li>
            ))}
          </ul>
        ) : (
          <p data-testid="crew-no-matches">No synced match holds this player.</p>
        )}
      </Panel>
      <PlanSetupProvider setup={await planSetup()}>
        <Panel title="Changes">
          <PlayerActions keyName={player.key} rating={player.rating} note={player.note} helpful={player.helpful} />
        </Panel>
      </PlanSetupProvider>
    </div>
  );
}

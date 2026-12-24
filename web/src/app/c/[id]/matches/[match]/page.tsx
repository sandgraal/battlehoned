import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LocalTime } from "@/components/ui/LocalTime";
import { RivalNote } from "@/components/matches/RivalNote";
import { matchHref, MatchesSignedOut, MatchStatus, rivalKey, STILL_SAVING } from "@/components/matches/shared";
import { PlanSetupProvider } from "@/components/PlanSetup";
import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { classColor, className, formatDuration, formatFigure, formatLevels } from "@/lib/format";
import { getMatchBook } from "@/lib/matchbook";
import { planSetup } from "@/lib/player";
import { visible } from "@/lib/safetext";
import type { MatchSummary, PlayerStats } from "@/lib/types";

import styles from "@/components/matches/matches.module.css";
import "../../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Battleground" };

const FIGURES: [keyof PlayerStats, string][] = [
  ["damage", "Damage"],
  ["healing", "Healing"],
  ["killing_blows", "Killing blows"],
  ["deaths", "Deaths"],
];

/** The average of the other finished matches on the same battleground, or null. */
function usual(all: MatchSummary[], m: MatchSummary, key: keyof PlayerStats): number | null {
  const others = all.filter((o) => o.match_id !== m.match_id && o.map === m.map && o.status === "final");
  return others.length ? others.reduce((n, o) => n + o.stats[key], 0) / others.length : null;
}

/** The uploader's own recap of one battleground: names, deaths and rivals. */
export default async function MatchPage({ params }: { params: Promise<{ id: string; match: string }> }) {
  const { id, match } = await params;
  const book = await getMatchBook(id);
  if (book.kind === "not-found") notFound();
  if (book.kind === "signed-out") return <MatchesSignedOut title="Battleground" />;
  const at = book.matches.findIndex((m) => m.match_id === match);
  const m = book.matches[at];
  if (!m) notFound();
  const older = book.matches[at + 1];
  const newer = book.matches[at - 1];
  const deaths = book.deaths[m.match_id] ?? [];
  const share = book.shareIds[m.match_id];
  const opponents = [...m.opponents].sort((a, b) => b.deaths - a.deaths || b.kills - a.kills || a.name.localeCompare(b.name));
  const nemesis = opponents[0] && opponents[0].deaths > 0 ? opponents[0] : null;
  const spell = nemesis ? deaths.find((d) => d.killer === nemesis.name)?.spell : null;

  return (
    <div data-testid="private-recap">
      <nav className={styles.pager} aria-label="Battlegrounds">
        {older ? <Link href={matchHref(id, older.match_id)}>← Earlier</Link> : <span />}
        <Link href={`/c/${id}/matches`}>All battlegrounds</Link>
        {newer ? <Link href={matchHref(id, newer.match_id)}>Later →</Link> : <span />}
      </nav>
      <header className={`recap-head result-bg-${m.result}`}>
        <div className={styles.headScene}>
          <MatchScene map={m.map} result={m.result} small />
        </div>
        <h1 className={styles.title}>
          <ResultTag result={m.result} /> <span className="recap-map">{visible(m.map)}</span>
        </h1>
        <p className="recap-sub">
          <span className={m.player.class ? classColor(m.player.class) : undefined}>{visible(m.player.name)}</span>
          <span className="muted">
            {" "}
            · {m.bracket ? `${formatLevels(visible(m.bracket))} · ` : null}{formatDuration(m.duration_s)} long · <LocalTime iso={m.started_at} />
          </span>
        </p>
        {m.status === "provisional" ? (
          <p className="small">
            <MatchStatus status={m.status} /> {STILL_SAVING}
          </p>
        ) : null}
      </header>

      <section className="panel" aria-labelledby="figures">
        <h2 id="figures">Your figures</h2>
        <dl className="tiles">
          {FIGURES.map(([key, label]) => {
            const mean = usual(book.matches, m, key);
            return (
              <div className="tile" key={key}>
                <dt>{label}</dt>
                <dd>{formatFigure(key, m.stats[key])}</dd>
                {mean !== null ? <dt className="small">usual here {formatFigure(key, mean)}</dt> : null}
              </div>
            );
          })}
        </dl>
      </section>

      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span>
        <span>
          Only you see this page.
          {share ? (
            <>
              {" "}
              <Link href={`/r/${encodeURIComponent(share)}`}>The recap you can share</Link> leaves the names out.
            </>
          ) : null}
        </span>
      </p>

      <div className="grid-2">
        <section className="panel" aria-labelledby="deaths" data-testid="death-list">
          <h2 id="deaths">How you died</h2>
          {deaths.length === 0 ? (
            <p className="muted">{m.stats.deaths === 0 ? "No deaths this match." : "No killing blow on you was logged."}</p>
          ) : (
            <ol className="timeline">
              {deaths.map((d, i) => (
                <li key={i}>
                  <span className="mono">{formatDuration(d.at_s)}</span>
                  <span>
                    <span className={d.class ? classColor(d.class) : undefined}>{visible(d.killer)}</span>
                    {d.class ? <span className="muted"> {className(d.class)}</span> : null}
                    {d.spell ? ` with ${visible(d.spell)}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          )}
          {nemesis ? (
            <PlanSetupProvider setup={await planSetup()}>
              <RivalNote
                key={m.match_id}
                player={rivalKey(nemesis)}
                draft={`Killed me ${nemesis.deaths}x in ${m.map}${spell ? `, with ${spell}` : ""}.`}
              />
            </PlanSetupProvider>
          ) : null}
        </section>

        <section className="panel" aria-labelledby="opponents">
          <h2 id="opponents">Who you fought</h2>
          {opponents.length === 0 ? (
            <p className="muted">No opponents recorded.</p>
          ) : (
            <div className={styles.scroll}>
              <table className="table" data-testid="match-opponents">
                <thead>
                  <tr>
                    <th scope="col">Opponent</th>
                    <th scope="col" className="num">
                      You killed
                    </th>
                    <th scope="col" className="num">
                      Killed you
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {opponents.map((o) => (
                    <tr key={rivalKey(o)}>
                      <td>
                        <span className={o.class ? classColor(o.class) : undefined}>{visible(o.name)}</span>
                        {o.class ? <span className="muted small"> {className(o.class)}</span> : null}
                      </td>
                      <td className="num">{o.kills}</td>
                      <td className="num">{o.deaths}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

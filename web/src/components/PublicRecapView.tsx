import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { StatusBadge } from "@/components/StatusBadge";
import {
  className,
  classColor,
  formatDate,
  formatDuration,
  formatNumber,
} from "@/lib/format";
import type { PublicRecap } from "@/lib/types";

/** "level 29 Mage · Alliance · bracket 20-29 · 19:02", leaving out what is missing. */
function subtitle(recap: PublicRecap): string {
  const { player } = recap;
  const who = [
    player.level !== null ? `level ${player.level}` : null,
    player.class !== null ? className(player.class) : null,
  ]
    .filter(Boolean)
    .join(" ");
  return [
    who || null,
    // A match sent without its level says so; it is never worked out from the character's.
    player.level === null ? "level unknown" : null,
    player.faction,
    recap.bracket !== null ? `bracket ${recap.bracket}` : null,
    formatDuration(recap.duration_s),
  ]
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

/**
 * The public recap. It takes a `PublicRecap` and nothing else, so it has no
 * opponent name to show: the player's own figures and class-level counts only
 * (ADR-0050 decision 7). tests/unit/privacy.test.tsx renders it for every
 * fixture and looks for each opponent's name.
 */
export function PublicRecapView({ recap }: { recap: PublicRecap }) {
  const { player, stats } = recap;
  return (
    <article className="recap" data-testid="public-recap">
      <header className={`recap-head result-bg-${recap.result}`}>
        <MatchScene map={recap.map} result={recap.result} />
        <div className="recap-head-top">
          <StatusBadge status={recap.status} />
          <span className="muted">{formatDate(recap.started_at)}</span>
        </div>
        <h1>
          <ResultTag result={recap.result} /> <span className="recap-map">{recap.map}</span>
          {recap.team_score ? (
            <span className="recap-score mono" data-testid="team-score">
              {" "}
              {recap.team_score.player_team}–{recap.team_score.enemy_team}
            </span>
          ) : null}
        </h1>
        <p className="recap-sub">
          {player.name !== null ? (
            <span className={player.class ? classColor(player.class) : undefined}>
              {player.name}
            </span>
          ) : (
            <span data-testid="unclaimed">An unclaimed character</span>
          )}
          <span className="muted">{` · ${subtitle(recap)}`}</span>
        </p>
        {recap.status === "provisional" ? (
          <p className="note">
            The game writes the combat log in bursts, so the last moments of this match may not be
            on disk yet. This recap updates itself when they are.
          </p>
        ) : null}
      </header>

      <section aria-labelledby="figures" className="panel">
        <h2 id="figures">Your figures</h2>
        <dl className="tiles">
          <div className="tile">
            <dt>Damage</dt>
            <dd data-testid="stat-damage">{formatNumber(stats.damage)}</dd>
          </div>
          <div className="tile">
            <dt>Healing</dt>
            <dd data-testid="stat-healing">{formatNumber(stats.healing)}</dd>
          </div>
          <div className="tile">
            <dt>Killing blows</dt>
            <dd data-testid="stat-kb">{formatNumber(stats.killing_blows)}</dd>
          </div>
          <div className="tile">
            <dt>Deaths</dt>
            <dd data-testid="stat-deaths">{formatNumber(stats.deaths)}</dd>
          </div>
        </dl>
      </section>

      <div className="grid-2">
        <section aria-labelledby="deaths" className="panel">
          <h2 id="deaths">How you died</h2>
          {recap.stats.deaths === 0 ? (
            <p className="muted">No deaths this match.</p>
          ) : recap.killed_by.length === 0 ? (
            <p className="muted">
              {recap.stats.deaths} {recap.stats.deaths === 1 ? "death" : "deaths"}. Who landed each
              killing blow is shown only to the player who played the match.
            </p>
          ) : (
            <ol className="timeline">
              {recap.killed_by.map((d, i) => (
                <li key={i}>
                  <span className="mono">{formatDuration(d.at_s)}</span>
                  <span>
                    {d.ability} from a{" "}
                    <span className={classColor(d.killer_class)}>{className(d.killer_class)}</span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="classes" className="panel">
          <h2 id="classes">Against each class</h2>
          {recap.classes.length === 0 ? (
            <p className="muted">No opponents recorded.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Class</th>
                  <th scope="col" className="num">
                    Kills
                  </th>
                  <th scope="col" className="num">
                    Deaths
                  </th>
                </tr>
              </thead>
              <tbody>
                {recap.classes.map((c) => (
                  <tr key={c.class}>
                    <td className={classColor(c.class)}>{className(c.class)}</td>
                    <td className="num">{c.kills}</td>
                    <td className="num">{c.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted small">
            {recap.opponent_count} opponents met. Their names are only shown to the player who
            played the match.
          </p>
        </section>
      </div>
    </article>
  );
}

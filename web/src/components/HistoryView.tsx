import Link from "next/link";
import type { ReactNode } from "react";

import { ResultTag } from "@/components/ResultTag";
import { StatusBadge } from "@/components/StatusBadge";
import {
  className,
  classColor,
  formatDate,
  formatDuration,
  formatNumber,
  formatRate,
} from "@/lib/format";
import type { History, WinRate } from "@/lib/history";

function RateTable({ title, rows, id }: { title: string; rows: WinRate[]; id: string }) {
  return (
    <section aria-labelledby={id} className="panel" data-testid={id}>
      <h2 id={id}>{title}</h2>
      {rows.length === 0 ? (
        <p className="muted">No finished matches yet.</p>
      ) : (
        <ul className="rates">
          {rows.map((r) => (
            <li key={r.key}>
              <div className="rate-row">
                <span>{r.key}</span>
                <span className="mono">
                  {formatRate(r.rate)} <span className="muted">· {r.wins}–{r.losses}</span>
                </span>
              </div>
              <div
                className="bar"
                role="img"
                aria-label={`${formatRate(r.rate)} won of ${r.matches}`}
              >
                <span style={{ width: formatRate(r.rate) }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The player's own history. Private: it names opponents, so it is rendered
 * only on `/me`, for the player whose matches these are. `live` is the live
 * panel (M26-08), shown under the heading.
 */
export function HistoryView({ history, live }: { history: History; live?: ReactNode }) {
  const { overall } = history;
  return (
    <div className="history" data-testid="history">
      <header className="page-head">
        <h1>My matches</h1>
        <p className="muted">
          Only you see this page. Opponent names here are never shown on a shared recap.
        </p>
      </header>

      {live}

      <dl className="tiles">
        <div className="tile">
          <dt>Win rate</dt>
          <dd data-testid="overall-rate">{formatRate(overall.rate)}</dd>
        </div>
        <div className="tile">
          <dt>Finished matches</dt>
          <dd>{overall.matches}</dd>
        </div>
        <div className="tile">
          <dt>Wins</dt>
          <dd>{overall.wins}</dd>
        </div>
        <div className="tile">
          <dt>Losses</dt>
          <dd>{overall.losses}</dd>
        </div>
      </dl>

      <div className="grid-2">
        <RateTable title="By battleground" rows={history.byMap} id="by-map" />
        <RateTable title="By bracket" rows={history.byBracket} id="by-bracket" />
      </div>

      <div className="grid-2">
        <section aria-labelledby="opponents" className="panel" data-testid="opponents">
          <h2 id="opponents">Opponent record</h2>
          {history.opponents.length === 0 ? (
            <p className="muted">No opponents recorded yet.</p>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Opponent</th>
                  <th scope="col" className="num">
                    Met
                  </th>
                  <th scope="col" className="num">
                    Kills
                  </th>
                  <th scope="col" className="num">
                    Deaths
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.opponents.map((o) => (
                  <tr key={`${o.name}-${o.realm}`}>
                    <td>
                      <span className={classColor(o.class)}>{o.name}</span>
                      <span className="muted small"> {className(o.class)}</span>
                    </td>
                    <td className="num">{o.matches}</td>
                    <td className="num">{o.kills}</td>
                    <td className="num">{o.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section aria-labelledby="class-record" className="panel">
          <h2 id="class-record">Against each class</h2>
          {history.classes.length === 0 ? (
            <p className="muted">No opponents recorded yet.</p>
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
                {history.classes.map((c) => (
                  <tr key={c.class}>
                    <td className={classColor(c.class)}>{className(c.class)}</td>
                    <td className="num">{c.kills}</td>
                    <td className="num">{c.deaths}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section aria-labelledby="recent" className="panel">
        <h2 id="recent">Recent matches</h2>
        <ul className="match-list" data-testid="match-list">
          {history.matches.map((m) => (
            <li key={m.match_id}>
              <Link href={`/r/${m.match_id}`} className="match-link">
                <span className="match-main">
                  <ResultTag result={m.result} />
                  <span>{m.map}</span>
                  <StatusBadge status={m.status} />
                </span>
                <span className="match-meta muted">
                  <span className={classColor(m.player.class)}>{m.player.name}</span> ·{" "}
                  {m.bracket} · {formatDuration(m.duration_s)} ·{" "}
                  {formatNumber(m.stats.damage)} dmg · {m.stats.killing_blows} KB ·{" "}
                  {m.stats.deaths} deaths · {formatDate(m.started_at)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="muted small">
          Provisional matches are listed but not counted until their final recap arrives.
        </p>
      </section>
    </div>
  );
}

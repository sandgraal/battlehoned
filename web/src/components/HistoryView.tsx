import type { ReactNode } from "react";

import { EmptyArt } from "@/components/Art";
import { className, classColor, formatRate } from "@/lib/format";
import type { History, WinRate } from "@/lib/history";
import { visible } from "@/lib/safetext";

function RateTable({ title, rows, id }: { title: string; rows: WinRate[]; id: string }) {
  return (
    <section aria-labelledby={id} className="panel" data-testid={id}>
      <h2 id={id}>{title}</h2>
      {rows.length === 0 ? (
        <>
          <EmptyArt name="matches" />
          <p className="muted">No finished matches yet.</p>
        </>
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
 * only on `/me`, for the player whose matches these are. `live` is the
 * Recent matches panel, which polling keeps current (M26-08, M27-30).
 */
export function HistoryView({
  history,
  live,
  heading: Heading = "h1",
}: {
  history: History;
  live: ReactNode;
  /** "h2" under the account panel of a signed-in player. */
  heading?: "h1" | "h2";
}) {
  const { overall } = history;
  return (
    <div className="history" data-testid="history">
      <header className="page-head">
        <Heading>My matches</Heading>
        <p className="muted">
          Only you see this page. Opponent names here are never shown on a shared recap.
        </p>
      </header>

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
                      <span className={o.class ? classColor(o.class) : undefined}>{visible(o.name)}</span>
                      {o.class ? <span className="muted small"> {className(o.class)}</span> : null}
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

      {live}
    </div>
  );
}

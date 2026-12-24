import type { ReactNode } from "react";

import { SentWords } from "@/components/ui/SentHow";
import { changeWords } from "@/components/backups/changeNames";
import { Status } from "@/components/Art";
import { BackupList } from "@/components/backups/BackupList";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { SETTINGS_CHECK } from "@/lib/settingsCheck";
import { formatDate, formatRate } from "@/lib/format";
import { LocalTime } from "@/components/ui/LocalTime";
import type { PlanRecord } from "@/lib/planstate";
import type { BackupsView, MarketView, StateView, TrendsView } from "@/lib/practice";
import { whenShown } from "@/lib/practice";
import { practiceSlug, type PracticeKind } from "@/lib/practice-reports";
import type { SeasonView } from "@/lib/season";

import { classLabel, classTokenOf, RateBars, Sparkline, TrendChart } from "./Charts";

// ─── the panel ───────────────────────────────────────────────────────────────

export function PracticeNotSynced({ kind, unreadable }: { kind: PracticeKind; unreadable: boolean }) {
  return (
    <div className="not-synced" data-testid={`not-synced-${practiceSlug(kind)}`}>
      {unreadable ? (
        <p>
          <strong>This report could not be read.</strong> The companion sent a <code>battlehoned {kind}</code> report
          in a shape this page does not know. It shows again after the next sync with a current companion.
        </p>
      ) : (
        <>
          <p>
            <strong>Nothing here yet.</strong> This fills in after the companion on your computer sends your
            reports. <span className="muted small">(It shows the <code>battlehoned {kind}</code> report, for the curious.)</span>
          </p>
          <SyncSteps scope="reports" subject="The report" />
        </>
      )}
    </div>
  );
}

/** A panel drawn from one synced report, or a plain "not synced yet". */
export function PracticePanel({
  id,
  title,
  kind,
  synced,
  unreadable = false,
  empty,
  children,
}: {
  id: string;
  title: string;
  kind: PracticeKind;
  synced: string | null;
  unreadable?: boolean;
  /** What a page says in place of the shared "not synced" words. */
  empty?: ReactNode;
  children?: ReactNode;
}) {
  const has = synced !== null && !unreadable;
  return (
    <section id={id} className="panel report-panel" aria-labelledby={`${id}-title`} data-testid={`panel-${practiceSlug(kind)}`}>
      <header className="report-head">
        <h2 id={`${id}-title`}>{title}</h2>
      </header>
      {has ? (
        <p className="synced" data-testid={`synced-${practiceSlug(kind)}`}>
          <span className="synced-dot" aria-hidden="true" />
          Last sent <LocalTime iso={synced} />
        </p>
      ) : null}
      {has ? children : (empty ?? <PracticeNotSynced kind={kind} unreadable={unreadable} />)}
    </section>
  );
}

function Notes({ notes, testId }: { notes: string[]; testId: string }) {
  if (!notes.length) return null;
  return (
    <details className="report-notes" data-testid={testId}>
      <summary>About this data</summary>
      <ul>
        {notes.map((n, i) => (
          <li key={i}>{n}</li>
        ))}
      </ul>
    </details>
  );
}

// ─── practice ────────────────────────────────────────────────────────────────

export function Trends({ view }: { view: TrendsView }) {
  if (!view.sessions.length) {
    return (
      <div data-testid="trends-empty">
        <p className="muted">
          No kept sessions yet. Keep a practice segment with the companion and it shows up here.
        </p>
        <details className="backup-fold">
          <summary>Advanced: from a terminal</summary>
          <p className="small">
            <code>battlehoned log practice-save --segment N</code>
          </p>
        </details>
        <Notes notes={view.notes} testId="trends-notes" />
      </div>
    );
  }
  return (
    <div data-testid="trends">
      <div className="chart-grid">
        {view.charts.map((c, i) => (
          <div key={c.key} className="chart-cell">
            <TrendChart
              id={`m${i}`}
              title={c.title}
              kind={c.kind}
              values={c.values}
              goal={c.goal}
              top={c.top}
              summary={c.summary}
            />
            {c.goalShown ? (
              <p className="small muted chart-key">
                <span className="key-goal" aria-hidden="true" /> Goal: {c.direction === "at_most" ? "at most" : "at least"}{" "}
                {c.goalShown}
              </p>
            ) : null}
          </div>
        ))}
      </div>
      <div className="table-scroll">
        <table className="table practice-table" data-testid="trends-table">
          <caption className="sr-caption">Kept sessions, oldest first</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">When</th>
              <th scope="col">Label</th>
              <th scope="col">Who</th>
              {view.charts.map((c) => (
                <th scope="col" key={c.key} className="num">
                  {c.title}
                </th>
              ))}
              <th scope="col">Goals met</th>
            </tr>
          </thead>
          <tbody>
            {view.sessions.map((s, i) => (
              <tr key={`${s.id}-${i}`}>
                <td className="mono">{s.id}</td>
                <td>
                  {s.when}
                  {s.assumed ? <span className="muted small"> (timings assumed)</span> : null}
                </td>
                <td>{s.label}</td>
                <td>{s.who}</td>
                {view.charts.map((c) => (
                  <td key={c.key} className="num mono">
                    {c.shown[i]}
                  </td>
                ))}
                <td>{s.met}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {view.anyAssumed ? (
        <p className="small muted">
          Busy and idle compare only between sessions timed the same way: a session marked timings assumed took
          every cast as a 1.5 s global cooldown, without the game&apos;s spell table.
        </p>
      ) : null}
      <Notes notes={view.notes} testId="trends-notes" />
    </div>
  );
}

export function Goals({ view }: { view: TrendsView }) {
  if (!view.goals.length) {
    return (
      <div data-testid="goals-empty">
        <p className="muted">No goals yet.</p>
        <details className="backup-fold">
          <summary>Advanced: set one from a terminal</summary>
          <p className="small">
            <code>battlehoned log practice-goal set</code>
          </p>
        </details>
      </div>
    );
  }
  return (
    <ul className="goal-list" data-testid="goals">
      {view.goals.map((g, i) => (
        <li
          key={i}
          className={g.latest === true ? "goal goal-met" : g.latest === false ? "goal goal-missed" : "goal goal-none"}
        >
          <span className="goal-mark" aria-hidden="true">
            {g.latest === true ? "✓" : g.latest === false ? "✗" : "·"}
          </span>
          <span>
            {g.words}
            <span className="sr-only">
              {g.latest === true ? ": met in the newest session" : g.latest === false ? ": not met in the newest session" : ""}
            </span>
            {g.latestWords ? <span className="small muted goal-latest">Newest session: {g.latestWords}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function Season({ view }: { view: SeasonView }) {
  const empty = "No finished battlegrounds synced yet.";
  return (
    <div data-testid="season">
      <dl className="tiles">
        <div className="tile">
          <dt>Win rate</dt>
          <dd data-testid="season-rate">{formatRate(view.overall.rate)}</dd>
        </div>
        <div className="tile">
          <dt>Finished</dt>
          <dd>{view.overall.matches}</dd>
        </div>
        <div className="tile">
          <dt>Won</dt>
          <dd>{view.overall.wins}</dd>
        </div>
        <div className="tile">
          <dt>Lost</dt>
          <dd>{view.overall.losses}</dd>
        </div>
      </dl>
      <p className="small muted">
        {view.from && view.to ? `${formatDate(view.from)} to ${formatDate(view.to)}. ` : ""}
        {view.provisional
          ? `${view.provisional} provisional ${view.provisional === 1 ? "recap is" : "recaps are"} left out until ${view.provisional === 1 ? "its" : "their"} final ${view.provisional === 1 ? "one lands" : "ones land"}. `
          : ""}
        This character&apos;s synced battlegrounds.
      </p>
      <div className="season-grid">
        <RateBars id="season-map" title="By battleground" rows={view.byMap} empty={empty} />
        <RateBars id="season-bracket" title="By level" rows={view.byBracket} empty={empty} />
        <RateBars
          id="season-class"
          title="By class matchup"
          rows={view.byClass}
          label={classLabel}
          classOf={classTokenOf}
          empty={empty}
        >
          <p className="small muted">A match counts once for each class the enemy team had in it.</p>
        </RateBars>
      </div>
    </div>
  );
}

// ─── economy ─────────────────────────────────────────────────────────────────

function MoveTag({ move }: { move: "up" | "down" | null }) {
  if (!move) return null;
  return (
    <span className={`move move-${move}`}>
      <span aria-hidden="true">{move === "up" ? "▲" : "▼"}</span> {move}
    </span>
  );
}

export function Market({ view }: { view: MarketView }) {
  if (!view.books.length) {
    return (
      <div data-testid="market-empty">
        <p className="muted">
          No price history yet. Scan at the auction house with Auctionator, log out or type /reload, and the companion
          on your computer picks it up.
        </p>
        <details className="backup-fold">
          <summary>Advanced: from a terminal</summary>
          <p className="small">
            <code>battlehoned market sync</code>
          </p>
        </details>
        <Notes notes={view.notes} testId="market-notes" />
      </div>
    );
  }
  return (
    <div data-testid="market">
      {view.moves.length ? (
        <section aria-labelledby="moves-title" className="moves" data-testid="market-moves">
          <h3 id="moves-title">Sudden moves on the newest day</h3>
          <ul className="move-list">
            {view.moves.map((m, i) => (
              <li key={i}>
                <MoveTag move={m.move} /> <strong>{m.item}</strong>{" "}
                <span className="muted">
                  {m.low} against a usual {m.usual}, {m.date} · {m.book}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {view.books.map((b) => (
        <section key={b.key} className="market-book" aria-label={`Prices on ${b.name}`} data-testid="market-book">
          <h3>{b.name}</h3>
          <p className="small muted">{b.caption}</p>
          {b.items.length === 0 ? (
            <p className="muted">No item moved suddenly on its newest day.</p>
          ) : (
            <ul className="price-list">
              {b.items.map((item, i) => (
                <li key={item.key} className="price-item" data-testid="price-item">
                  <div className="price-head">
                    <span className="price-name">
                      {item.name}{" "}
                      <MoveTag move={item.move} />
                    </span>
                    <Sparkline points={item.points} summary={item.summary} testId={`spark-${i}`} />
                  </div>
                  <p className="small price-line">
                    Low <strong className="mono">{item.low}</strong> on {item.date}; usual low{" "}
                    <span className="mono">{item.usual}</span>; {item.daysKept} kept.
                  </p>
                  <details className="price-days">
                    <summary>Every day</summary>
                    <div className="table-scroll">
                      <table className="table">
                        <thead>
                          <tr>
                            <th scope="col">Day</th>
                            <th scope="col" className="num">
                              Low
                            </th>
                            <th scope="col" className="num">
                              High
                            </th>
                            <th scope="col" className="num">
                              On sale
                            </th>
                            <th scope="col">Moved</th>
                          </tr>
                        </thead>
                        <tbody>
                          {item.days.map((d, j) => (
                            <tr key={j}>
                              <td>{d.date}</td>
                              <td className="num mono">{d.low}</td>
                              <td className="num mono">{d.high}</td>
                              <td className="num mono">{d.available}</td>
                              <td>
                                <MoveTag move={d.move} />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <p className="small muted spark-key">
        <span className="key-low" aria-hidden="true" /> lowest price of the day{" "}
        <span className="key-high" aria-hidden="true" /> highest of the day&apos;s lowest prices{" "}
        <span className="key-move" aria-hidden="true" /> a sudden move
      </p>
      <Notes notes={view.notes} testId="market-notes" />
    </div>
  );
}

// ─── desired state ───────────────────────────────────────────────────────────

export function DesiredState({ view }: { view: StateView }) {
  return (
    <div data-testid="state">
      <div className={`status-card status-${view.tone}`} data-testid="state-status">
        <p className="status-title">
          <Status kind={view.tone === "ok" ? "good" : "warning"} size={22} />
          {view.title}
        </p>
        {view.detail.map((d, i) => (
          <p key={i} className="small">
            {d}
          </p>
        ))}
      </div>
      {view.files.map((f) => (
        <section key={f.key} className="state-file" aria-label={`${SETTINGS_CHECK} of ${f.who}`} data-testid="state-file">
          <h3>
            {f.who}
            {f.flavor ? <span className="muted small"> · {f.flavor}</span> : null}
          </h3>
          {f.error !== null ? (
            <p className="warn" data-testid="state-error">
              Not compared: {f.error}
            </p>
          ) : f.drift === 0 ? (
            <p className="muted">Every setting this file lists matches the game.</p>
          ) : (
            f.sections.map((s) => (
              <div key={s.title} className="state-section">
                <h4>{s.title}</h4>
                <ul className="drift-list">
                  {s.lines.map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              </div>
            ))
          )}
          {f.unread.length ? (
            <>
              <h4>Not compared</h4>
              <ul className="drift-list">
                {f.unread.map((u, i) => (
                  <li key={i}>{u}</li>
                ))}
              </ul>
            </>
          ) : null}
          {f.notes.length ? (
            <ul className="small muted state-notes">
              {f.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      <p className="small muted">
        Read only: this page changes nothing. <code>battlehoned state plan</code> on your computer lists the same
        settings, read from the game&apos;s files as they are now.
      </p>
      <Notes notes={view.notes} testId="state-notes" />
    </div>
  );
}

// ─── backups ─────────────────────────────────────────────────────────────────

export function Backups({ view, plans = [] }: { view: BackupsView; plans?: PlanRecord[] }) {
  return (
    <div data-testid="backups">
      {view.snapshots.length === 0 ? (
        <p className="muted" data-testid="backups-empty">
          No backups yet. The app takes one before every change it makes.
        </p>
      ) : (
        <BackupList view={view} plans={plans} />
      )}
      {view.damaged.length ? (
        <section aria-labelledby="damaged-title" data-testid="backups-damaged">
          <h3 id="damaged-title">Backups that could not be read</h3>
          <details className="snap-more">
            <summary>Details</summary>
            <ul className="drift-list">
              {view.damaged.map((d, i) => (
                <li key={i}>
                  <span className="mono">{d.name}</span>: {d.reason}
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}
      <details className="explain">
        <summary>How this works</summary>
        <p>
          Restore puts a backup back once the app on your computer is running and the game is closed. A new backup is
          taken first, so you can undo the restore.
        </p>
        <SentWords />
      </details>
    </div>
  );
}

/** A report's date in the reader's time, or "not recorded". */
function When({ iso }: { iso: string | null }) {
  return iso === null ? <>{whenShown(null)}</> : <LocalTime iso={iso} />;
}

/**
 * The changes made to the game, in a sentence. `named` leaves out the last one
 * where the text beside it already names it.
 */
export function Store({
  store,
  named = false,
  behind = false,
}: {
  store: NonNullable<BackupsView["store"]>;
  named?: boolean;
  /** A change was made since this was sent: "nothing yet" and "the last one" are no longer known. */
  behind?: boolean;
}) {
  const none = store.last === null && (store.transactions === null || store.transactions.startsWith("0 "));
  return (
    <div data-testid="store">
      {none && behind ? null : (
      <p className="small muted">
        {none ? (
          "Nothing to undo: battlehoned has not changed anything in your game yet."
        ) : (
          <>
            {store.transactions !== null ? `${store.transactions} made ${behind ? "before that" : "so far"}.` : null}
            {store.last && !named && !behind ? (
              <>
                {" "}
                The last one: {changeWords(store.last.label) ?? "a change"}, {store.last.state}, <When iso={store.last.created} />.
              </>
            ) : null}
          </>
        )}
      </p>
      )}
      {store.journalError !== null ? <p className="small warn">{store.journalError}</p> : null}
    </div>
  );
}

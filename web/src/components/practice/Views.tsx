import type { ReactNode } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { CopyButton } from "@/components/character/CopyButton";
import { ShellCopyLine } from "@/components/shell/ShellCopy";
import { ShellSwitch } from "@/components/shell/ShellSwitch";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { formatDate, formatRate } from "@/lib/format";
import { profilePlan } from "@/lib/plans";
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
          <strong>This report could not be read.</strong> The companion sent a <code>wowlab {kind}</code> report
          in a shape this page does not know. It shows again after the next sync with a current companion.
        </p>
      ) : (
        <>
          <p>
            <strong>Not synced yet.</strong> This shows your <code>wowlab {kind}</code> report. It fills in after
            the next send once the reports scope is on for your character.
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
  children,
}: {
  id: string;
  title: string;
  kind: PracticeKind;
  synced: string | null;
  unreadable?: boolean;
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
          Synced <time dateTime={synced}>{formatDate(synced)}</time>
        </p>
      ) : null}
      {has ? children : <PracticeNotSynced kind={kind} unreadable={unreadable} />}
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
          No kept sessions yet. In the local tool, show a segment on the Practice tab and choose Keep this segment
          for trends, or run <code>wowlab log practice-save --segment N</code>.
        </p>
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
      <p className="muted" data-testid="goals-empty">
        No goals yet. Set one in the local tool, or with <code>wowlab log practice-goal set</code>.
      </p>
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
        Every character you sync matches for.
      </p>
      <div className="season-grid">
        <RateBars id="season-map" title="By battleground" rows={view.byMap} empty={empty} />
        <RateBars id="season-bracket" title="By bracket" rows={view.byBracket} empty={empty} />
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
          No price history yet. Scan at the auction house with Auctionator, log out or type /reload, then run{" "}
          <code>wowlab market sync</code> on your computer.
        </p>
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
        <p className="status-title">{view.title}</p>
        {view.detail.map((d, i) => (
          <p key={i} className="small">
            {d}
          </p>
        ))}
      </div>
      {view.files.map((f) => (
        <section key={f.key} className="state-file" aria-label={`Desired state of ${f.who}`} data-testid="state-file">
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
        Read only: this page changes nothing. <code>wowlab state plan</code> on your computer lists the same
        settings, read from the game&apos;s files as they are now.
      </p>
      <Notes notes={view.notes} testId="state-notes" />
    </div>
  );
}

// ─── backups ─────────────────────────────────────────────────────────────────

export function Backups({ view }: { view: BackupsView }) {
  return (
    <div data-testid="backups">
      {view.snapshots.length ? <ShellSwitch /> : null}
      {view.snapshots.length === 0 ? (
        <p className="muted" data-testid="backups-empty">
          No snapshots yet. <code>wowlab snap create</code> takes one; wowlab also takes one before every change it
          makes.
        </p>
      ) : (
        <ol className="snap-list">
          {view.snapshots.map((s, i) => (
            <li key={s.key} className="snap" data-testid="snapshot">
              <div className="snap-head">
                <strong>{s.label || "No label"}</strong>
                <span className="muted small">{whenShown(s.created)}</span>
              </div>
              <p className="small muted snap-meta">
                <span className="mono">{s.idShown}</span> · {s.flavor} · {s.files}, {s.size}
                {s.clientRunning ? " · taken while the game ran, so it may hold the save from before" : ""}
              </p>
              <div className="snap-cmd">
                <ShellCopyLine forms={s.restoreForms} codeTestId={`restore-${i}`} copyTestId={`copy-restore-${i}`} />
              </div>
              {s.profile && s.profileApply ? (
                <div className="snap-cmd" data-testid={`profile-${i}`}>
                  <code className="mono">{s.profileApply}</code>
                  <CopyButton text={s.profileApply} label="Copy" testId={`copy-profile-${i}`} />
                  <ApplyOnMyPc plan={profilePlan(s.profile)} testId={`apply-profile-${i}`} />
                </div>
              ) : null}
              <details className="snap-more">
                <summary>See what it holds first</summary>
                <div className="snap-cmd">
                  <ShellCopyLine forms={s.showForms} copyTestId={`copy-show-${i}`} />
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
      {view.damaged.length ? (
        <section aria-labelledby="damaged-title" data-testid="backups-damaged">
          <h3 id="damaged-title">Snapshots that could not be read</h3>
          <ul className="drift-list">
            {view.damaged.map((d, i) => (
              <li key={i}>
                <span className="mono">{d.name}</span>: {d.reason}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="small muted">
        Restoring runs on your computer. Apply on my PC has it done there as soon as the game is closed, without
        asking again; the command, run in a terminal with the game closed, shows the plan and asks first. Either way
        it takes a snapshot first, and <code>wowlab undo</code> takes the restore back.
      </p>
    </div>
  );
}

export function Store({ store }: { store: NonNullable<BackupsView["store"]> }) {
  return (
    <dl className="facts" data-testid="store">
      {store.transactions !== null ? (
        <>
          <dt>Changes wowlab made</dt>
          <dd>{store.transactions}</dd>
        </>
      ) : null}
      <dt>The last one</dt>
      <dd>
        {store.last
          ? `${store.last.label || "No label"}, ${store.last.state}, ${whenShown(store.last.created)}`
          : "None yet."}
      </dd>
      {store.journalError !== null ? (
        <>
          <dt>Change history</dt>
          <dd className="warn">{store.journalError}</dd>
        </>
      ) : null}
    </dl>
  );
}

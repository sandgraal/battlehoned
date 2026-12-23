import { BATTLEHONED } from "@/lib/command";
import type { CharPvpReport, PvpMatchTally } from "@/generated/reports";

import { EmptyReport } from "@/components/ui/EmptyReport";
import { Panel } from "@/components/ui/Panel";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { dash, num, recs, str } from "@/lib/character";
import { formatDate } from "@/lib/format";
import { classByToken } from "@/lib/gamenames";
import { opponentAnchor } from "@/lib/anchors";
import type { Book, BookEntry, ClassRow, Place, Score } from "@/lib/opponents";
import { visible } from "@/lib/safetext";

import styles from "./opponents.module.css";

/** A list longer than this is cut, and says so. */
export const SHOWN = 500;

const WORDS = [...BATTLEHONED, "char", "pvp"] as const;

function ClassName({ token }: { token: string | null }) {
  const known = classByToken(token);
  return known ? (
    <span className={`cls-${known.token.toLowerCase()}`}>{known.name}</span>
  ) : (
    <span className="muted">Not known</span>
  );
}

function ScoreCells({ score }: { score: Score }) {
  return (
    <>
      <td className="num">{score.kills}</td>
      <td className="num">{score.deaths}</td>
    </>
  );
}

function scoreWords(s: Score): string {
  return `${s.kills}–${s.deaths}`;
}

function Entries({ entries }: { entries: BookEntry[] }) {
  return (
    <div className={styles.scroll}>
      <table className="table" data-testid="opponent-table">
        <thead>
          <tr>
            <th scope="col">Opponent</th>
            <th scope="col">Class</th>
            <th scope="col" className="num">
              You killed
            </th>
            <th scope="col" className="num">
              Killed you
            </th>
            <th scope="col">Where</th>
            <th scope="col">Last met</th>
          </tr>
        </thead>
        <tbody>
          {entries.slice(0, SHOWN).map((e) => (
            <tr key={e.name} id={opponentAnchor(e.name)} data-testid="opponent">
              <th scope="row" className={styles.name}>
                {visible(e.name)}
              </th>
              <td>
                <ClassName token={e.classToken} />
              </td>
              <ScoreCells score={e.total} />
              <td>
                {e.places.map((p) => (
                  <span key={p.map} className={styles.places}>
                    {visible(p.map)} {scoreWords(p)} in {p.matches} {p.matches === 1 ? "match" : "matches"}
                  </span>
                ))}
                {e.openFights > 0 ? (
                  <span className={styles.places}>
                    Open world {scoreWords(e.openWorld)} in {e.openFights} {e.openFights === 1 ? "fight" : "fights"}
                  </span>
                ) : null}
              </td>
              <td>
                <span className={styles.nowrap}>{formatDate(e.lastMet.at)}</span>
                {e.lastMet.where ? <span className={styles.places}>{visible(e.lastMet.where)}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ByClass({ rows }: { rows: ClassRow[] }) {
  return (
    <div className={styles.scroll}>
      <table className="table" data-testid="by-class">
        <thead>
          <tr>
            <th scope="col">Class</th>
            <th scope="col" className="num">
              Opponents
            </th>
            <th scope="col" className="num">
              You killed
            </th>
            <th scope="col" className="num">
              Killed you
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.classToken ?? ""}>
              <th scope="row">
                <ClassName token={r.classToken} />
              </th>
              <td className="num">{r.opponents}</td>
              <ScoreCells score={r} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ByPlace({ rows }: { rows: Place[] }) {
  return (
    <div className={styles.scroll}>
      <table className="table" data-testid="by-place">
        <thead>
          <tr>
            <th scope="col">Battleground</th>
            <th scope="col" className="num">
              Matches
            </th>
            <th scope="col" className="num">
              You killed
            </th>
            <th scope="col" className="num">
              Killed you
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.map}>
              <th scope="row">{visible(p.map)}</th>
              {/* The open world has fights, not matches. */}
              <td className="num">{p.matches > 0 ? p.matches : "—"}</td>
              <ScoreCells score={p} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const KIND_WORDS: Record<PvpMatchTally["kind"], string> = {
  bg: "Battlegrounds",
  arena: "Arena matches",
  shuffle: "Solo shuffles",
};

/** The totals of `char pvp`, as it sent them. */
function Totals({ pvp }: { pvp: CharPvpReport }) {
  if (pvp.database !== "read") {
    return <p data-testid="pvp-no-record">No PvP record: {visible(str(pvp.database_words) ?? "not known")}.</p>;
  }
  const tiles: [string, unknown, string][] = [
    ["Open-world encounters", pvp.world_encounters, "world-encounters"],
    ["Open world: you killed", pvp.world_kills, "world-kills"],
    ["Open world: killed you", pvp.world_deaths, "world-deaths"],
    ["Battlegrounds: you killed", pvp.battleground_kills, "battleground-kills"],
    ["Battlegrounds: killed you", pvp.battleground_deaths, "battleground-deaths"],
  ];
  const tallies = recs(pvp.matches);
  return (
    <>
      <dl className="tiles" data-testid="pvp-totals">
        {tiles.map(([label, value, id]) => (
          <div className="tile" key={id}>
            <dt>{label}</dt>
            <dd data-testid={id}>{dash(num(value))}</dd>
          </div>
        ))}
      </dl>
      {pvp.character_absent ? <p className="muted">Not known: {visible(pvp.character_absent)}.</p> : null}
      {tallies.length > 0 ? (
        <>
          <ul data-testid="pvp-matches">
            {tallies.map((t) => {
              const kind = str(t.kind) ?? "";
              const words = Object.hasOwn(KIND_WORDS, kind) ? KIND_WORDS[kind as PvpMatchTally["kind"]] : visible(kind);
              return (
                <li key={kind}>
                  {words}: {dash(num(t.played))} played
                  {kind === "shuffle" ? "" : `, ${dash(num(t.won))} won, ${dash(num(t.lost))} lost`}
                </li>
              );
            })}
          </ul>
          <p className="muted small">Matches are those of every character of your game account.</p>
        </>
      ) : null}
    </>
  );
}

export interface OpponentBookProps {
  book: Book;
  pvp: CharPvpReport | null;
  synced_at: string | null;
  unreadable: boolean;
  more: boolean;
}

export function OpponentBook({ book, pvp, synced_at, unreadable, more }: OpponentBookProps) {
  const total = num(pvp?.fights_total);
  const sent = recs(pvp?.fights).length;
  return (
    <>
      <Panel id="opponents" title="Your record against each opponent">
        {book.entries.length > 0 ? (
          <>
            <Entries entries={book.entries} />
            {book.entries.length > SHOWN ? (
              <p className="muted small">
                The {SHOWN} you have fought most; {book.entries.length - SHOWN} more are not shown.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="muted" data-testid="no-opponents">
              No opponent yet. Your battlegrounds and open-world fights show here once your computer has synced them.
            </p>
            <SyncSteps scope="matches" subject="This list" />
          </>
        )}
        {total !== null && total > sent ? (
          <p className="muted small" data-testid="partial-fights">
            Open-world figures per opponent cover your newest {sent} of {total} fights.
          </p>
        ) : null}
        {more ? <p className="muted small">Older synced battlegrounds are not counted here.</p> : null}
      </Panel>

      {book.entries.length > 0 ? (
        <div className="grid-2">
          <Panel id="by-class" title="By class">
            <ByClass rows={book.byClass} />
          </Panel>
          <Panel id="by-battleground" title="By battleground">
            <ByPlace rows={book.byPlace} />
          </Panel>
        </div>
      ) : null}

      <Panel id="pvp" title="Totals from your computer" synced={synced_at}>
        {pvp ? <Totals pvp={pvp} /> : <EmptyReport words={WORDS} label="PvP record" unreadable={unreadable} />}
      </Panel>
    </>
  );
}

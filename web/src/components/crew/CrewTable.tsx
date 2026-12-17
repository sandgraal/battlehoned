import Link from "next/link";

import { classByToken } from "@/lib/gamenames";
import { formatDate } from "@/lib/format";
import { visible } from "@/lib/safetext";

import { isoOf, playerHref, timesAgainst, timesWith, type CrewRow } from "./crew";
import styles from "./crew.module.css";

function Seen({ at }: { at: number | null }) {
  const iso = isoOf(at);
  return iso ? <time dateTime={iso}>{formatDate(iso)}</time> : <>never seen</>;
}

export function ratingWord(r: CrewRow["rating"]): string {
  return r === "good" ? "Good" : r === "bad" ? "Bad" : "";
}

/** The crew book's rows: every cell is the player's data, shown as text. */
export function CrewTable({
  rows,
  spy = false,
  book = "",
}: {
  rows: readonly CrewRow[];
  spy?: boolean;
  book?: string;
}) {
  return (
    <div className={styles.table}>
      <table className="table" data-testid="crew-table">
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Class</th>
            <th scope="col">Guild</th>
            <th scope="col">Rating</th>
            <th scope="col">Note</th>
            <th scope="col">Against you</th>
            <th scope="col">With you</th>
            {spy ? <th scope="col">Spy</th> : null}
            <th scope="col">Last seen</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.key} data-testid="crew-row">
              <th scope="row">
                <Link href={playerHref(p.key, book)}>{visible(p.name)}</Link>
                {p.realm ? <span className="muted"> {visible(p.realm)}</span> : null}
              </th>
              <td>{classByToken(p.classToken)?.name ?? (p.classToken ? visible(p.classToken) : "")}</td>
              <td>{p.guild ? visible(p.guild) : ""}</td>
              <td>{[ratingWord(p.rating), p.helpful ? "Helpful" : ""].filter(Boolean).join(", ")}</td>
              <td className={styles.note}>{p.note ? visible(p.note) : ""}</td>
              <td>{timesAgainst(p) ? `${timesAgainst(p)} fights, ${p.kills}-${p.deaths}` : ""}</td>
              <td>{timesWith(p) || ""}</td>
              {spy ? (
                <td>
                  {p.spy ? `${p.spy.sightings} sightings${p.spy.kos ? ", kill on sight" : ""}${p.spy.zone ? `, ${visible(p.spy.zone)}` : ""}` : ""}
                </td>
              ) : null}
              <td>
                <Seen at={p.last} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

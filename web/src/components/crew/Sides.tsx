import Link from "next/link";

import { visible } from "@/lib/safetext";

import { playerHref, queryString, timesAgainst, timesWith, type CrewQuery, type SideCard } from "./crew";
import styles from "./crew.module.css";

const WORDS = {
  enemies: { title: "Enemies", hint: "Against you in a match or the open world, or seen by Spy as an enemy.", one: "enemy", many: "enemies" },
  friends: { title: "Friends", hint: "Grouped with you, or on your side in a match or the open world.", one: "friend", many: "friends" },
} as const;

/** The Enemies and Friends cards, as `wowlab ui` draws them. */
export function Sides({ cards, query }: { cards: SideCard[]; query: CrewQuery }) {
  return (
    <div className={styles.cards} data-testid="crew-sides">
      {cards.map((c) => {
        const w = WORDS[c.side];
        return (
          <section key={c.side} className="panel" aria-label={w.title} data-testid={`crew-card-${c.side}`}>
            <h2>{w.title}</h2>
            <p className="small muted">{w.hint}</p>
            <p data-testid={`crew-count-${c.side}`}>
              {c.count} {c.count === 1 ? w.one : w.many}
            </p>
            <ol className={styles.top}>
              {c.top.map((p) => (
                <li key={p.key}>
                  <Link href={playerHref(p.key, query.book)}>{visible(p.name)}</Link>{" "}
                  <span className="muted">
                    {c.side === "enemies" ? `${timesAgainst(p)} fights` : `${timesWith(p)} times`}
                  </span>
                </li>
              ))}
            </ol>
            {c.count > 0 ? <Link href={`/crew${queryString(query, { side: c.side, page: 1 })}`}>Show every {w.one}</Link> : null}
          </section>
        );
      })}
    </div>
  );
}

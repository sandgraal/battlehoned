import Link from "next/link";
import { Suspense } from "react";

import type { LookupView } from "@/lib/blizzard";
import { formatDate } from "@/lib/format";
import { LISTED_WORDS, listedHref, listedKey, type ListedProfile } from "@/lib/listed";
import type { ListedCard } from "@/lib/roster";

import styles from "./roster.module.css";

const field = (view: LookupView, key: string): string | null => view.fields.find((f) => f.key === key)?.value ?? null;

/** What a card says about the character: Blizzard's public profile, or why there is none. */
export function ListedBody({ profile }: { profile: ListedProfile | null }) {
  if (profile === null) return <p className="muted">Open this character to see its profile.</p>;
  if (profile.status !== "ok") {
    return (
      <p className="muted" data-testid="listed-note" data-status={profile.status}>
        {LISTED_WORDS[profile.status]}
      </p>
    );
  }
  const { view } = profile;
  const facts: [string, string | null][] = [
    ["level", field(view, "level")],
    ["class", field(view, "class")],
    ["race", field(view, "race")],
    ["guild", field(view, "guild")],
  ];
  return (
    <div data-testid="listed-profile">
      <div className={styles.listedTop}>
        {view.portrait ? (
          // Plain <img>: the browser loads Blizzard's portrait from its render host, as the CSP allows.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={view.portrait} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer" data-testid="listed-portrait" />
        ) : null}
        <dl className={styles.listedFacts}>
          {facts.map(([key, value]) => (
            <div key={key}>
              <dt>{key.charAt(0).toUpperCase() + key.slice(1)}</dt>
              <dd data-testid={`listed-${key}`}>{value ?? "—"}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="small muted" data-testid="listed-fetched">
        From Blizzard, fetched <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
      </p>
    </div>
  );
}

async function Answer({ answer }: { answer: Promise<ListedProfile> }) {
  return <ListedBody profile={await answer} />;
}

/**
 * One listed character. The card's name and link show at once; Blizzard's
 * answer fills in when it comes, so a slow one holds nothing else up.
 */
export function ListedCardView({
  card,
  answers,
}: {
  card: ListedCard;
  answers?: Map<string, Promise<ListedProfile>>;
}) {
  const answer = answers?.get(listedKey(card));
  return (
    <li className={`panel ${styles.card}`} data-testid="roster-listed">
      <h2 className={styles.name}>
        <Link href={listedHref(card)}>{card.name}</Link>
      </h2>
      <p className="muted">{card.region.toUpperCase()}</p>
      {answer ? (
        <Suspense fallback={<p className="muted" data-testid="listed-loading">Asking Blizzard…</p>}>
          <Answer answer={answer} />
        </Suspense>
      ) : (
        <ListedBody profile={null} />
      )}
      <p className="small">
        <Link href={listedHref(card)}>See gear and readiness</Link>
      </p>
    </li>
  );
}

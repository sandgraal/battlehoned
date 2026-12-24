import Link from "next/link";

import { EmptyArt } from "@/components/Art";
import { SignInButton } from "@/components/account/SignIn";
import { classStyle } from "@/components/character/Banner";
import { Advanced } from "@/components/roster/Advanced";
import { ListedCardView } from "@/components/roster/ListedCard";
import { SetupNote } from "@/components/ui/SetupNote";
import { SyncedAt, sentAt } from "@/components/ui/SyncedAt";
import { formatDate } from "@/lib/format";
import type { ListedProfile } from "@/lib/listed";
import type { Gains, Named, RosterResult, SyncedCard } from "@/lib/roster";
import { UNREADABLE } from "@/lib/syncwords";

import styles from "./roster.module.css";

function Token({ kind, of }: { kind: string; of: Named | null }) {
  if (!of) return null;
  return (
    <li data-testid={`roster-${kind}`}>
      {of.icon ? (
        // Plain <img>: the browser loads Blizzard's icon from its render host, as the CSP allows.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={of.icon} alt="" width={24} height={24} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      ) : null}
      <span>{of.name}</span>
    </li>
  );
}

function step(from: string | number | null, to: string | number | null): string {
  if (from === null || to === null) return "not recorded";
  return from === to ? `no change (${to})` : `${from} → ${to}`;
}

function Since({ gains }: { gains: Gains | null }) {
  if (gains === null) return <p className="muted">No history synced yet, so no gains to show.</p>;
  if (gains.kind === "first") return <p className="muted">First save on record: nothing to compare yet.</p>;
  return (
    <div>
      <p className="muted">
        Since the save of <time dateTime={gains.since}>{formatDate(gains.since)}</time>
      </p>
      <ul className={styles.gains}>
        <li>Level: {step(gains.levelFrom, gains.levelTo)}</li>
        <li>Item level: {step(gains.itemLevelFrom, gains.itemLevelTo)}</li>
        <li>Gear changes: {gains.gearChanges}</li>
      </ul>
    </div>
  );
}

/** One synced character. `compact` (the home page) keeps who it is, its level and item level. */
export function Card({
  card,
  compact = false,
  failed = false,
}: {
  card: SyncedCard;
  compact?: boolean;
  /** The reports behind the card could not be read just now. */
  failed?: boolean;
}) {
  const Name = compact ? "h3" : "h2";
  return (
    <li className={`panel ${styles.card}`} style={classStyle(card.classToken)} data-testid="roster-card">
      <Name className={styles.name}>
        <Link href={`/c/${card.id}`}>{card.name}</Link>
      </Name>
      <p className="muted">{[card.realm, card.region?.toUpperCase()].filter(Boolean).join(" · ")}</p>
      {compact ? null : (
        <p className="small" data-testid="roster-ways">
          <Link href={`/c/${card.id}`}>Gear</Link> · <Link href={`/c/${card.id}/readiness`}>Readiness</Link>
        </p>
      )}
      <ul className={styles.tokens}>
        <Token kind="class" of={card.cls} />
        <Token kind="race" of={card.race} />
        <Token kind="spec" of={card.spec} />
      </ul>
      <dl className={styles.figures}>
        <div>
          <dt>Level</dt>
          <dd data-testid="roster-level">{card.level ?? "—"}</dd>
        </div>
        <div>
          <dt>Item level</dt>
          <dd data-testid="roster-ilvl">{failed ? <span className="small muted">could not be read</span> : (card.itemLevel ?? "—")}</dd>
        </div>
      </dl>
      {compact ? null : (
        <div data-testid="roster-gains">
          <Since gains={card.gains} />
        </div>
      )}
      {card.unreadable ? (
        <p className="muted">Some of this character could not be read. {UNREADABLE}</p>
      ) : null}
      {compact ? null : <SyncedAt at={sentAt(card.syncedAt, card.unreadable || failed)} />}
    </li>
  );
}

export function Roster({
  result,
  answers,
  justSignedIn = false,
}: {
  result: RosterResult;
  /** Blizzard's answers for the listed cards, as they arrive. */
  answers?: Map<string, Promise<ListedProfile>>;
  justSignedIn?: boolean;
}) {
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>My characters</h1>
        <p className="page-says" data-testid="page-says">
          Sign in with Battle.net to see your characters and their gear. Nothing to install.
        </p>
        <SignInButton />
        <details className="explain">
          <summary>How this works</summary>
          <p>
            Your gear is compared with the best gear for its level, where the site has a list (levels 19, 29, 39, 49
            and 59).
          </p>
        </details>
      </div>
    );
  }
  const { synced, listed } = result;
  return (
    <>
      <div className="page-head">
        <h1>My characters</h1>
        {justSignedIn ? <p role="status" data-testid="signed-in-note">Signed in with Battle.net.</p> : null}
      </div>
      {listed === null ? (
        <p data-testid="roster-listed-unavailable">
          The characters Blizzard listed could not be read. Reload in a minute.
        </p>
      ) : null}
      {synced.length === 0 && (listed === null || listed.length === 0) ? <EmptyArt name="characters" /> : null}
      {synced.length === 0 && listed !== null && listed.length === 0 ? (
        <p data-testid="roster-none">
          Blizzard lists no characters for your account, and none has been sent from a computer yet.
        </p>
      ) : null}
      <ul className={styles.grid}>
        {synced.map((card) => (
          <Card key={card.id} card={card} />
        ))}
        {(listed ?? []).map((card) => (
          <ListedCardView key={`${card.region}/${card.name}`} card={card} answers={answers} />
        ))}
      </ul>
      {synced.length === 0 ? (
        <SetupNote adds="Setting up the app on your computer adds each character's keys and macros, gear history, talents, matches and backups." />
      ) : null}
      <details className="explain" data-testid="explain-characters">
        <summary>How this works</summary>
        <p>
          Signing in with Battle.net is enough to list your characters and their gear, with readiness where the site
          has lists (levels 19, 29, 39, 49 and 59).
        </p>
        <p>Keys, macros, gear history, talents, matches and backups come from the app on your computer.</p>
      </details>
      <Advanced />
    </>
  );
}

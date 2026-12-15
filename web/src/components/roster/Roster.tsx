import Link from "next/link";

import { SignInButton } from "@/components/account/SignIn";
import { classStyle } from "@/components/character/Banner";
import { PlanAction } from "@/components/ui/PlanAction";
import { SyncedAt } from "@/components/ui/SyncedAt";
import { formatDate } from "@/lib/format";
import type { Gains, ListedCard, Named, RosterResult, SyncedCard } from "@/lib/roster";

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

function InstallAddon() {
  return (
    <details className={styles.install}>
      <summary>Install the lab-addon</summary>
      <p className="muted">It records your character for the next sync. Close the game first.</p>
      <PlanAction
        kind="addon_lab"
        body={{ action: "install" }}
        words={["uv", "run", "wowlab", "addon", "install", "lab"]}
        label="Install the lab-addon"
      />
    </details>
  );
}

function Card({ card }: { card: SyncedCard }) {
  return (
    <li className={`panel ${styles.card}`} style={classStyle(card.classToken)} data-testid="roster-card">
      <h2 className={styles.name}>
        <Link href={`/c/${card.id}`}>{card.name}</Link>
      </h2>
      <p className="muted">{[card.realm, card.region?.toUpperCase()].filter(Boolean).join(" · ")}</p>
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
          <dd data-testid="roster-ilvl">{card.itemLevel ?? "—"}</dd>
        </div>
      </dl>
      <div data-testid="roster-gains">
        <Since gains={card.gains} />
      </div>
      {card.unreadable ? (
        <p className="muted">Some of this character could not be read. Update wowlab on your computer and sync again.</p>
      ) : null}
      <SyncedAt at={card.syncedAt} />
      <InstallAddon />
    </li>
  );
}

function Waiting({ card }: { card: ListedCard }) {
  return (
    <li className={`panel ${styles.card}`} data-testid="roster-listed">
      <h2 className={styles.name}>{card.name}</h2>
      <p className="muted">{card.region.toUpperCase()}</p>
      <p>Blizzard lists this character, and your computer has not synced it yet.</p>
      <p>
        <Link href="/me">Make a login code and follow the steps</Link>
      </p>
    </li>
  );
}

export function Roster({ result }: { result: RosterResult }) {
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>My characters</h1>
        <p>Sign in to see the characters you have synced.</p>
        <SignInButton />
      </div>
    );
  }
  const { synced, listed } = result;
  return (
    <>
      <div className="page-head">
        <h1>My characters</h1>
      </div>
      {listed === null ? (
        <p data-testid="roster-listed-unavailable">
          The characters Blizzard listed could not be read. Reload in a minute.
        </p>
      ) : null}
      {synced.length === 0 ? (
        <p data-testid="roster-none">
          No character is synced yet. <Link href="/me">Make a login code and follow the steps</Link> on your computer.
        </p>
      ) : null}
      <ul className={styles.grid}>
        {synced.map((card) => (
          <Card key={card.id} card={card} />
        ))}
        {(listed ?? []).map((card) => (
          <Waiting key={`${card.region}/${card.name}`} card={card} />
        ))}
      </ul>
    </>
  );
}

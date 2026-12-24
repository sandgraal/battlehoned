/**
 * The home page of a signed-in player (M31-17): the character played last,
 * what to do next for it, the last match, the last backup, the keys, and the
 * other characters. Each part waits for its own read and fails alone.
 */

import Link from "next/link";
import { Suspense, type ReactNode } from "react";

import { ApplyOnMyPc } from "@/components/ApplyOnMyPc";
import { snapCreatePlan } from "@/components/backups/backupPlans";
import { CharacterBanner, classStyle } from "@/components/character/Banner";
import { STILL_SAVING } from "@/components/matches/shared";
import { NextSteps, ReadinessSummary } from "@/components/readiness/Readiness";
import { ResultTag } from "@/components/ResultTag";
import { ListedCardView } from "@/components/roster/ListedCard";
import { Card } from "@/components/roster/Roster";
import styles from "@/components/roster/roster.module.css";
import { LocalTime } from "@/components/ui/LocalTime";
import { SetupNote } from "@/components/ui/SetupNote";
import { matchHref } from "@/lib/anchors";
import { cachedLookup, parseLookup, type LookupView } from "@/lib/blizzard";
import { attempt, banner } from "@/lib/character";
import { fixFirstOf } from "@/lib/fixfirst";
import { formatDuration, plural } from "@/lib/format";
import {
  cardOf,
  readBackups,
  readCardRows,
  readKeys,
  readLastMatch,
  readPeople,
  readTwink,
  reportsOf,
  type Backups,
  type HomeSession,
  type LastMatch,
  type People,
  type Reports,
} from "@/lib/home";
import { listedHref, listedKey } from "@/lib/listed";
import { lookupReadiness } from "@/lib/lookupReadiness";
import { backupSince } from "@/lib/planstate";
import { backupsView, whenShown } from "@/lib/practice";
import { readinessView } from "@/lib/readiness";
import type { Base, ListedCard } from "@/lib/roster";
import { visible } from "@/lib/safetext";

/** A part still being read. */
function Waiting({ title }: { title: string }) {
  return (
    <section className="panel home-part" aria-label={title} aria-busy="true">
      <p className="muted">{title}…</p>
    </section>
  );
}

function Part({ title, testId, children }: { title: string; testId: string; children: ReactNode }) {
  return (
    <section className="panel home-part" aria-label={title} data-testid={testId}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

const cannot = (what: string) => <p className="muted">{what} cannot be shown now.</p>;

// ─── the character played last ──────────────────────────────────────────────

async function Hero({ base, rows }: { base: Base; rows: Promise<unknown[] | null> }) {
  const got = await rows;
  const gear = got ? reportsOf(base.id, got).reports["char gear"]?.body : undefined;
  const made = gear ? attempt(() => banner(gear)) : null;
  if (made?.ok) {
    return <CharacterBanner banner={made.value} buttons={[]} synced={null} href={`/c/${base.id}`} />;
  }
  const who = cardOf(base, got);
  return (
    <section className="panel home-part" style={classStyle(who.classToken)} aria-label="The character" data-testid="home-character">
      <h1>
        <Link href={`/c/${base.id}`}>{who.name}</Link>
      </h1>
      <p className="muted">{[who.level === null ? null : `Level ${who.level}`, who.cls?.name].filter(Boolean).join(" · ")}</p>
      {got === null ? cannot("Its gear") : <p className="muted">No gear has been sent for this character yet.</p>}
    </section>
  );
}

/** Another of the synced characters in the banner's place. */
function Switch({ current, others }: { current: string; others: Base[] }) {
  return (
    <details className="home-switch" data-testid="home-switch">
      <summary>Switch character</summary>
      <ul>
        {others
          .filter((c) => c.id !== current)
          .map((c) => (
            <li key={c.id}>
              <Link href={`/?c=${c.id}`}>
                {visible(c.name.replace("-", " "))}
                {c.level === null ? "" : ` · ${c.level}`}
              </Link>
            </li>
          ))}
      </ul>
    </details>
  );
}

async function DoNext({ id, reports }: { id: string; reports: Promise<Reports | null> }) {
  const got = await reports;
  const full = `/c/${id}/readiness`;
  if (got === null) return <Part title="Do next" testId="home-next">{cannot("Gear readiness")}</Part>;
  const twink = got.reports["char twink"]?.body;
  const made = twink ? attempt(() => readinessView(twink)) : null;
  if (!made?.ok) {
    return (
      <Part title="Do next" testId="home-next">
        <p className="muted">
          {made || got.unreadable.includes("char twink") ? "Gear readiness cannot be shown now." : "No gear readiness for this character yet."}{" "}
          <Link href={full}>Gear readiness</Link>
        </p>
      </Part>
    );
  }
  const view = made.value;
  return (
    <section className="panel home-part home-next" aria-label="Gear readiness" data-testid="home-next">
      <div>
        <ReadinessSummary view={view} planner={false} />
        {view.keptAt ? (
          <p className="small muted">
            This is gear from <LocalTime iso={view.keptAt} />: a later session ended before the gear was read again.
          </p>
        ) : null}
        <p>
          <Link href={full} data-testid="home-readiness">
            Every slot
          </Link>
        </p>
      </div>
      <NextSteps view={view} base={full} more={false} />
    </section>
  );
}

// ─── the three cards ────────────────────────────────────────────────────────

/** `names` holds the characters to name: the ones not already at the top of the page. */
async function Match({ read, names }: { read: Promise<LastMatch | null>; names: Map<string, string> }) {
  const got = await read;
  let body: ReactNode;
  if (got === null) body = cannot("Your last match");
  else if (got.match === null) body = <p className="muted">No battlegrounds synced yet.</p>;
  else {
    const { match, characterId } = got;
    const name = names.get(characterId);
    body = (
      <>
        <p className="home-fact">
          <ResultTag result={match.result} /> <Link href={matchHref(characterId, match.match_id)}>{visible(match.map)}</Link>
        </p>
        <p className="small muted">
          {name ? `${name} · ` : ""}
          {formatDuration(match.duration_s)} long · {plural(match.stats.killing_blows, "killing blow")} ·{" "}
          {plural(match.stats.deaths, "death")} · <LocalTime iso={match.started_at} />
        </p>
        {match.status === "provisional" ? <p className="small muted">{STILL_SAVING}</p> : null}
      </>
    );
  }
  return (
    <Part title="Last match" testId="home-match">
      {body}
    </Part>
  );
}

async function Backup({ read }: { read: Promise<Backups | null> }) {
  const got = await read;
  const snap = got?.practice.reports["snap list"] ?? null;
  const made = snap ? attempt(() => backupsView(snap.body, null)) : null;
  const view = made?.ok ? made.value : null;
  const unreadable = got === null || got.practice.unreadable.includes("snap list") || (made !== null && !made.ok);
  // As Backups: a backup made from the site after the list is the last one.
  const since = got && snap ? backupSince(got.plans, snap.synced_at) : null;
  const newest = view?.snapshots[0] ?? null;
  return (
    <Part title="Last backup" testId="home-backup">
      {unreadable ? (
        cannot("Your backups")
      ) : !view ? (
        <p className="muted">Your backups show here once the app has sent them.</p>
      ) : since !== null ? (
        <p className="home-fact">
          <LocalTime iso={since} />
        </p>
      ) : newest ? (
        <p className="home-fact">{newest.created === null ? whenShown(null) : <LocalTime iso={newest.created} />}</p>
      ) : (
        <p className="muted">No backups yet.</p>
      )}
      {view ? <ApplyOnMyPc setup={{ kind: "on" }} plan={snapCreatePlan("", false)} label="Back up now" /> : null}
      <p className="small">
        <Link href="/backups">Backups</Link>
      </p>
    </Part>
  );
}

async function Keys({ id, reports }: { id: string; reports: Promise<Reports | null> }) {
  const got = await reports;
  const page = `/c/${id}/keybinds`;
  const fix = got ? fixFirstOf(got.reports) : null;
  const first = fix?.kind === "ok" ? fix.advice[0] : undefined;
  return (
    <Part title="Keys and macros" testId="home-keys">
      {fix === null || fix.kind === "unreadable" || (fix.kind === "none" && got?.unreadable.length) ? (
        cannot("Your keys and macros")
      ) : fix.kind === "none" ? (
        <p className="muted">Keys and macros show here once the app has sent them.</p>
      ) : first ? (
        <>
          <p className="home-fact">
            <Link href={`${page}#advice`}>{first.title}</Link>
          </p>
          {fix.advice.length > 1 ? <p className="small muted">and {fix.advice.length - 1} more to fix</p> : null}
        </>
      ) : (
        <p className="muted">Nothing to fix first.</p>
      )}
      <p className="small">
        <Link href={page}>Keys</Link> · <Link href={`${page}#macros`}>Macros</Link>
      </p>
    </Part>
  );
}

// ─── the other characters ───────────────────────────────────────────────────

async function SyncedOthers({ others, rows }: { others: Base[]; rows: Promise<unknown[] | null> }) {
  const got = await rows;
  return others.map((base) => <Card key={base.id} card={cardOf(base, got)} compact />);
}

function Others({ synced, rows, listed }: { synced: Base[]; rows: Promise<unknown[] | null>; listed: ListedCard[] | null }) {
  return (
    <section className="home-others" aria-label="Your other characters" data-testid="home-others">
      <div className="home-others-head">
        {synced.length || listed?.length ? <h2>Other characters</h2> : null}
        <Link href="/characters" data-testid="home-characters">
          My characters
        </Link>
      </div>
      {listed === null ? <p className="muted">The characters Blizzard listed could not be read. Reload in a minute.</p> : null}
      <ul className={styles.grid}>
        <Suspense>
          <SyncedOthers others={synced} rows={rows} />
        </Suspense>
        {(listed ?? []).map((c) => (
          <ListedCardView key={listedKey(c)} card={c} heading="h3" />
        ))}
      </ul>
    </section>
  );
}

// ─── the page ───────────────────────────────────────────────────────────────

const SETUP = "Keys, macros, backups and matches need the app on your computer.";

/** What this server already holds of a listed character; Blizzard is not asked. */
function held(card: ListedCard): LookupView | null {
  const parsed = parseLookup({ region: card.region, name: card.name });
  const got = parsed.ok ? cachedLookup(parsed.query) : null;
  return got?.status === "ok" ? got.view : null;
}

/** No computer has sent a character: what Blizzard listed, and the one thing to set up. */
function FromBlizzard({ listed }: { listed: ListedCard[] | null }) {
  const [first, ...others] = listed ?? [];
  const view = first ? held(first) : null;
  const readiness = view ? lookupReadiness(view) : null;
  return (
    <>
      {first ? (
        <ul className={`${styles.grid} home-first`}>
          <ListedCardView
            card={first}
            heading="h1"
            answers={view ? new Map([[listedKey(first), Promise.resolve({ status: "ok" as const, view, cached: true })]]) : undefined}
          />
        </ul>
      ) : (
        <h1>Your characters</h1>
      )}
      {first && readiness?.status === "ready" ? (
        <section className="panel home-part home-next" aria-label="Gear readiness" data-testid="home-next">
          <div>
            <ReadinessSummary view={readiness.view} planner={false} />
            <p>
              <Link href={listedHref(first)} data-testid="home-readiness">
                Every slot
              </Link>
            </p>
          </div>
          <NextSteps view={readiness.view} base={listedHref(first)} more={false} />
        </section>
      ) : null}
      {listed === null ? (
        <p>The characters Blizzard listed could not be read. Reload in a minute.</p>
      ) : first ? null : (
        <p data-testid="roster-none">Blizzard lists no characters for your account, and none has been sent from a computer yet.</p>
      )}
      <SetupNote adds={SETUP} />
      <Others synced={[]} rows={Promise.resolve([])} listed={others} />
    </>
  );
}

function Synced({ session, people, asked }: { session: HomeSession; people: People & { synced: Base[] }; asked: string | null }) {
  // The one asked for, else the one played last.
  const current = people.synced.find((c) => c.id === asked) ?? people.synced[0];
  if (!current) return null;
  const rows = readCardRows(session, people.synced);
  const twink = readTwink(session, current.id);
  const keys = readKeys(session, current.id);
  const names = new Map(people.synced.filter((c) => c !== current).map((c) => [c.id, visible(c.name.replace("-", " "))]));
  return (
    <>
      <Suspense fallback={<Waiting title="Your character" />}>
        <Hero base={current} rows={rows} />
      </Suspense>
      {people.synced.length > 1 ? <Switch current={current.id} others={people.synced} /> : null}
      <Suspense fallback={<Waiting title="Do next" />}>
        <DoNext id={current.id} reports={twink} />
      </Suspense>
      <div className="home-cards">
        <Suspense fallback={<Waiting title="Last match" />}>
          <Match read={readLastMatch(session)} names={names} />
        </Suspense>
        <Suspense fallback={<Waiting title="Last backup" />}>
          <Backup read={readBackups(session)} />
        </Suspense>
        <Suspense fallback={<Waiting title="Keys and macros" />}>
          <Keys id={current.id} reports={keys} />
        </Suspense>
      </div>
      <Others synced={people.synced.filter((c) => c.id !== current.id)} rows={rows} listed={people.listed} />
    </>
  );
}

export async function Yours({ session, asked }: { session: HomeSession; asked: string | null }) {
  const people = await readPeople(session);
  const { synced, listed } = people;
  let body: ReactNode;
  if (synced === null) {
    // Whether there are characters is not known; what does not need one still shows.
    body = (
      <>
        <h1>Your characters</h1>
        <p className="muted">Your characters cannot be shown now. Reload in a minute.</p>
        <div className="home-cards">
          <Suspense fallback={<Waiting title="Last match" />}>
            <Match read={readLastMatch(session)} names={new Map()} />
          </Suspense>
          <Suspense fallback={<Waiting title="Last backup" />}>
            <Backup read={readBackups(session)} />
          </Suspense>
        </div>
        <Others synced={[]} rows={Promise.resolve([])} listed={listed} />
      </>
    );
  } else if (synced.length === 0) {
    body = <FromBlizzard listed={listed} />;
  } else {
    body = <Synced session={session} people={{ synced, listed }} asked={asked} />;
  }
  return (
    <div className="char-page home-yours" data-testid="home-yours">
      {body}
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
    </div>
  );
}

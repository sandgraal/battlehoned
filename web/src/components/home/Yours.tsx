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
import { HisLine } from "@/components/HisLine";
import { NotSynced } from "@/components/character/ReportPanel";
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
import { keysAdvice } from "@/lib/fixfirst";
import { formatDuration, plural } from "@/lib/format";
import {
  cardOf,
  readBackups,
  readCardRows,
  readHeld,
  readKeys,
  readLastMatch,
  readPeople,
  readTwink,
  reportsOf,
  type Backups,
  type HomeSession,
  type Keys as KeysRead,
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
import type { PageKind } from "@/lib/reports";
import { visible } from "@/lib/safetext";

// ─── what stands in a part's place while it is read ─────────────────────────
// Each is laid out as the part it stands for, with words of the usual length
// that are not shown, so nothing moves when the part arrives.

/** Said over a placeholder, out of the flow so it moves nothing. */
const loading = <p className="muted small home-loading">Loading…</p>;

function WaitingNext() {
  return (
    <section className="panel home-part home-next home-waiting" aria-label="Do next" aria-busy="true">
      {loading}
      <div>
        <div className="ready-summary">
          <div className="ready-gauge home-ghost" />
          <div className="ready-summary-text home-ghost">
            <p className="ready-headline">
              <strong>50% ready</strong> for level 39
            </p>
            <p className="small">Compared on 12 of 17 slots; 3 worn items could not be scored; 2 more cannot be compared.</p>
          </div>
        </div>
        <p className="home-ghost">Every slot</p>
      </div>
      <div>
        <h2 className="ready-h">Do next</h2>
        <ol className="ready-next home-ghost">
          {["Choker of the Fire Lord", "Black Slippers", "Ring of Spell Power"].map((item) => (
            <li key={item}>
              Finger 1: get {item} <span className="gap-chip">+10.0</span>
              <span className="small muted"> Can be traded or sold to you.</span>
            </li>
          ))}
        </ol>
        <p className="small home-ghost">Those take you from 50% to 70% ready.</p>
      </div>
    </section>
  );
}

function WaitingCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel home-part home-waiting" aria-label={title} aria-busy="true">
      {loading}
      <h2>{title}</h2>
      <div className="home-ghost">{children}</div>
    </section>
  );
}

const waitingMatch = (
  <WaitingCard title="Last match">
    <p className="home-fact">Victory Warsong Gulch</p>
    <p className="small">15:00 long · 5 killing blows · 2 deaths · 20 Dec 2026, 14:00 GMT-6</p>
  </WaitingCard>
);

const waitingBackup = (
  <WaitingCard title="Last backup">
    <p className="home-fact">14 Dec 2026, 02:52 GMT-6</p>
    <span className="button button-ghost">Back up now</span>
    <p className="small">Backups</p>
  </WaitingCard>
);

const waitingKeys = (
  <WaitingCard title="Keys and macros">
    <p className="home-fact">Something to fix first on your keys</p>
    <p className="small">and 2 more to fix</p>
    <p className="small">Keys · Macros</p>
  </WaitingCard>
);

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

/** The banner from the character's row alone, in the place of the one still being read. */
function WaitingHero({ base }: { base: Base }) {
  const who = cardOf(base, null);
  return (
    <CharacterBanner
      banner={{
        name: who.name,
        folder: null,
        level: who.level,
        classToken: who.classToken,
        className: who.cls?.name ?? null,
        race: null,
        spec: null,
        itemLevel: "…",
        guild: null,
        guildUrl: null,
        region: null,
        savedAt: base.snapshotAt,
        gearKeptAt: null,
        line: [who.level === null ? null : `Level ${who.level}`, who.cls?.name].filter(Boolean).join(" · "),
      }}
      buttons={[]}
      synced={null}
      href={`/c/${base.id}`}
    />
  );
}

async function Hero({ base, rows }: { base: Base; rows: Promise<unknown[] | null> }) {
  const got = await rows;
  const reports = got ? reportsOf(base.id, got) : null;
  const gear = reports?.reports["char gear"]?.body;
  const made = gear ? attempt(() => banner(gear)) : null;
  if (made?.ok) {
    // No region chip here: on a phone it takes a line of its own, which the waiting banner could not hold.
    return <CharacterBanner banner={{ ...made.value, region: null }} buttons={[]} synced={null} href={`/c/${base.id}`} />;
  }
  const who = cardOf(base, got);
  const unreadable = made !== null || reports?.unreadable.includes("char gear");
  return (
    <section className="panel home-part" style={classStyle(who.classToken)} aria-label="The character" data-testid="home-character">
      <h1>
        <Link href={`/c/${base.id}`}>{who.name}</Link>
      </h1>
      <p className="muted">{[who.level === null ? null : `Level ${who.level}`, who.cls?.name].filter(Boolean).join(" · ")}</p>
      {got === null ? (
        cannot("Its gear")
      ) : unreadable ? (
        <NotSynced kind="char gear" unreadable />
      ) : (
        <p className="muted">No gear has been sent for this character yet.</p>
      )}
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
              <Link href={`/?c=${c.id}`} prefetch={false}>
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
  return <Next id={id} got={await reports} />;
}

/** Also drawn with nothing to wait for, so that it is there before what follows it. */
function Next({ id, got }: { id: string; got: Reports | null }) {
  const full = `/c/${id}/readiness`;
  if (got === null) return <Part title="Do next" testId="home-next">{cannot("Gear readiness")}</Part>;
  const twink = got.reports["char twink"]?.body;
  const made = twink ? attempt(() => readinessView(twink)) : null;
  if (!made?.ok) {
    return (
      <Part title="Do next" testId="home-next">
        <p className="muted">
          {made || got.unreadable.includes("char twink") ? "Gear readiness cannot be shown now." : "No gear readiness for this character yet. Log in and out with the app running."}{" "}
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
  else if (got.match === null) body = <p className="muted">No battlegrounds synced yet. Play one with the app running.</p>;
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

async function Keys({ id, read }: { id: string; read: Promise<KeysRead | null> }) {
  const got = await read;
  const page = `/c/${id}/keybinds`;
  const sent = got && ["binds coach", "macros list", "macros check"].some((k) => k in got.reports.reports);
  const unreadable = new Set<PageKind>(got?.reports.unreadable);
  const advice = got && sent ? attempt(() => keysAdvice(got.reports.reports, got.record, unreadable).advice) : null;
  const all = advice?.ok ? advice.value : [];
  const first = all[0];
  // Nothing to fix is only said when everything it would be worked out from was read.
  const failed = got === null || advice?.ok === false || (!first && unreadable.size > 0);
  return (
    <Part title="Keys and macros" testId="home-keys">
      {failed ? (
        cannot("Your keys and macros")
      ) : !sent ? (
        <p className="muted">Keys and macros show here once the app has sent them.</p>
      ) : first ? (
        <>
          <p className="home-fact">
            <Link href={`${page}#advice`}>{first.title}</Link>
          </p>
          {all.length > 1 ? <p className="small muted">and {all.length - 1} more to fix</p> : null}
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

/** The other synced characters; with `waiting`, as their rows alone give them. */
function syncedCards(others: Base[], rows: unknown[] | null, waiting = false) {
  return others.map((base) => <Card key={base.id} card={cardOf(base, rows)} compact failed={!waiting && rows === null} />);
}

async function SyncedOthers({ others, rows }: { others: Base[]; rows: Promise<unknown[] | null> }) {
  return syncedCards(others, await rows);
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
        <Suspense fallback={syncedCards(synced, null, true)}>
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
  // In `readPeople`'s order, by name: what this server holds of them changes between visits.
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

/**
 * Until it is known which parts have anything to read: the banner from the
 * character's row, and room enough below that the footer stays off the screen.
 * Full-size placeholders here would fold up, and move the page, for a player
 * who has sent little.
 */
function WaitingBody({ synced, current }: { synced: Base[]; current: Base }) {
  return (
    <>
      <WaitingHero base={current} />
      {synced.length > 1 ? <Switch current={current.id} others={synced} /> : null}
      <div className="home-rest" aria-busy="true">
        <p className="muted">Loading…</p>
        <HisLine line="loading" />
      </div>
    </>
  );
}

/** Every read the parts need, each already started. */
interface Reads {
  held: ReturnType<typeof readHeld>;
  rows: Promise<unknown[] | null>;
  twink: Promise<Reports | null>;
  keys: Promise<KeysRead | null>;
  match: Promise<LastMatch | null>;
  backups: Promise<Backups | null>;
}

async function SyncedBody({ people, current, reads }: { people: People & { synced: Base[] }; current: Base; reads: Reads }) {
  // What was sent at all: a part with nothing to read gets no full-size placeholder.
  const sent = await reads.held;
  const has = (...kinds: string[]) => sent === null || sent.some((r) => r.id === current.id && kinds.includes(r.kind));
  const nothing = reportsOf(current.id, []);
  const keys = has("binds coach", "macros list", "macros check") ? reads.keys : Promise.resolve({ reports: nothing, record: null });
  const backups =
    sent === null || sent.some((r) => r.kind === "snap list")
      ? reads.backups
      : Promise.resolve({ practice: { reports: {}, unreadable: [] }, plans: [] });
  const names = new Map(people.synced.filter((c) => c !== current).map((c) => [c.id, visible(c.name.replace("-", " "))]));
  return (
    <>
      <Suspense fallback={<WaitingHero base={current} />}>
        <Hero base={current} rows={reads.rows} />
      </Suspense>
      {people.synced.length > 1 ? <Switch current={current.id} others={people.synced} /> : null}
      {has("char twink") ? (
        <Suspense fallback={<WaitingNext />}>
          <DoNext id={current.id} reports={reads.twink} />
        </Suspense>
      ) : (
        <Next id={current.id} got={nothing} />
      )}
      <div className="home-cards">
        <Suspense fallback={waitingMatch}>
          <Match read={reads.match} names={names} />
        </Suspense>
        <Suspense fallback={waitingBackup}>
          <Backup read={backups} />
        </Suspense>
        <Suspense fallback={waitingKeys}>
          <Keys id={current.id} read={keys} />
        </Suspense>
      </div>
      <Others synced={people.synced.filter((c) => c.id !== current.id)} rows={reads.rows} listed={people.listed} />
    </>
  );
}

function Synced({ session, people, asked }: { session: HomeSession; people: People & { synced: Base[] }; asked: string | null }) {
  // The one asked for, else the one played last.
  const current = people.synced.find((c) => c.id === asked) ?? people.synced[0];
  if (!current) return null;
  // All started here, so none of them waits for another.
  const reads: Reads = {
    held: readHeld(session),
    rows: readCardRows(session, people.synced),
    twink: readTwink(session, current.id),
    keys: readKeys(session, current.id),
    match: readLastMatch(session),
    backups: readBackups(session),
  };
  return (
    <Suspense fallback={<WaitingBody synced={people.synced} current={current} />}>
      <SyncedBody people={people} current={current} reads={reads} />
    </Suspense>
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
          <Suspense fallback={waitingMatch}>
            <Match read={readLastMatch(session)} names={new Map()} />
          </Suspense>
          <Suspense fallback={waitingBackup}>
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
    <div className={`char-page home-yours${synced?.length ? " home-synced" : ""}`} data-testid="home-yours">
      {body}
      <p className="private-note" data-testid="private-note">
        <span aria-hidden="true">🔒</span> Only you see this page.
      </p>
    </div>
  );
}

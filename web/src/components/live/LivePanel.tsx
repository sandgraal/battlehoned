"use client";

import { BATTLEHONED } from "@/lib/command";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { EmptyArt } from "@/components/Art";
import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { LocalCommand } from "@/components/ui/LocalCommand";
import { Panel } from "@/components/ui/Panel";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { mapAnchor, matchHref, opponentAnchor } from "@/lib/anchors";
import { formatDate, formatDuration, formatLevels, formatNumber } from "@/lib/format";
import type { LiveRecap } from "@/lib/live";
import { length } from "@/lib/practice-segments";
import { visible } from "@/lib/safetext";

import type { CastsView, LiveFeed, MatchView, RecapView } from "./feed";

/** How often the page asks for news while it is on screen. */
export const POLL_MS = 15_000;

type State = "watching" | "reconnecting" | "signed-out";

const STATE_TEXT: Record<State, string> = {
  watching: "This page checks for a newer sync every few seconds while it is open.",
  reconnecting: "Could not check for news. Trying again…",
  "signed-out": "Your sign-in has ended. Sign in again to keep watching.",
};

export function isFeed(v: unknown): v is LiveFeed {
  if (typeof v !== "object" || v === null) return false;
  const { match, recap } = v as Record<string, unknown>;
  return typeof match === "object" && typeof recap === "object" && recap !== null && "kind" in recap;
}

/** Asks `/live/feed` again and again; one request at a time, none while hidden. */
function usePoll(initial: LiveFeed): [LiveFeed, State] {
  const [feed, setFeed] = useState(initial);
  const [state, setState] = useState<State>("watching");
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      let next: State = "watching";
      if (!document.hidden) {
        try {
          const res = await fetch("/live/feed", { cache: "no-store", credentials: "same-origin" });
          if (res.status === 401) next = "signed-out";
          else {
            const body: unknown = res.ok ? await res.json() : null;
            if (!isFeed(body)) next = "reconnecting";
            else if (!stopped) setFeed(body);
          }
        } catch {
          next = "reconnecting";
        }
      }
      if (stopped) return;
      setState(next);
      if (next !== "signed-out") timer = setTimeout(() => void ask(), POLL_MS);
    };
    timer = setTimeout(() => void ask(), POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return [feed, state];
}

function SyncedMatch({ match, character }: { match: LiveRecap | null; character: string | null }) {
  return (
    <Panel title="Newest synced match">
      {match === null ? (
        <>
          <EmptyArt name="offline" />
          <p className="muted" data-testid="live-no-match">
            No match has synced yet. A recap appears here soon after the companion sends it.
          </p>
          <SyncSteps scope="matches" subject="A synced match" />
        </>
      ) : (
        <div data-testid="live-match" data-status={match.status}>
          <span className="live-scene">
            <MatchScene map={match.map} result={match.result} small />
          </span>
          <p>
            <ResultTag result={match.result} /> <Link href={`/r/${encodeURIComponent(match.id)}`}>{visible(match.map)}</Link>{" "}
            <StatusBadge status={match.status} />
          </p>
          <p className="muted">
            {match.bracket ? `${formatLevels(visible(match.bracket))} · ` : ""}
            {formatDuration(match.duration_s)} · {formatNumber(match.stats.damage)} damage ·{" "}
            {formatNumber(match.stats.healing)} healing · {match.stats.killing_blows} killing blows ·{" "}
            {match.stats.deaths} deaths · {formatDate(match.started_at)}
          </p>
          <p className="small" data-testid="live-match-links">
            {character ? (
              <>
                <Link href={matchHref(character, match.match_id)}>Full recap: deaths, rivals and opponents</Link> ·{" "}
                <Link href={`/c/${character}/opponents`}>Season and opponents</Link> ·{" "}
              </>
            ) : null}
            <Link href={`/r/${encodeURIComponent(match.id)}`}>Share page</Link>
          </p>
          {match.status === "provisional" ? (
            <p className="small" data-testid="live-provisional">
              Provisional: the game has not finished writing this match, so the figures may still change. The final
              recap replaces it.
            </p>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

const NO_CASTS: Record<Exclude<CastsView["kind"], "ok">, string> = {
  "not-synced": "What you cast has not synced yet.",
  unreadable: "The synced list of casts could not be read. Update battlehoned on your computer and sync again.",
  "other-log": "The synced casts are from another combat log or character than this match.",
  "no-times": "The synced casts cannot be matched to this match's times.",
  none: "The synced list holds no casts of yours in this match's time.",
};

function Casts({ casts }: { casts: CastsView }) {
  if (casts.kind !== "ok") {
    return (
      <p className="muted" data-testid="live-casts-none" data-reason={casts.kind}>
        {NO_CASTS[casts.kind]}
      </p>
    );
  }
  return (
    <div data-testid="live-casts">
      <p>
        {formatNumber(casts.casts)} {casts.casts === 1 ? "cast" : "casts"} and {formatNumber(casts.damage)} damage in{" "}
        {casts.segments.length} {casts.segments.length === 1 ? "stretch" : "stretches"} of fighting.
      </p>
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Began</th>
              <th scope="col" className="num">
                Length
              </th>
              <th scope="col" className="num">
                Casts
              </th>
              <th scope="col" className="num">
                Damage
              </th>
              <th scope="col">Hit</th>
            </tr>
          </thead>
          <tbody>
            {casts.segments.map((s) => (
              <tr key={s.index}>
                <td>{s.clock}</td>
                <td className="num mono">{length(s.seconds)}</td>
                <td className="num mono">{formatNumber(s.casts)}</td>
                <td className="num mono">{formatNumber(s.damage)}</td>
                <td>{s.targets.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {casts.cut ? <p className="small muted">Older stretches were left out of the sync.</p> : null}
    </div>
  );
}

function LogMatch({ match, character }: { match: MatchView; character: string | null }) {
  return (
    <div data-testid="live-recap" data-provisional={match.provisional}>
      <p>
        <strong>{match.zone}</strong>{" "}
        {match.result ? <ResultTag result={match.result === "won" ? "win" : "loss"} /> : null}{" "}
        <StatusBadge status={match.provisional ? "provisional" : "final"} />
      </p>
      <p className="muted">
        {match.startedAt ? formatDate(match.startedAt) : "Time not in the log"}
        {match.durationS !== null ? ` · ${formatDuration(match.durationS)}` : ""}
        {match.killingBlows !== null ? ` · ${match.killingBlows} killing blows` : ""}
        {match.deaths !== null ? ` · ${match.deaths} deaths` : ""}
      </p>
      {match.provisional ? (
        <p className="small" data-testid="live-recap-provisional">
          Provisional: the log does not show this match&apos;s end yet.
        </p>
      ) : null}
      {match.logOff ? <p className="small muted">The combat log was off during this match.</p> : null}
      {match.unknownMap ? <p className="small muted">This place may not be a battleground or arena.</p> : null}
      {match.opponents.length ? (
        <>
          <h3>Who fought you</h3>
          <ul data-testid="live-opponents">
            {match.opponents.map((o, i) => (
              <li key={i}>
                {character && o.book ? (
                  <a href={`/c/${character}/opponents#${opponentAnchor(o.book)}`}>{o.name}</a>
                ) : (
                  o.name
                )}{" "}
                <span className="muted">
                  {o.hits} {o.hits === 1 ? "hit" : "hits"}
                  {o.youKilled ? " · you killed them" : ""}
                  {o.killedYou ? " · killed you" : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {character ? (
        <p className="small" data-testid="live-recap-links">
          <a href={`#${mapAnchor(match.zone)}`}>Your record on this battleground</a> ·{" "}
          <Link href={`/c/${character}/matches`}>All battlegrounds</Link> ·{" "}
          <Link href={`/c/${character}/practice`}>Practice</Link>
        </p>
      ) : null}
      <h3>What you cast</h3>
      <Casts casts={match.casts} />
      {match.command ? (
        <>
          <p className="small muted">Spell by spell, on your computer:</p>
          <LocalCommand words={match.command} label="This match's casts" />
        </>
      ) : null}
    </div>
  );
}

function Recap({ recap, character }: { recap: RecapView; character: string | null }) {
  return (
    <Panel title="Latest match in your combat log" synced={recap.kind === "ok" ? recap.synced_at : null}>
      {recap.kind !== "ok" ? (
        <EmptyReport words={[...BATTLEHONED, "live", "recap"]} label="Latest match" scope="reports" unreadable={recap.kind === "unreadable"} />
      ) : recap.match ? (
        <LogMatch match={recap.match} character={character} />
      ) : (
        <p className="muted" data-testid="live-recap-none">
          {recap.words}
        </p>
      )}
    </Panel>
  );
}

/**
 * What the "Before your next fight" panel is counted from: the character it
 * is about and the newest synced match with its status. When it changes, the
 * panel (rendered by the server) is read again.
 */
export function prepKey(feed: LiveFeed): string {
  const logged = feed.recap.kind === "ok" ? (feed.recap.match?.startedAt ?? "") : "";
  return [feed.recapCharacter ?? feed.matchCharacter ?? "", feed.match?.id ?? "", feed.match?.status ?? "", logged].join("|");
}

export function LivePanel({ initial }: { initial: LiveFeed }) {
  const [feed, state] = usePoll(initial);
  const router = useRouter();
  const key = prepKey(feed);
  const shown = useRef(key);
  useEffect(() => {
    if (shown.current === key) return;
    shown.current = key;
    router.refresh();
  }, [key, router]);
  return (
    <div data-testid="live-page">
      <p className="muted small" role="status" data-testid="live-state" data-state={state}>
        {STATE_TEXT[state]}
      </p>
      <SyncedMatch match={feed.match} character={feed.matchCharacter ?? null} />
      <Recap recap={feed.recap} character={feed.recapCharacter ?? null} />
    </div>
  );
}

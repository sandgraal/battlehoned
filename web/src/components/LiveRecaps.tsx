"use client";

import Link from "next/link";
import { useEffect, useReducer, useState } from "react";

import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { SetupNote } from "@/components/ui/SetupNote";
import { StatusBadge } from "@/components/StatusBadge";
import { classColor, formatDate, formatDuration, formatLevels, formatNumber, plural } from "@/lib/format";
import {
  pollRecent,
  readRecent,
  reconcileRows,
  type LiveRecap,
  type LiveSetup,
  type LiveState,
} from "@/lib/live";
import { visible } from "@/lib/safetext";

const OFF_TEXT = {
  demo: "Live updates are off in demo mode: this page makes no connection. A signed-in player sees each new recap here as soon as it syncs.",
  "signed-out":
    "Live updates are off until you sign in. Signed in, each new recap appears here as soon as it syncs.",
} as const;

const STATE_TEXT: Record<LiveState, string> = {
  connecting: "Checking for new recaps…",
  live: "Live: while this page is open, a new recap appears here within half a minute of syncing.",
  reconnecting: "Reconnecting…",
  "signed-out": "You are signed out. Reload this page, and sign in again if it asks.",
};

interface ListState {
  recaps: LiveRecap[];
  /** Whether a poll has changed what counts since the page was rendered. */
  changed: boolean;
}

/** What the win rates and records count by. */
const counted = (recaps: LiveRecap[]): string => recaps.map((r) => `${r.match_id} ${r.status} ${r.result}`).join();

function reducer(state: ListState, rows: unknown[]): ListState {
  const recaps = reconcileRows(state.recaps, rows);
  if (JSON.stringify(recaps) === JSON.stringify(state.recaps)) return state;
  return { recaps, changed: state.changed || counted(recaps) !== counted(state.recaps) };
}

/** Polls while mounted and switched on. */
function useLive(setup: LiveSetup, onRows: (rows: unknown[]) => void, setState: (s: LiveState) => void): void {
  const on = setup.kind === "on";
  useEffect(() => {
    if (!on) return undefined;
    return pollRecent(() => readRecent(), { onRows, onState: setState }, document);
  }, [on, onRows, setState]);
}

function MatchRow({ r }: { r: LiveRecap }) {
  return (
    <li data-testid="recent-recap" data-match={r.match_id} data-status={r.status}>
      <Link href={`/r/${encodeURIComponent(r.id)}`} className="match-link with-scene">
        <MatchScene map={r.map} result={r.result} small />
        <span className="match-text">
          <span className="match-main">
            <ResultTag result={r.result} />
            <span>{visible(r.map)}</span>
            <StatusBadge status={r.status} />
          </span>
          <span className="match-meta muted">
            {r.player !== null ? (
              <>
                <span className={r.player.class ? classColor(r.player.class) : undefined}>{visible(r.player.name)}</span> ·{" "}
              </>
            ) : null}
            {r.bracket ? `${formatLevels(visible(r.bracket))} · ` : ""}
            {formatDuration(r.duration_s)} · {formatNumber(r.stats.damage)} dmg ·{" "}
            {plural(r.stats.killing_blows, "killing blow")} · {plural(r.stats.deaths, "death")} · {formatDate(r.started_at)}
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * Recent matches on `/me`, kept current by polling (M26-08, M27-30). The list
 * starts from the server-rendered recaps, so a final that arrives live
 * replaces its provisional row in place rather than adding a second one.
 * Off (demo mode, or nobody signed in) it says so and asks nothing.
 * The tiles and win rates above are the server's; they count a final on the
 * next reload, and the panel says so once a poll has changed the list.
 */
export function LiveMatches({ setup, initial }: { setup: LiveSetup; initial: LiveRecap[] }) {
  const [list, dispatch] = useReducer(reducer, { recaps: initial, changed: false });
  const [state, setState] = useState<LiveState>("connecting");
  useLive(setup, dispatch, setState);

  return (
    <section aria-labelledby="recent" className="panel live" data-testid="live">
      <h2 id="recent">Recent matches</h2>
      {setup.kind === "off" ? (
        <p className="muted small" data-testid="live-off" data-reason={setup.reason}>
          {OFF_TEXT[setup.reason]}
        </p>
      ) : (
        <p
          className={`muted small${state === "reconnecting" ? " live-reconnecting" : ""}`}
          role="status"
          data-testid="live-state"
          data-state={state}
        >
          {STATE_TEXT[state]}
        </p>
      )}
      {list.recaps.length === 0 ? (
        <>
          <p className="muted">No matches yet.</p>
          <SetupNote adds="Matches appear here once the companion on your computer has read your combat log. Setting it up also installs the lab-addon." />
        </>
      ) : (
        <ul className="match-list" data-testid="match-list">
          {list.recaps.map((r) => (
            <MatchRow key={r.match_id} r={r} />
          ))}
        </ul>
      )}
      <p className="muted small">
        A match still being saved is listed, and counted once it is finished.
      </p>
      {list.changed ? (
        <p className="muted small" data-testid="live-reload-note">
          New results here count toward your win rates and records when you reload the page.
        </p>
      ) : null}
    </section>
  );
}

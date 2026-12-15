"use client";

import { createClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useReducer, useState } from "react";

import { ResultTag } from "@/components/ResultTag";
import { StatusBadge } from "@/components/StatusBadge";
import { classColor, formatDate, formatDuration, formatNumber } from "@/lib/format";
import {
  applyMatchChange,
  recentRowsFetcher,
  subscribeToMatches,
  type LiveRecap,
  type LiveSetup,
  type LiveState,
  type MatchChange,
} from "@/lib/live";
import { visible } from "@/lib/safetext";

const OFF_TEXT = {
  demo: "Live updates are off in demo mode: this page makes no connection. A signed-in player sees each new recap here as soon as it syncs.",
  "signed-out":
    "Live updates are off until you sign in. Signed in, each new recap appears here as soon as it syncs.",
} as const;

const STATE_TEXT: Record<LiveState, string> = {
  connecting: "Connecting for live updates…",
  live: "Live: a new recap appears here as soon as it syncs.",
  reconnecting: "Reconnecting…",
};

interface ListState {
  recaps: LiveRecap[];
  /** Whether a live event has changed the list since the page was rendered. */
  changed: boolean;
}

function reducer(state: ListState, change: MatchChange): ListState {
  const recaps = applyMatchChange(state.recaps, change);
  return { recaps, changed: state.changed || recaps !== state.recaps };
}

/** Subscribes while mounted; renders nothing itself. */
function useLive(
  setup: LiveSetup,
  dispatch: (c: MatchChange) => void,
  setState: (s: LiveState) => void,
): void {
  const on = setup.kind === "on" ? setup : null;
  const url = on?.url;
  const key = on?.publishableKey;
  const playerId = on?.playerId;
  const token = on?.accessToken;
  useEffect(() => {
    if (url === undefined || key === undefined || playerId === undefined || token === undefined) {
      return undefined;
    }
    // The player's own session through RLS: the publishable key and the
    // player's access token. Never the service key.
    const client = createClient(url, key, {
      accessToken: () => Promise.resolve(token),
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    // On every SUBSCRIBED the player's newest rows are read again (through
    // RLS, the allowlisted columns only) and merged, so nothing synced before
    // the subscription or while it was down is missed.
    return subscribeToMatches(
      client,
      playerId,
      { onChange: dispatch, onState: setState },
      recentRowsFetcher(client, playerId),
    );
  }, [url, key, playerId, token, dispatch, setState]);
}

function MatchRow({ r }: { r: LiveRecap }) {
  return (
    <li data-testid="recent-recap" data-match={r.match_id} data-status={r.status}>
      <Link href={`/r/${encodeURIComponent(r.id)}`} className="match-link">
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
          {r.bracket !== null ? `${visible(r.bracket)} · ` : ""}
          {formatDuration(r.duration_s)} · {formatNumber(r.stats.damage)} dmg ·{" "}
          {r.stats.killing_blows} KB · {r.stats.deaths} deaths · {formatDate(r.started_at)}
        </span>
      </Link>
    </li>
  );
}

/**
 * Recent matches on `/me`, kept current by the live push (M26-08). The list
 * starts from the server-rendered recaps, so a final that arrives live
 * replaces its provisional row in place rather than adding a second one.
 * Off (demo mode, or nobody signed in) it says so and makes no connection.
 * The tiles and win rates above are the server's; they count a final on the
 * next reload, and the panel says so once a live event has changed the list.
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
        <p className="muted">No matches yet.</p>
      ) : (
        <ul className="match-list" data-testid="match-list">
          {list.recaps.map((r) => (
            <MatchRow key={r.match_id} r={r} />
          ))}
        </ul>
      )}
      <p className="muted small">
        Provisional matches are listed but not counted until their final recap arrives.
      </p>
      {list.changed ? (
        <p className="muted small" data-testid="live-reload-note">
          New results here count toward your win rates and records when you reload the page.
        </p>
      ) : null}
    </section>
  );
}

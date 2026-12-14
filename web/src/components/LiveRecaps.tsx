"use client";

import { createClient } from "@supabase/supabase-js";
import Link from "next/link";
import { useEffect, useReducer, useState } from "react";

import { ResultTag } from "@/components/ResultTag";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDuration, formatNumber } from "@/lib/format";
import {
  applyMatchChange,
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

function reducer(list: LiveRecap[], change: MatchChange): LiveRecap[] {
  return applyMatchChange(list, change);
}

function LiveSubscription({ setup }: { setup: Extract<LiveSetup, { kind: "on" }> }) {
  const [recaps, dispatch] = useReducer(reducer, []);
  const [state, setState] = useState<LiveState>("connecting");

  useEffect(() => {
    // The player's own session through RLS: the publishable key and the
    // player's access token. Never the service key.
    const token = setup.accessToken;
    const client = createClient(setup.url, setup.publishableKey, {
      accessToken: () => Promise.resolve(token),
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return subscribeToMatches(client, setup.playerId, { onChange: dispatch, onState: setState });
  }, [setup.url, setup.publishableKey, setup.playerId, setup.accessToken]);

  return (
    <>
      <p
        className={`muted small${state === "reconnecting" ? " live-reconnecting" : ""}`}
        role="status"
        data-testid="live-state"
        data-state={state}
      >
        {STATE_TEXT[state]}
      </p>
      {recaps.length > 0 ? (
        <ul className="match-list" data-testid="live-list">
          {recaps.map((r) => (
            <li key={r.match_id} data-testid="live-recap" data-status={r.status}>
              <Link href={`/r/${r.id}`} className="match-link">
                <span className="match-main">
                  <ResultTag result={r.result} />
                  <span>{visible(r.map)}</span>
                  <StatusBadge status={r.status} />
                </span>
                <span className="match-meta muted">
                  {r.bracket !== null ? `${visible(r.bracket)} · ` : ""}
                  {formatDuration(r.duration_s)} · {formatNumber(r.stats.damage)} dmg ·{" "}
                  {formatNumber(r.stats.healing)} heal · {r.stats.killing_blows} KB ·{" "}
                  {r.stats.deaths} deaths
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

/**
 * The live panel on `/me`. Off (demo mode, or nobody signed in) it says so and
 * makes no connection; on, it subscribes to the player's own matches.
 */
export function LiveRecaps({ setup }: { setup: LiveSetup }) {
  return (
    <section className="panel live" aria-labelledby="live" data-testid="live">
      <h2 id="live">Live</h2>
      {setup.kind === "off" ? (
        <p className="muted small" data-testid="live-off" data-reason={setup.reason}>
          {OFF_TEXT[setup.reason]}
        </p>
      ) : (
        <LiveSubscription setup={setup} />
      )}
    </section>
  );
}

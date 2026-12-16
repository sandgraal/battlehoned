import Link from "next/link";

import { SignInButton } from "@/components/account/SignIn";
import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDate, formatDuration, formatNumber } from "@/lib/format";
import { visible } from "@/lib/safetext";
import type { MatchSummary } from "@/lib/types";

import styles from "./matches.module.css";

/** `Name-Realm`, as the crew book keys a player. */
export function rivalKey(r: { name: string; realm: string }): string {
  return r.realm ? `${r.name}-${r.realm.replace(/\s+/g, "")}` : r.name;
}

export function matchHref(characterId: string, matchId: string): string {
  return `/c/${encodeURIComponent(characterId)}/matches/${encodeURIComponent(matchId)}`;
}

export function MatchCard({ characterId, match, big = false }: { characterId: string; match: MatchSummary; big?: boolean }) {
  return (
    <Link
      href={matchHref(characterId, match.match_id)}
      className={`match-link with-scene${big ? ` ${styles.big}` : ""}`}
      data-testid="match-card"
      data-match={match.match_id}
    >
      <MatchScene map={match.map} result={match.result} small />
      <span className="match-text">
        <span className="match-main">
          <ResultTag result={match.result} />
          <span>{visible(match.map)}</span>
          <StatusBadge status={match.status} />
        </span>
        <span className="match-meta muted">
          {visible(match.bracket)} · {formatDuration(match.duration_s)} · {formatNumber(match.stats.damage)} dmg ·{" "}
          {match.stats.killing_blows} KB · {match.stats.deaths} deaths · {formatDate(match.started_at)}
        </span>
      </span>
    </Link>
  );
}

export function MatchesSignedOut({ title }: { title: string }) {
  return (
    <div className="page-head" data-testid="signed-out">
      <h1>{title}</h1>
      <p>Your matches are private to you. Sign in to see them.</p>
      <SignInButton />
    </div>
  );
}

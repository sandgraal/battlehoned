import Link from "next/link";

import { SignInButton } from "@/components/account/SignIn";
import { ResultTag } from "@/components/ResultTag";
import { MatchScene } from "@/components/Scenery";
import { matchHref, rivalKey } from "@/lib/anchors";
import { formatDuration, formatFigure, formatLevels, plural } from "@/lib/format";
import { visible } from "@/lib/safetext";
import type { MatchSummary, RecapStatus } from "@/lib/types";

import { LocalTime } from "@/components/ui/LocalTime";

export { matchHref, rivalKey };

/** What a match that is not finished means, in the player's words. */
export const STILL_SAVING = "The game has not finished saving this match, so these figures may still change.";

/** Said only of a match still being saved: a finished one needs no badge. */
export function MatchStatus({ status }: { status: RecapStatus }) {
  if (status !== "provisional") return null;
  return (
    <span className="badge badge-provisional" data-testid="status-badge" data-status={status} title={STILL_SAVING}>
      Still being saved
    </span>
  );
}

export function MatchCard({ characterId, match }: { characterId: string; match: MatchSummary }) {
  return (
    <Link
      href={matchHref(characterId, match.match_id)}
      className="match-link with-scene"
      data-testid="match-card"
      data-match={match.match_id}
    >
      <MatchScene map={match.map} result={match.result} small />
      <span className="match-text">
        <span className="match-main">
          <ResultTag result={match.result} />
          <span>{visible(match.map)}</span>
          <MatchStatus status={match.status} />
        </span>
        <span className="match-meta muted">
          {match.bracket ? `${formatLevels(visible(match.bracket))} · ` : null}{formatDuration(match.duration_s)} long ·{" "}
          {formatFigure("damage", match.stats.damage)} damage · {plural(match.stats.killing_blows, "killing blow")} ·{" "}
          {plural(match.stats.deaths, "death")} · <LocalTime iso={match.started_at} />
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

import { followWords } from "@/lib/plans";
import type { Follow } from "@/lib/planfollow";

/** What became of the plan just queued, in words, and a way to look again. */
export function FollowSaid({ follow, again, lists }: { follow: Follow; again?: () => void; lists?: boolean }) {
  return (
    <span data-testid="plan-follow" data-phase={follow.phase}>
      {followWords(follow, lists)}
      {follow.phase === "gave-up" && again ? (
        <>
          {" "}
          <button type="button" className="button button-ghost" data-testid="plan-look-again" onClick={again}>
            Check again
          </button>
        </>
      ) : null}
    </span>
  );
}

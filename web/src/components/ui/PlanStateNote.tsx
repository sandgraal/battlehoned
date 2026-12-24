"use client";

import { usePlanFollow } from "@/components/plans/usePlanFollow";
import { LocalTime } from "@/components/ui/LocalTime";
import type { Follow } from "@/lib/planfollow";
import { followWords } from "@/lib/plans";
import { planState, type PlanRecord, type PlanState } from "@/lib/planstate";

function Note({ state, words, at, more }: { state: PlanState["state"]; words: string; at: string; more?: React.ReactNode }) {
  return (
    <span className={`plan-state plan-state-${state}`} data-testid="plan-state" data-state={state}>
      {words} · <LocalTime iso={at} />
      {more}
    </span>
  );
}

/** A waiting plan, followed until it ends (M30-29), so the note never sits there stale. */
function Following({ id, plan }: { id: string; plan: PlanRecord }) {
  const { follow, claimed, again } = usePlanFollow(id);
  // Claimed and handed back is pending again: the last answer counts, not the page's first.
  const applying = claimed ?? plan.status === "claimed";
  const now = followed(follow, plan, applying);
  return (
    <Note
      {...now}
      more={
        follow?.phase === "gave-up" ? (
          <>
            {". This page stopped checking. "}
            <button type="button" className="button button-ghost" data-testid="plan-look-again" onClick={again}>
              Check again
            </button>
          </>
        ) : follow?.phase === "signed-out" ? (
          `. ${followWords(follow)}`
        ) : now.state === "waiting" && !applying ? (
          ". Start the app on your computer if it is not running."
        ) : null
      }
    />
  );
}

export function followed(follow: Follow | null, plan: PlanRecord, applying: boolean): PlanState {
  if (follow?.phase === "applied") return { state: "applied", words: "Applied", at: follow.at };
  if (follow?.phase === "not-applied") return { state: "not-applied", words: "Not applied", at: follow.at };
  if (follow?.phase === "expired") return { state: "expired", words: "Expired before your computer took it", at: follow.at };
  return planState({ ...plan, status: applying ? "claimed" : "pending" });
}

/** The newest plan about one thing, in words; nothing when there is none. */
export function PlanStateNote({ plan }: { plan: PlanRecord | undefined }) {
  if (!plan) return null;
  const s = planState(plan);
  if (s.state === "waiting" && plan.id) return <Following key={plan.id} id={plan.id} plan={plan} />;
  return <Note {...s} />;
}

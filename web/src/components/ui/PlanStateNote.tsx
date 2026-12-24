"use client";

import { usePlanFollow } from "@/components/plans/usePlanFollow";
import { formatDate } from "@/lib/format";
import type { Follow } from "@/lib/planfollow";
import { planState, type PlanRecord, type PlanState } from "@/lib/planstate";

function Note({ state, words, at, more }: { state: PlanState["state"]; words: string; at: string; more?: React.ReactNode }) {
  return (
    <span className={`plan-state plan-state-${state}`} data-testid="plan-state" data-state={state} suppressHydrationWarning>
      {words} · {formatDate(at)}
      {more}
    </span>
  );
}

/** A waiting plan, followed until it ends (M30-29), so the note never sits there stale. */
function Following({ id, plan, first }: { id: string; plan: PlanRecord; first: PlanState }) {
  const { follow, again } = usePlanFollow(id);
  const now = followed(follow, plan, first);
  return (
    <Note
      {...now}
      more={
        follow.phase === "gave-up" ? (
          <>
            {". This page stopped checking. "}
            <button type="button" className="button button-ghost" data-testid="plan-look-again" onClick={again}>
              Check again
            </button>
          </>
        ) : follow.phase === "waiting" ? (
          ". Start the app on your computer if it is not running."
        ) : follow.phase === "signed-out" ? (
          ". Reload this page and sign in to see what became of it."
        ) : null
      }
    />
  );
}

function followed(follow: Follow, plan: PlanRecord, first: PlanState): PlanState {
  if (follow.phase === "waiting") {
    return follow.claimed ? planState({ ...plan, status: "claimed" }) : first;
  }
  if (follow.phase === "applied") return { state: "applied", words: "Applied", at: follow.at };
  if (follow.phase === "not-applied") return { state: "not-applied", words: "Not applied", at: follow.at };
  if (follow.phase === "expired") return { state: "expired", words: "Expired before your computer took it", at: follow.at };
  return first;
}

/** The newest plan about one thing, in words; nothing when there is none. */
export function PlanStateNote({ plan }: { plan: PlanRecord | undefined }) {
  if (!plan) return null;
  const s = planState(plan);
  if (s.state === "waiting" && plan.id) return <Following key={plan.id} id={plan.id} plan={plan} first={s} />;
  return <Note {...s} />;
}

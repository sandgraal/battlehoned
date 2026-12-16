import { formatDate } from "@/lib/format";
import { planState, type PlanRecord } from "@/lib/planstate";

/** The newest plan about one thing, in words; nothing when there is none. */
export function PlanStateNote({ plan }: { plan: PlanRecord | undefined }) {
  if (!plan) return null;
  const s = planState(plan);
  return (
    <span className={`plan-state plan-state-${s.state}`} data-testid="plan-state" data-state={s.state} suppressHydrationWarning>
      {s.words} · {formatDate(s.at)}
    </span>
  );
}

"use client";

import { useState } from "react";

import { usePlanSetup } from "@/components/PlanSetup";
import { postPlan, queueWords, type Plan, type PlanSetup, type QueueResult } from "@/lib/plans";

/**
 * **Apply on my PC** (M26-16): queues the plan in the signed-in player's own
 * account, through `/api/plans`. Shown only to a signed-in player; the copied
 * command stays beside it. The press is the player's yes: the companion applies the plan
 * as soon as the game is closed, through battlehoned's write gate, with a snapshot first (ADR-0054).
 */
export function ApplyOnMyPc({
  setup,
  plan,
  label = "Apply on my PC",
  testId = "apply-on-pc",
}: {
  /** The page's setup; by default the nearest `PlanSetupProvider`'s. */
  setup?: PlanSetup;
  plan: Plan | null;
  label?: string;
  testId?: string;
}) {
  const fromPage = usePlanSetup();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<QueueResult | null>(null);
  const chosen = setup ?? fromPage;
  if (chosen.kind !== "on" || plan === null) return null;

  async function press(p: Plan) {
    setBusy(true);
    try {
      setResult(await postPlan(p));
    } catch {
      setResult({ kind: "failed" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="apply-on-pc" data-testid={`${testId}-box`}>
      <button
        type="button"
        className="button button-ghost"
        data-testid={testId}
        disabled={busy || result?.kind === "queued"}
        onClick={() => void press(plan)}
      >
        {result?.kind === "queued" ? "Queued" : label}
      </button>
      <span className="small muted" role="status" aria-live="polite" data-testid={`${testId}-said`}>
        {result ? queueWords(result) : ""}
      </span>
    </span>
  );
}

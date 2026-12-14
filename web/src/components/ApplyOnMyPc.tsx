"use client";

import { createClient } from "@supabase/supabase-js";
import { useState } from "react";

import { usePlanSetup } from "@/components/PlanSetup";
import { queuePlan, queueWords, type Plan, type PlansClient, type PlanSetup, type QueueResult } from "@/lib/plans";

/**
 * **Apply on my PC** (M26-16): queues the plan in the signed-in player's own
 * account. Shown only with the player's session; the copied command stays
 * beside it. Nothing is changed until the player says yes on their computer.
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
  const on = chosen;

  async function press(p: Plan) {
    setBusy(true);
    try {
      // The player's own session through RLS: the publishable key and the
      // player's access token. Never the service key.
      const client = createClient(on.url, on.publishableKey, {
        accessToken: () => Promise.resolve(on.accessToken),
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      }) as unknown as PlansClient;
      setResult(await queuePlan(client, p));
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

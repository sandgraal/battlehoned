/**
 * Following one queued plan until it ends (M30-29): the page asks
 * `/api/plans?id=` again and again, slower each time, not while the tab is
 * hidden, and not for longer than `FOLLOW_LIMIT_MS`. The answer is the plan's
 * status and times only. No React here, so the unit tests drive it with a
 * stand-in clock and `fetch`.
 */

import { planState, type PlanTimes } from "./planstate";

/** What `GET /api/plans?id=` answers: the signed-in player's own plan, or missing. */
export type PlanView = PlanTimes | { status: "missing" };

export const FIRST_MS = 3000;
export const SLOWEST_MS = 30_000;
export const FOLLOW_LIMIT_MS = 15 * 60 * 1000;
/** Looks that failed in a row before the page says it cannot reach the site. */
export const UNREACHABLE_AFTER = 2;

export type Follow =
  | { phase: "waiting"; claimed: boolean; unreachable: boolean }
  | { phase: "applied" | "not-applied" | "expired"; at: string }
  | { phase: "missing" }
  | { phase: "gave-up" }
  | { phase: "signed-out" };

export const STARTED: Follow = { phase: "waiting", claimed: false, unreachable: false };

/** The plan will not change any more. */
export function planEnded(follow: Follow): boolean {
  return follow.phase === "applied" || follow.phase === "not-applied" || follow.phase === "expired" || follow.phase === "missing";
}

const isText = (v: unknown): v is string => typeof v === "string";

/** The answer's plan, or null when it is not one. */
export function readPlanView(v: unknown): PlanView | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.status === "missing") return { status: "missing" };
  if (!isText(o.status) || !isText(o.createdAt)) return null;
  return {
    status: o.status,
    createdAt: o.createdAt,
    decidedAt: isText(o.decidedAt) ? o.decidedAt : null,
    expiresAt: isText(o.expiresAt) ? o.expiresAt : null,
  };
}

function followOf(view: PlanView, now: number): Follow {
  if ("createdAt" in view) {
    const s = planState(view, now);
    return s.state === "waiting"
      ? { phase: "waiting", claimed: view.status === "claimed", unreachable: false }
      : { phase: s.state, at: s.at };
  }
  return { phase: "missing" };
}

export interface FollowDeps {
  send: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  /** Resolves at once while the tab is shown, else when it is shown again. */
  visible: () => Promise<void>;
  now: () => number;
  alive: () => boolean;
  limitMs?: number;
}

/** Ask until the plan ends, the sign-in does, or the limit passes; `say` gets each thing to show. */
export async function followPlan(id: string, deps: FollowDeps, say: (follow: Follow) => void): Promise<void> {
  const started = deps.now();
  let wait = FIRST_MS;
  let failed = 0;
  let last: Follow = STARTED;
  for (;;) {
    await deps.sleep(wait);
    await deps.visible();
    if (!deps.alive()) return;
    wait = Math.min(Math.round(wait * 1.5), SLOWEST_MS);
    let next: Follow | null = null;
    try {
      const reply = await deps.send(`/api/plans?id=${encodeURIComponent(id)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (reply.status === 401) next = { phase: "signed-out" };
      else if (reply.ok) {
        const view = readPlanView(await reply.json());
        if (view) next = followOf(view, deps.now());
      }
    } catch {
      // counted below, and tried again
    }
    if (!deps.alive()) return;
    if (next === null) {
      failed += 1;
      if (failed >= UNREACHABLE_AFTER && last.phase === "waiting") say({ ...last, unreachable: true });
    } else {
      failed = 0;
      last = next;
      say(next);
      if (next.phase !== "waiting") return;
    }
    if (deps.now() - started >= (deps.limitMs ?? FOLLOW_LIMIT_MS)) {
      say({ phase: "gave-up" });
      return;
    }
  }
}

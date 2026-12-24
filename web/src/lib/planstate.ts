/**
 * What became of the plans the player queued (M28-08), read from their own
 * `plans` rows: waiting for the computer (or being applied there), applied, not
 * applied, or expired.
 * Nothing here queues or changes a plan.
 */

/** A plan's status and times: all that following one needs. */
export interface PlanTimes {
  status: string;
  createdAt: string;
  decidedAt: string | null;
  expiresAt: string | null;
}

export interface PlanRecord extends PlanTimes {
  /** Present on rows read from the site, so a waiting one can be followed. */
  id?: string;
  kind: string;
  body: Record<string, unknown>;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isoOrNull = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** The rows, newest first; a row without a kind, a body, a status and a time is left out. */
export function readPlanRows(rows: unknown[]): PlanRecord[] {
  return rows
    .flatMap((r) => {
      if (!isObj(r) || typeof r.kind !== "string" || typeof r.status !== "string" || !isObj(r.body)) return [];
      const createdAt = isoOrNull(r.created_at);
      return createdAt === null
        ? []
        : [{ ...(typeof r.id === "string" ? { id: r.id } : {}), kind: r.kind, body: r.body, status: r.status, createdAt, decidedAt: isoOrNull(r.decided_at), expiresAt: isoOrNull(r.expires_at) }];
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export interface PlanState {
  state: "waiting" | "applied" | "not-applied" | "expired";
  words: string;
  at: string;
}

export function planState(plan: PlanTimes, now: number = Date.now()): PlanState {
  if (plan.status === "pending" || plan.status === "claimed") {
    // `claimed` (M28-04): one of the player's computers took it and is
    // applying it now, or gave it back to wait for the game to close.
    return plan.expiresAt !== null && Date.parse(plan.expiresAt) <= now
      ? { state: "expired", words: "Expired before your computer took it", at: plan.expiresAt }
      : plan.status === "claimed"
        ? { state: "waiting", words: "Being applied on your computer", at: plan.createdAt }
        : { state: "waiting", words: "Waiting for your computer", at: plan.createdAt };
  }
  const at = plan.decidedAt ?? plan.createdAt;
  if (plan.status === "applied") return { state: "applied", words: "Applied", at };
  if (plan.status === "expired") return { state: "expired", words: "Expired before your computer took it", at };
  return { state: "not-applied", words: "Not applied", at };
}

/** Whether an update plan covers one of these folders. */
export function updatesFolder(plan: PlanRecord, folders: readonly string[]): boolean {
  if (plan.kind !== "addons_update") return false;
  const named = Array.isArray(plan.body.addons) ? plan.body.addons : [];
  return plan.body.all === true || folders.some((f) => named.includes(f));
}

export function restoresSnapshot(plan: PlanRecord, id: string): boolean {
  return plan.kind === "snap_restore" && plan.body.snapshot === id;
}

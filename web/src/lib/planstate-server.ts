import "server-only";

import { supabaseConfig } from "./data";
import { readPlanRows, type PlanRecord } from "./planstate";
import { playerSession, type AuthClient } from "./player";

interface PlansReader extends AuthClient {
  from(table: "plans"): { select(columns: string): PromiseLike<{ data: unknown[] | null; error: unknown }> };
}

/** The signed-in player's plans under row-level security; none when signed out or unreadable. */
export async function recentPlans(): Promise<PlanRecord[]> {
  const config = supabaseConfig(process.env);
  if (!config) return [];
  try {
    const session = await playerSession<PlansReader>(config);
    if (!session) return [];
    const got = await session.db.from("plans").select("id, kind, body, status, created_at, decided_at, expires_at, snapshot_id");
    return got.error ? [] : readPlanRows(got.data ?? []);
  } catch {
    // The page still works without the history of its buttons.
    return [];
  }
}

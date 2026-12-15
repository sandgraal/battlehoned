/**
 * The player's computers and what they sent (M27-15). Server-only.
 *
 * Read under the player's own session (publishable key and their access
 * token), so row-level security returns only their rows; the service key is
 * never used. Each list is null when it could not be read.
 */

import "server-only";

import { cookies } from "next/headers";

import { playerClient } from "@/lib/account";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { supabaseConfig, type SupabaseConfig } from "@/lib/data";

import { DEMO_DEVICES, DEMO_LOG } from "./demo";
import { DEVICE_COLUMNS, LOG_COLUMNS, deviceRows, syncRows, type Device, type SyncEntry } from "./rows";

export const LOG_LIMIT = 50;
const DEVICE_LIMIT = 100;
const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

interface Answer {
  data: unknown[] | null;
  error: unknown;
}

/** The part of the database client this page calls, so a test can stand in. */
export interface SyncClient {
  auth: { getUser(token: string): PromiseLike<{ error: unknown }> };
  from(table: "devices" | "sync_log"): {
    select(columns: string): {
      order(column: string, options: { ascending: boolean }): { limit(n: number): PromiseLike<Answer> };
    };
  };
}

export interface SyncDeps {
  env?: Record<string, string | undefined>;
  accessToken?: () => Promise<string | undefined>;
  client?: (config: SupabaseConfig, token: string) => SyncClient;
}

export type SyncData =
  | { kind: "ok"; demo: boolean; devices: Device[] | null; log: SyncEntry[] | null }
  | { kind: "signed-out" };

async function read(query: () => PromiseLike<Answer>): Promise<unknown[] | null> {
  try {
    const answer = await query();
    return answer.error ? null : (answer.data ?? []);
  } catch {
    return null;
  }
}

export async function loadSyncData(deps: SyncDeps = {}): Promise<SyncData> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) return { kind: "ok", demo: true, devices: deviceRows(DEMO_DEVICES), log: syncRows(DEMO_LOG) };
  const token = deps.accessToken ? await deps.accessToken() : (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token || !TOKEN.test(token)) return { kind: "signed-out" };
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as SyncClient;
    });
  const db = make(config, token);
  if ((await db.auth.getUser(token)).error) return { kind: "signed-out" };
  const [devices, log] = await Promise.all([
    read(() => db.from("devices").select(DEVICE_COLUMNS).order("created_at", { ascending: false }).limit(DEVICE_LIMIT)),
    read(() => db.from("sync_log").select(LOG_COLUMNS).order("received_at", { ascending: false }).limit(LOG_LIMIT)),
  ]);
  return { kind: "ok", demo: false, devices: devices && deviceRows(devices), log: log && syncRows(log) };
}

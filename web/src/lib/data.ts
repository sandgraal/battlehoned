import { createClient } from "@supabase/supabase-js";

import demoMatches from "../../fixtures/matches.json";
import { buildHistory, type History } from "./history";
import { toPublicRecap } from "./privacy";
import type { MatchSummary, PublicRecap } from "./types";
import { parseMatchSummary, parsePublicRecap } from "./validate";

/**
 * Where the site reads its data from.
 *
 * - `supabase`: both `NEXT_PUBLIC_SUPABASE_URL` and
 *   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are set. Reads go through
 *   `@supabase/supabase-js` with the publishable key only, so row-level
 *   security decides what each read returns; the service key is never used.
 * - `demo`: either is unset. Pages render from the constructed fixtures in
 *   `web/fixtures/` and say so.
 *
 * The table and view names (`public_recaps`) are this ticket's assumption;
 * M26-05 owns the schema and the swap is local to this file.
 */

export type DataMode = "demo" | "supabase";

export type HistoryResult =
  | { kind: "ok"; history: History }
  /** Supabase is configured but nobody is signed in (sign-in is M26-09). */
  | { kind: "signed-out" };

export interface DataSource {
  readonly mode: DataMode;
  /** The public view of one recap, or null when there is none. */
  getPublicRecap(id: string): Promise<PublicRecap | null>;
  /** The signed-in player's own history. Private: it holds opponent names. */
  getHistory(): Promise<HistoryResult>;
}

export interface SupabaseConfig {
  url: string;
  publishableKey: string;
}

type Env = Record<string, string | undefined>;

/** Both values, trimmed and non-empty, or null. */
export function supabaseConfig(env: Env): SupabaseConfig | null {
  const url = env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";
  if (!url || !publishableKey) return null;
  if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url)) {
    return null;
  }
  return { url, publishableKey };
}

/** A recap id is a short slug or a UUID; anything else is never queried. */
export function isRecapId(id: string): boolean {
  return /^[A-Za-z0-9_-]{1,64}$/.test(id);
}

// ─── demo ───────────────────────────────────────────────────────────────────

let demoCache: MatchSummary[] | null = null;

/** The constructed fixtures, checked against the summary shape once. */
export function demoSummaries(): MatchSummary[] {
  if (demoCache === null) {
    const raw: unknown = demoMatches;
    if (!Array.isArray(raw)) throw new Error("fixtures/matches.json: expected an array");
    demoCache = raw.map((m, i) => parseMatchSummary(m, `matches[${i}]`));
  }
  return demoCache;
}

export function demoSource(): DataSource {
  return {
    mode: "demo",
    getPublicRecap(id) {
      if (!isRecapId(id)) return Promise.resolve(null);
      const found = demoSummaries().find((m) => m.match_id === id);
      return Promise.resolve(found ? toPublicRecap(found) : null);
    },
    getHistory() {
      return Promise.resolve({ kind: "ok", history: buildHistory(demoSummaries()) });
    },
  };
}

// ─── supabase ───────────────────────────────────────────────────────────────

const PUBLIC_COLUMNS =
  "match_id,status,map,bracket,result,started_at,duration_s,player,stats,killed_by,classes,opponent_count";

export function supabaseSource(
  config: SupabaseConfig,
  client: ReturnType<typeof createClient> = createClient(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
): DataSource {
  return {
    mode: "supabase",
    async getPublicRecap(id) {
      if (!isRecapId(id)) return null;
      const { data, error } = await client
        .from("public_recaps")
        .select(PUBLIC_COLUMNS)
        .eq("match_id", id)
        .maybeSingle();
      if (error) throw new Error(`public_recaps: ${error.message}`);
      // Untyped until M26-05's schema lands, so read as unknown and checked.
      const row: unknown = data;
      if (row === null || row === undefined) return null;
      // Rebuilt from an allowlist: a column the view should not expose is
      // dropped here as well (ADR-0050 decision 7).
      return parsePublicRecap(row);
    },
    getHistory() {
      // No session exists until Battle.net sign-in (M26-09); nothing private
      // is read without one.
      return Promise.resolve({ kind: "signed-out" });
    },
  };
}

/** The source for this process's environment. */
export function dataSource(env: Env = process.env): DataSource {
  const config = supabaseConfig(env);
  return config ? supabaseSource(config) : demoSource();
}

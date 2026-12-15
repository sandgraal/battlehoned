import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import demoMatches from "../../fixtures/matches.json";
import { buildHistory, type History } from "./history";
import { readMyHistory, type HistoryClient } from "./myhistory";
import type { PlayerDeps } from "./player";
import { toPublicRecap } from "./privacy";
import type { MatchSummary, PublicRecap } from "./types";
import { parseMatchSummary, publicRecapFromRow } from "./validate";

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
 * The database side is M26-05's: a public recap is read only through the
 * security-definer function `public_recap(recap_id uuid)`; its view is not
 * granted, so nobody can list recaps.
 */

export type DataMode = "demo" | "supabase";

export type HistoryResult =
  | {
      kind: "ok";
      history: History;
      /** Each match's `/r/` id by match id; the demo's recap ids are its match ids. */
      shareIds?: Record<string, string>;
    }
  /** Supabase is configured but nobody is signed in. */
  | { kind: "signed-out" };

export interface DataSource {
  readonly mode: DataMode;
  /** The public view of one recap, or null when there is none. */
  getPublicRecap(id: string): Promise<PublicRecap | null>;
  /**
   * The signed-in player's own history. Private: it holds opponent names.
   * With `characterId`, that character's matches alone (the demo's are one set).
   */
  getHistory(characterId?: string): Promise<HistoryResult>;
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

/**
 * The part of the database the site calls, typed for supabase-js. M26-05's
 * generated database types replace it.
 */
export interface Database {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: {
      public_recap: { Args: { recap_id: string }; Returns: Record<string, unknown>[] };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/** A database recap id: the matches row's random UUID, the share id. */
export function isRecapUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export function supabaseSource(
  config: SupabaseConfig,
  client: SupabaseClient<Database> = createClient<Database>(config.url, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
  player: PlayerDeps<HistoryClient> = {},
): DataSource {
  return {
    mode: "supabase",
    async getPublicRecap(id) {
      // The function takes a uuid; anything else would only be a database
      // error, so it is never sent.
      if (!isRecapUuid(id)) return null;
      // Recaps are not listable: the only public read is this function, one
      // recap by its random id.
      const { data, error } = await client.rpc("public_recap", { recap_id: id });
      if (error) throw new Error(`public_recap: ${error.message}`);
      const rows: unknown = data;
      if (rows === null || rows === undefined) return null;
      const first: unknown = Array.isArray(rows) ? rows[0] : rows;
      if (first === null || first === undefined) return null;
      // Rebuilt from an allowlist: a column the function should not return
      // is dropped here as well (ADR-0050 decision 7).
      return publicRecapFromRow(first);
    },
    getHistory(characterId) {
      // Read under the player's own session, never this source's anonymous
      // client: nothing private is read without one.
      return readMyHistory(config, characterId, player);
    },
  };
}

/** The source for this process's environment. */
export function dataSource(env: Env = process.env): DataSource {
  const config = supabaseConfig(env);
  return config ? supabaseSource(config) : demoSource();
}

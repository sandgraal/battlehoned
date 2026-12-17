/**
 * Reads what `/live` shows (M27-11). Server-only.
 *
 * - Demo mode (no Supabase variables): the constructed matches and the demo
 *   character's report fixtures.
 * - Supabase mode: the `matches` and `reports` tables under the player's own
 *   session, so row-level security returns only their rows. The browser holds
 *   no token: it polls `/live/feed`, which asks here. The private `summary`
 *   column is never read (`LIVE_COLUMNS`), and the service key is never used.
 */

import "server-only";

import { cookies } from "next/headers";

import { isPracticeBody } from "@/lib/practice-segments";
import { isRecapBody, recapView, type LiveFeed } from "@/components/live/feed";
import { playerClient } from "@/lib/account";
import { DEMO_CHARACTER } from "@/lib/characters";
import { ACCESS_COOKIE } from "@/lib/authRoutes";
import { demoSummaries, supabaseConfig, type SupabaseConfig } from "@/lib/data";
import { LIVE_COLUMNS, liveRecapFromSummary, reconcileRows, type LiveRecap } from "@/lib/live";
import { getPlayerReports, loadRows } from "@/lib/reportstore";

const KINDS = ["live recap", "log practice"] as const;
const CHECKS = { "live recap": isRecapBody, "log practice": isPracticeBody };
/** How many of the newest matches are read, so that one bad row does not hide the rest. */
const MATCHES = 5;
const TOKEN = /^[A-Za-z0-9._-]{8,4096}$/;

export type FeedResult = { kind: "ok"; feed: LiveFeed; demo: boolean } | { kind: "signed-out" };

interface Answer {
  data: unknown[] | null;
  error: { message: string } | null;
}

interface Query extends PromiseLike<Answer> {
  in(column: string, values: readonly string[]): Query;
  order(column: string, options: { ascending: boolean }): Query;
  limit(count: number): Query;
}

/** The part of the database client the page calls, so a test can stand in. */
export interface FeedClient {
  auth: { getUser(token: string): PromiseLike<{ error: unknown }> };
  from(table: "matches" | "reports"): { select(columns: string): Query };
}

export interface FeedDeps {
  env?: Record<string, string | undefined>;
  accessToken?: () => Promise<string | undefined>;
  client?: (config: SupabaseConfig, token: string) => FeedClient;
}

function rowsOf(answer: Answer, table: string): unknown[] {
  if (answer.error) throw new Error(`${table}: ${answer.error.message}`);
  return answer.data ?? [];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function characterOfRow(row: Record<string, unknown> | undefined): string | null {
  return typeof row?.character_id === "string" && row.character_id ? row.character_id : null;
}

/** The newest by when it began, whatever order the rows were merged in. */
function newest(list: LiveRecap[]): LiveRecap | null {
  return [...list].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))[0] ?? null;
}

function matchStart(row: Record<string, unknown>): number {
  const body = isRecord(row.body) ? row.body : {};
  const match = isRecord(body.match) ? body.match : {};
  return typeof match.start === "number" ? match.start : 0;
}

/**
 * The rows of one character: the one whose `live recap` shows the latest
 * match (else the newest synced), so the casts are never another character's.
 */
export function latestCharacterRows(rows: unknown[]): unknown[] {
  const recaps = rows.filter(isRecord).filter((r) => r.kind === "live recap");
  const at = (r: Record<string, unknown>) => Date.parse(String(r.synced_at)) || 0;
  const best = recaps.sort((a, b) => matchStart(b) - matchStart(a) || at(b) - at(a))[0];
  return best ? rows.filter((r) => isRecord(r) && r.character_id === best.character_id) : rows;
}

export async function liveFeed(deps: FeedDeps = {}): Promise<FeedResult> {
  const config = supabaseConfig(deps.env ?? process.env);
  if (!config) {
    const got = await getPlayerReports(KINDS, { env: deps.env ?? process.env, checks: CHECKS });
    if (got.kind !== "ok") return { kind: "signed-out" };
    const match = newest(demoSummaries().map((m) => liveRecapFromSummary(m)));
    return {
      kind: "ok",
      demo: true,
      feed: { match, matchCharacter: DEMO_CHARACTER, recapCharacter: DEMO_CHARACTER, recap: recapView(got.reports["live recap"], got.reports["log practice"]) },
    };
  }
  const token = deps.accessToken ? await deps.accessToken() : (await cookies()).get(ACCESS_COOKIE)?.value;
  if (!token || !TOKEN.test(token)) return { kind: "signed-out" };
  const make =
    deps.client ??
    ((c: SupabaseConfig, t: string) => {
      const made: unknown = playerClient(c, t);
      return made as FeedClient;
    });
  const db = make(config, token);
  if ((await db.auth.getUser(token)).error) return { kind: "signed-out" };
  const matches = rowsOf(
    await db.from("matches").select(`${LIVE_COLUMNS},character_id`).order("started_at", { ascending: false }).limit(MATCHES),
    "matches",
  );
  const rows = rowsOf(
    await db.from("reports").select("character_id, kind, body, synced_at").in("kind", KINDS),
    "reports",
  );
  const own = latestCharacterRows(rows);
  const reports = loadRows(own, KINDS, CHECKS);
  const match = newest(reconcileRows([], matches));
  const matchRow = matches.filter(isRecord).find((r) => r.id === match?.id);
  return {
    kind: "ok",
    demo: false,
    feed: {
      match,
      matchCharacter: characterOfRow(matchRow),
      recapCharacter: characterOfRow(own.filter(isRecord).find((r) => r.kind === "live recap")),
      recap: recapView(reports["live recap"], reports["log practice"]),
    },
  };
}

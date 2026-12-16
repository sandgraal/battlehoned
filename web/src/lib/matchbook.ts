/**
 * One character's synced battlegrounds for the private match pages and the
 * season view (M28-06): the matches, each one's deaths and share id. Private
 * to the uploader (ADR-0050 decision 7), so server-only. In the demo the
 * constructed matches belong to the demo character; the other demo
 * characters have none.
 */

import "server-only";

import { DEMO_CHARACTER, demoRows } from "./characters";
import { demoSummaries, supabaseConfig } from "./data";
import type { Deaths } from "./enemies";
import { buildHistory } from "./history";
import { readMyHistory, type HistoryClient } from "./myhistory";
import { isCharacterUuid, type PlayerDeps } from "./player";
import type { MatchSummary } from "./types";

export type MatchBook =
  | {
      kind: "ok";
      /** Newest first. */
      matches: MatchSummary[];
      deaths: Deaths;
      /** Each match's `/r/` id by match id. */
      shareIds: Record<string, string>;
      demo: boolean;
    }
  | { kind: "signed-out" }
  | { kind: "not-found" };

function demoBook(id: string): MatchBook {
  if (demoRows(id) === null) return { kind: "not-found" };
  const matches = id === DEMO_CHARACTER ? buildHistory(demoSummaries()).matches : [];
  const deaths: Deaths = {};
  for (const m of matches) {
    deaths[m.match_id] = m.killed_by.map((d) => ({ at_s: d.at_s, killer: d.killer_name, class: d.killer_class, spell: d.ability }));
  }
  return { kind: "ok", matches, deaths, shareIds: Object.fromEntries(matches.map((m) => [m.match_id, m.match_id])), demo: true };
}

export async function getMatchBook(
  id: string,
  env: Record<string, string | undefined> = process.env,
  deps: PlayerDeps<HistoryClient> = {},
): Promise<MatchBook> {
  const config = supabaseConfig(env);
  if (!config) return demoBook(id);
  if (!isCharacterUuid(id)) return { kind: "not-found" };
  const got = await readMyHistory(config, id, deps);
  if (got.kind !== "ok") return got;
  if (!got.characterIds.includes(id)) return { kind: "not-found" };
  return { kind: "ok", matches: got.history.matches, deaths: got.deaths, shareIds: got.shareIds, demo: false };
}

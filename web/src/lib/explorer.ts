/**
 * The Explorer's data (M27-24): the newest `filemap gaps` report from the
 * player's own synced reports, and the rows of a `tree` answer. Every string
 * is shown through `visible`; a field that is not the expected type is
 * dropped, never guessed.
 */

import type { GapGroup, GapReport } from "@/generated/reports";

import { isDemo } from "./characters";
import { playerRows } from "./player";
import { visible } from "./safetext";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, max = 300): string | null => (typeof v === "string" ? visible(v.slice(0, max)) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export interface GapsView {
  syncedAt: string | null;
  files: number;
  bytes: number;
  truncated: boolean;
  groups: { name: string; kind: string; note: string | null; places: number; files: number; bytes: number; examples: string[] }[];
}

export type GapsResult = { kind: "ok"; view: GapsView | null } | { kind: "signed-out" } | { kind: "unreadable"; syncedAt: string };

/** A `filemap gaps` body as the page shows it, or null when it lacks what the page reads. */
export function gapsView(body: unknown, syncedAt: string | null): GapsView | null {
  if (!isObj(body) || !Array.isArray(body.groups)) return null;
  const files = num(body.files);
  const bytes = num(body.bytes);
  if (files === null || bytes === null) return null;
  const groups = (body.groups as unknown[]).slice(0, 100).flatMap((g) => {
    if (!isObj(g)) return [];
    const name = str(g.name);
    const places = num(g.places);
    if (name === null || places === null) return [];
    const gaps = Array.isArray(g.gaps) ? (g.gaps as unknown[]) : [];
    const examples = gaps
      .slice(0, 3)
      .map((p) => (isObj(p) ? str(p.path) : null))
      .filter((p): p is string => p !== null);
    return [
      {
        name,
        kind: str(g.kind, 20) ?? "other",
        note: str(g.note),
        places,
        files: num(g.files) ?? 0,
        bytes: num(g.bytes) ?? 0,
        examples,
      },
    ];
  });
  return { syncedAt, files, bytes, truncated: body.truncated === true, groups };
}

export async function getGaps(env: Record<string, string | undefined> = process.env): Promise<GapsResult> {
  if (isDemo(env)) return { kind: "signed-out" };
  const got = await playerRows(["filemap gaps"], { env });
  if (got.kind !== "ok") return { kind: "signed-out" };
  let newest: { at: string; body: unknown } | null = null;
  for (const row of got.rows) {
    if (!isObj(row) || row.kind !== "filemap gaps" || typeof row.synced_at !== "string") continue;
    if (newest === null || Date.parse(row.synced_at) > Date.parse(newest.at)) newest = { at: row.synced_at, body: row.body };
  }
  if (newest === null) return { kind: "ok", view: null };
  const view = gapsView(newest.body, newest.at);
  return view ? { kind: "ok", view } : { kind: "unreadable", syncedAt: newest.at };
}

export type { GapGroup, GapReport };

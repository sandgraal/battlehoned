/**
 * The words `/sync` shows for a sync entry, the synced `doctor` report and the
 * synced `mcp log` (M27-15). Pure. A report's body is the player's data, read
 * field by field and shown through `visible`.
 */

import { formatDate } from "@/lib/format";
import { visible } from "@/lib/safetext";

import type { Device, SyncEntry } from "./rows";

const SCOPE_WORDS: Record<string, string> = {
  matches: "matches",
  gear_talents: "gear and talents",
  binds_macros: "binding and macro counts (their text goes with reports)",
  reports: "reports (with your key bindings and the full text of your macros)",
  crew: "your crew book",
};

const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

export function scopeWords(scopes: readonly string[]): string {
  return scopes.map((s) => (Object.hasOwn(SCOPE_WORDS, s) ? SCOPE_WORDS[s] : visible(s))).join(", ");
}

export function sentWords(entry: SyncEntry): string {
  const parts = [
    entry.matches ? plural(entry.matches, "match", "matches") : "",
    entry.characters ? plural(entry.characters, "character") : "",
    entry.reports ? plural(entry.reports, "report") : "",
    entry.crew ? plural(entry.crew, "crew book item") : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Nothing new";
}

export function sizeWords(bytes: number): string {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KiB`;
}

export const deviceLabel = (device: Device): string => `added ${formatDate(device.created_at)}`;

export function sentBy(entry: SyncEntry, devices: readonly Device[] | null): string {
  if (entry.device_id === null) return "A removed computer";
  const device = devices?.find((d) => d.id === entry.device_id);
  return device ? `Computer ${deviceLabel(device)}` : "A computer";
}

// ─── doctor ─────────────────────────────────────────────────────────────────

const ITEM_WORDS: Record<string, string> = {
  install: "Game install",
  lab_addon: "lab-addon",
  characters: "Characters",
  combat_log: "Combat log",
  backup: "Backup",
};

const STATE_WORDS: Record<string, string> = { ok: "Fine", missing: "Missing", stale: "Out of date", unknown: "Unknown" };

const CLIENT_WORDS: Record<string, string> = {
  running: "The game was running.",
  not_running: "The game was not running.",
  unknown: "battlehoned could not tell whether the game was running.",
  could_not_check: "battlehoned could not check whether the game was running.",
};

export interface DoctorView {
  version: string | null;
  client: string | null;
  snapshots: number | null;
  folders: string[];
  steps: { item: string; state: string; ok: boolean; folder: string; detail: string; fix: string }[];
  problems: string[];
}

const rec = (v: unknown): Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const word = (table: Record<string, string>, v: unknown): string =>
  typeof v === "string" && Object.hasOwn(table, v) ? (table[v] as string) : visible(v);

export function doctorFits(body: Record<string, unknown>): boolean {
  return Array.isArray(body.next_steps) && Array.isArray(body.flavors) && Array.isArray(body.problems);
}

export function doctorView(body: unknown): DoctorView {
  const b = rec(body);
  // `wowlab`: a report from a release before the rename.
  const version = visible(rec(b.battlehoned ?? b.wowlab).version);
  const state = rec(b.client).state;
  const snapshots = rec(b.store).snapshots;
  return {
    version: version || null,
    client: typeof state === "string" && Object.hasOwn(CLIENT_WORDS, state) ? (CLIENT_WORDS[state] as string) : null,
    snapshots: typeof snapshots === "number" ? snapshots : null,
    folders: list(b.flavors).map((f) => {
      const flavor = rec(f);
      return [visible(flavor.folder), visible(flavor.version)].filter(Boolean).join(" ");
    }),
    steps: list(b.next_steps).map((s) => {
      const step = rec(s);
      return {
        item: word(ITEM_WORDS, step.item),
        state: word(STATE_WORDS, step.state),
        ok: step.state === "ok",
        folder: visible(step.flavor_folder),
        detail: visible(step.detail),
        fix: visible(step.fix),
      };
    }),
    problems: list(b.problems).map(visible).filter(Boolean),
  };
}

// ─── mcp log ────────────────────────────────────────────────────────────────

export const CALLS_SHOWN = 50;
const ARGUMENTS_SHOWN = 200;

const OUTCOME_WORDS: Record<string, string> = { ok: "Answered", error: "Failed", refused: "Refused" };

export interface McpView {
  total: number;
  unreadable: number;
  /** Newest first. */
  calls: { time: string; tool: string; arguments: string; size: string; outcome: string }[];
}

export function mcpFits(body: Record<string, unknown>): boolean {
  return Array.isArray(body.calls);
}

export function mcpView(body: unknown): McpView {
  const b = rec(body);
  const calls = list(b.calls)
    .slice(-CALLS_SHOWN)
    .reverse()
    .map((c) => {
      const call = rec(c);
      const args = visible(JSON.stringify(rec(call.arguments)));
      const time = typeof call.time === "string" ? call.time : "";
      return {
        time: formatDate(time) === time ? visible(time) : formatDate(time),
        tool: visible(call.tool),
        arguments:
          args === "{}" ? "" : args.length > ARGUMENTS_SHOWN ? `${args.slice(0, ARGUMENTS_SHOWN)}…` : args,
        size: typeof call.returned_bytes === "number" ? sizeWords(call.returned_bytes) : "",
        outcome: word(OUTCOME_WORDS, call.outcome),
      };
    });
  return {
    total: typeof b.total === "number" ? b.total : calls.length,
    unreadable: typeof b.unreadable_lines === "number" ? b.unreadable_lines : 0,
    calls,
  };
}

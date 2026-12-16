/**
 * The rows `/sync` reads (M27-15), checked field by field. A row lacking a
 * field the page shows is left out rather than guessed at.
 */

export interface Device {
  id: string;
  created_at: string;
  last_seen_at: string | null;
  revoked_at: string | null;
}

export interface SyncEntry {
  id: number;
  device_id: string | null;
  received_at: string;
  scopes: string[];
  matches: number;
  characters: number;
  reports: number;
  crew: number;
  packet_bytes: number;
}

/**
 * Every column the page asks for. `devices.token_hash` is not one of them: no
 * token, or its hash, is ever read by this site.
 */
export const DEVICE_COLUMNS = "id, created_at, last_seen_at, revoked_at";
export const LOG_COLUMNS = "id, device_id, received_at, scopes, matches, characters, reports, crew, packet_bytes";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDeviceId(id: unknown): id is string {
  return typeof id === "string" && UUID.test(id);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const isTime = (v: unknown): v is string => typeof v === "string" && !Number.isNaN(Date.parse(v));
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);

export function deviceRows(rows: unknown[]): Device[] {
  return rows.flatMap((r) =>
    isRecord(r) && isDeviceId(r.id) && isTime(r.created_at)
      ? [
          {
            id: r.id,
            created_at: r.created_at,
            last_seen_at: isTime(r.last_seen_at) ? r.last_seen_at : null,
            revoked_at: isTime(r.revoked_at) ? r.revoked_at : null,
          },
        ]
      : [],
  );
}

export function syncRows(rows: unknown[]): SyncEntry[] {
  return rows.flatMap((r) =>
    isRecord(r) && typeof r.id === "number" && isTime(r.received_at)
      ? [
          {
            id: r.id,
            device_id: isDeviceId(r.device_id) ? r.device_id : null,
            received_at: r.received_at,
            scopes: Array.isArray(r.scopes) ? r.scopes.filter((s): s is string => typeof s === "string") : [],
            matches: count(r.matches),
            characters: count(r.characters),
            reports: count(r.reports),
            crew: count(r.crew),
            packet_bytes: count(r.packet_bytes),
          },
        ]
      : [],
  );
}

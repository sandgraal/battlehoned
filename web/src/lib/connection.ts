/**
 * Whether a computer has connected, from what the site already knows about
 * the signed-in player's computers (M30-03): `devices` (a row is made when a
 * login code is redeemed) and `sync_log` (a row is made for each send). Both
 * are read as the player, so row-level security returns only their own rows.
 * The answer holds ids of the player's own computers and nothing else.
 */

export interface Connection {
  /** The ids of the computers that are connected now (not removed). */
  devices: string[];
  /** The ids of the computers that have sent something. */
  sent: string[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function ids(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > 200) return null;
  return v.every((id) => typeof id === "string" && UUID.test(id)) ? (v as string[]) : null;
}

/** The answer of `/api/account/connection`, or null when it is not one. */
export function readConnection(body: unknown): Connection | null {
  if (!record(body)) return null;
  const devices = ids(body.devices);
  const sent = ids(body.sent);
  return devices && sent ? { devices, sent } : null;
}

export type Progress = "waiting" | "connected" | "sent";

/**
 * Where setting up has got to, against what was there before the code was
 * made: a computer that was not there then is the new one.
 */
export function progress(before: Connection, now: Connection): Progress {
  const old = new Set(before.devices);
  const fresh = now.devices.filter((id) => !old.has(id));
  if (fresh.length === 0) return "waiting";
  const mine = new Set(fresh);
  return now.sent.some((id) => mine.has(id)) ? "sent" : "connected";
}

/** A login code works for one day (the database's own limit). */
export const CODE_LIFE_MS = 24 * 60 * 60 * 1000;
/** How long to go on looking for the first data once a computer has connected. */
export const DATA_WAIT_MS = 30 * 60 * 1000;

/** Milliseconds to wait before the next look, given how long this has been watched. Gentle: slower as it goes. */
export function nextDelay(watchedMs: number): number {
  if (watchedMs < 60_000) return 5_000;
  if (watchedMs < 5 * 60_000) return 10_000;
  return 30_000;
}

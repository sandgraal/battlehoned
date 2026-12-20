/**
 * Id and timestamp helpers for the local store (M2-01). `crypto.randomUUID` is
 * available in every browser the app targets and in Node ≥ 19, so tests and the
 * app share one source of ids.
 */
export function newId(): string {
  return crypto.randomUUID();
}

/** An ISO-8601 UTC timestamp for `createdAt` / `deletedAt`. */
export function nowIso(): string {
  return new Date().toISOString();
}

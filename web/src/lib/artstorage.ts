/**
 * Removing player-art files (M27-31). SQL cannot delete a picture (a row
 * removed from `storage.objects` leaves its file behind), so the server does it
 * through the Storage API, with the service-role client `playerstore.ts` holds.
 * This file holds the logic behind a small interface, so tests use a fake
 * bucket and nothing here reaches the network (ADR-0012).
 *
 * Two paths: `removePlayerArt` lists and removes one player's
 * `<player_id>/` folder before the account is deleted, and `sweepArtOrphans`
 * removes the objects `art_orphans()` names (accounts already gone).
 */

/** The player-art bucket as the Storage API exposes it, narrowed to what is used. */
export interface ArtBucket {
  /** File names directly under `folder` (not full paths); empty when there are none. */
  list(folder: string): Promise<string[]>;
  /** Remove these full object paths; resolves to how many the API reports removed. */
  remove(paths: string[]): Promise<number>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BATCH = 100;
/** A player holds a few pictures; this only stops a loop that cannot make progress. */
const MAX_PASSES = 50;
/** One sweep's ceiling; the cron runs daily, so a larger backlog drains over days. */
export const SWEEP_LIMIT = 1000;

/**
 * Remove every object under `<playerId>/`. The id must be a UUID (it is the
 * verified session's user id): an empty or odd id would list another folder
 * or the whole bucket. Throws when anything is left, so the caller can refuse
 * to delete the account.
 */
export async function removePlayerArt(bucket: ArtBucket, playerId: string): Promise<number> {
  if (!UUID.test(playerId)) throw new Error("art: bad player id");
  let removed = 0;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    const names = (await bucket.list(playerId)).filter((n) => n !== "" && !n.includes("/"));
    if (names.length === 0) return removed;
    for (let i = 0; i < names.length; i += BATCH) {
      const paths = names.slice(i, i + BATCH).map((n) => `${playerId}/${n}`);
      const done = await bucket.remove(paths);
      // A removal the API reports as nothing would make the next list return
      // the same names forever; stop and say so instead.
      if (done === 0) throw new Error("art: nothing removed");
      removed += done;
    }
  }
  throw new Error("art: not empty after removal");
}

/**
 * Remove the objects `art_orphans()` returned (accounts already gone), at most
 * `SWEEP_LIMIT` per call. Returns how many were removed.
 */
export async function sweepArtOrphans(orphans: string[], bucket: ArtBucket): Promise<number> {
  const names = orphans.filter((n) => typeof n === "string" && n !== "").slice(0, SWEEP_LIMIT);
  let removed = 0;
  for (let i = 0; i < names.length; i += BATCH) {
    removed += await bucket.remove(names.slice(i, i + BATCH));
  }
  return removed;
}

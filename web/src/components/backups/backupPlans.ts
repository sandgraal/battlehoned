/**
 * The Backups page's changes as plans (M27-20): `snap_create`, `snap_restore`
 * and `undo`, in the shapes `generated/plans.ts` types and
 * `battlehoned.syncplan` validates. A builder returns null for a value
 * `syncplan` would refuse.
 *
 * A restore's paths come from a snapshot's own listing (`snap show --json`,
 * its `entries`), never from free text: `readListing` keeps the paths that
 * listing holds, and `restorePlan` takes only paths that are in it.
 */

import type { Plan } from "@/lib/plans";
import { plural } from "@/lib/format";
import { copySafe } from "@/lib/safetext";

/** `syncplan.MAX_SNAP_MESSAGE`, `MAX_RESTORE_PATHS`, `MAX_PATH_CHARS`. */
export const MAX_SNAP_MESSAGE = 200;
export const MAX_RESTORE_PATHS = 256;
export const MAX_PATH_CHARS = 512;
/** The longest `snap show --json` text the form reads. */
export const MAX_LISTING_CHARS = 4 * 1024 * 1024;

const SNAPSHOT_ID = /^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$/;
const JOURNAL_ID = /^[0-9]{8,12}-[0-9a-f]{8}$/;
const RESERVED = ["profile:", "deleted-profile:"];

export const isSnapshotId = (id: unknown): id is string =>
  typeof id === "string" && SNAPSHOT_ID.test(id);
export const isJournalId = (id: unknown): id is string =>
  typeof id === "string" && JOURNAL_ID.test(id);

/** `syncplan._game_path`: relative to the game folder, `/`-separated, inside it. */
export function isGamePath(p: unknown): p is string {
  if (
    typeof p !== "string" ||
    p.length < 1 ||
    p.length > MAX_PATH_CHARS ||
    !copySafe(p)
  )
    return false;
  if (p.startsWith("/") || p.includes("\\") || p.includes(":")) return false;
  return p
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== "..");
}

/** A snapshot of the player's choosing: a note, and the screenshots folder when asked. */
export function snapCreatePlan(
  message: string,
  screenshots: boolean,
): Plan | null {
  if (
    message.length > MAX_SNAP_MESSAGE ||
    !copySafe(message) ||
    RESERVED.some((r) => message.startsWith(r))
  )
    return null;
  return { kind: "snap_create", body: { message, screenshots } };
}

/** The last change put back; `expect` is its journal record when the doctor report names one. */
export function undoPlan(expect: string | null): Plan | null {
  if (expect !== null && !isJournalId(expect)) return null;
  return { kind: "undo", body: { expect } };
}

export interface Listing {
  id: string;
  /** Regular files, in the snapshot's order, each a valid game path. */
  paths: string[];
  /** Entries left out: links (a restore never follows one) and paths the plan could not carry. */
  skipped: number;
}

/**
 * A snapshot's listing, from the text `battlehoned snap show --json` printed, or
 * why it is not one. It must name `wantId`; it is read as data.
 */
export function readListing(
  text: string,
  wantId: string,
): { ok: true; listing: Listing } | { ok: false; why: string } {
  if (text.length > MAX_LISTING_CHARS)
    return { ok: false, why: "That list is too long to read here." };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      ok: false,
      why: "That is not the list of files. Paste all of what the command printed.",
    };
  }
  if (typeof data !== "object" || data === null || Array.isArray(data))
    return { ok: false, why: "That is not a list of a backup's files." };
  const m = data as Record<string, unknown>;
  if (m.id !== wantId)
    return { ok: false, why: "That list is of another backup." };
  if (!Array.isArray(m.entries))
    return { ok: false, why: "That list has no files in it." };
  const seen = new Set<string>();
  const paths: string[] = [];
  let skipped = 0;
  for (const e of m.entries) {
    const rec =
      typeof e === "object" && e !== null
        ? (e as Record<string, unknown>)
        : null;
    const path = rec?.path;
    if (
      rec === null ||
      rec.kind === "symlink" ||
      !isGamePath(path) ||
      seen.has(path)
    ) {
      skipped += 1;
      continue;
    }
    seen.add(path);
    paths.push(path);
  }
  return { ok: true, listing: { id: wantId, paths, skipped } };
}

/**
 * Put back a snapshot: all of it (`chosen` null), or the chosen paths, each of
 * which must be in the listing. Null when the snapshot id, the paths or their
 * number would be refused.
 */
export function restorePlan(
  snapshot: string,
  listing: Listing | null,
  chosen: readonly string[] | null,
): Plan | null {
  if (!isSnapshotId(snapshot)) return null;
  if (chosen === null)
    return { kind: "snap_restore", body: { snapshot, paths: null } };
  if (listing === null || listing.id !== snapshot) return null;
  const inListing = new Set(listing.paths);
  if (chosen.length < 1 || chosen.length > MAX_RESTORE_PATHS) return null;
  if (
    new Set(chosen).size !== chosen.length ||
    !chosen.every((p) => inListing.has(p))
  )
    return null;
  return { kind: "snap_restore", body: { snapshot, paths: [...chosen] } };
}

/** What a pasted list holds, in a sentence. */
export function listingSaid({ paths, skipped }: Listing): string {
  const left = skipped ? `; ${plural(skipped, "other")} (links or unusable names) cannot be picked` : "";
  return `${plural(paths.length, "file")} in the list${left}.`;
}

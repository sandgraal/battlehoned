/**
 * Re-encoding and reading a player's own pictures (M27-06). Server-only.
 *
 * A picture is never stored as it arrived. `reencode` checks the first bytes,
 * decodes the picture with `sharp` and writes it again as WebP, so EXIF, GPS
 * data, ICC profiles, comments and anything appended after the image data
 * are gone, and a file that is not an image is refused. The library's own
 * text is never passed on: a failure is the word `not-image`.
 */

import "server-only";

import sharp from "sharp";

import { MAX_BYTES, UUID, type Faction, type Level, type Picture, type Pin, type Slot } from "@/components/art/model";
import type { AuthClient } from "./player";

/** The longest side kept, in pixels; a larger picture is scaled down. */
export const MAX_SIDE = 2560;
/** A decoded picture larger than this many pixels is refused (a decompression bomb). */
export const MAX_PIXELS = 40_000_000;

// One upload at a time may use one thread and no shared cache.
sharp.concurrency(1);
sharp.cache(false);

export type Kind = "png" | "jpeg" | "webp";

/** What the first bytes say the file is, or null. */
export function sniff(b: Uint8Array): Kind | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  if (b.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (b.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (b.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return null;
}

const KIND_OF_TYPE: Record<string, Kind> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };

/** The kind a Content-Type header names (parameters ignored), or null. */
export function kindOfType(header: string | null): Kind | null {
  return KIND_OF_TYPE[(header ?? "").split(";")[0]?.trim().toLowerCase() ?? ""] ?? null;
}

export interface Encoded {
  bytes: Buffer;
  width: number;
  height: number;
}

/** The re-encoded picture, or null when it is not a decodable PNG, JPEG or WebP. */
export async function reencode(input: Uint8Array): Promise<Encoded | null> {
  const kind = sniff(input);
  if (kind === null) return null;
  try {
    // Decode and resize once, to raw pixels; only the WebP encode repeats.
    // `rotate()` applies the EXIF orientation before the tags are dropped; a
    // new file carries no metadata unless `withMetadata` asks for it.
    const px = await sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error", animated: false })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true });
    const raw = { width: px.info.width, height: px.info.height, channels: px.info.channels };
    for (const quality of [88, 75, 60, 45]) {
      const data = await sharp(px.data, { raw }).webp({ quality }).toBuffer();
      if (data.length <= MAX_BYTES) return { bytes: data, width: raw.width, height: raw.height };
    }
    return null;
  } catch {
    return null;
  }
}

// ─── what the page reads under the player's own session ─────────────────────

export interface ArtQuery extends PromiseLike<{ data: unknown[] | null; error: unknown }> {
  eq(column: string, value: string): ArtQuery;
  is(column: string, value: null): ArtQuery;
}

/** The part of the player's database client the art code calls, so a test can stand in. */
export interface ArtClient extends AuthClient {
  from(table: "art_pins"): {
    select(columns: string): ArtQuery;
    insert(row: Record<string, unknown>): PromiseLike<{ error: { code?: string } | null }>;
    delete(): ArtQuery;
  };
  storage: {
    from(bucket: "player-art"): {
      list(
        folder: string,
        options: { limit: number; offset: number },
      ): PromiseLike<{ data: { name: string; id: string | null }[] | null; error: unknown }>;
      createSignedUrl(path: string, seconds: number): PromiseLike<{ data: { signedUrl: string } | null; error: unknown }>;
      remove(paths: string[]): PromiseLike<{ data: unknown[] | null; error: unknown }>;
    };
  };
}

/** How long a picture's address works. */
export const SIGNED_SECONDS = 120;

/** The ids of the player's stored pictures; throws on a listing error. */
export async function pictureIds(db: ArtClient, userId: string): Promise<string[]> {
  const r = await db.storage.from("player-art").list(userId, { limit: 100, offset: 0 });
  if (r.error || !r.data) throw new Error("art list");
  return r.data.filter((o) => o.id !== null && UUID.test(o.name)).map((o) => o.name);
}

export async function signedPicture(db: ArtClient, userId: string, id: string): Promise<Picture | null> {
  const r = await db.storage.from("player-art").createSignedUrl(`${userId}/${id}`, SIGNED_SECONDS);
  return r.error || !r.data ? null : { id, url: r.data.signedUrl };
}

function asPin(row: unknown, userId: string): Pin | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const path = typeof r.object_path === "string" ? r.object_path : "";
  const picture = path.startsWith(`${userId}/`) ? path.slice(userId.length + 1) : "";
  if (!UUID.test(picture)) return null;
  return {
    slot: r.slot as Slot,
    level: r.level as Level,
    picture,
    characterId: typeof r.character_id === "string" ? r.character_id : null,
    faction: typeof r.faction === "string" ? (r.faction as Faction) : null,
  };
}

/** The player's pictures (each with a short-lived address) and every pin. Throws on a read error. */
export async function artView(db: ArtClient, userId: string): Promise<{ pictures: Picture[]; pins: Pin[] }> {
  const ids = await pictureIds(db, userId);
  const signed = await Promise.all(ids.map((id) => signedPicture(db, userId, id)));
  const rows = await db.from("art_pins").select("slot, level, object_path, character_id, faction");
  if (rows.error || !rows.data) throw new Error("art pins");
  const pins = rows.data.map((row) => asPin(row, userId)).filter((p): p is Pin => p !== null);
  return { pictures: signed.filter((p): p is Picture => p !== null), pins };
}

/** The picture a character's banner shows: its own `background` pin, unless set to off. */
export function bannerPicture(view: { pictures: Picture[]; pins: Pin[] }, characterId: string): Picture | null {
  const pin = view.pins.find((p) => p.characterId === characterId && p.slot === "background");
  if (!pin || pin.level === "off") return null;
  return view.pictures.find((p) => p.id === pin.picture) ?? null;
}

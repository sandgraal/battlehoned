import type { ReactNode } from "react";

import { ArtManager } from "@/components/art/ArtManager";
import { playerClient } from "@/lib/account";
import { artView, bannerPicture, type ArtClient } from "@/lib/art";
import { isDemo } from "@/lib/characters";
import { supabaseConfig } from "@/lib/data";
import { playerSession } from "@/lib/player";
import type { Picture, Pin } from "@/components/art/model";

/** What the page knows of the player's pictures: nothing (signed out), the demo, or their own. */
export type LoadedArt = { kind: "none" } | { kind: "demo" } | { kind: "ok"; pictures: Picture[]; pins: Pin[] };

/**
 * The owner's pictures, read under their own session (M27-06). A failed read
 * is `none`: the banner then keeps the class colour.
 */
export async function loadArt(): Promise<LoadedArt> {
  if (isDemo()) return { kind: "demo" };
  const config = supabaseConfig(process.env);
  if (!config) return { kind: "none" };
  try {
    const who = await playerSession<ArtClient>(config, {
      client: (c, t) => {
        const made: unknown = playerClient(c, t);
        return made as ArtClient;
      },
    });
    if (!who?.userId) return { kind: "none" };
    return { kind: "ok", ...(await artView(who.db, who.userId)) };
  } catch {
    return { kind: "none" };
  }
}

/** The address of the picture pinned as this character's `background` (level not off), or null. */
export function bannerArt(art: LoadedArt, characterId: string): string | null {
  return art.kind === "ok" ? (bannerPicture(art, characterId)?.url ?? null) : null;
}

/** The panel that manages the player's pictures; only the owner's page renders it. Nothing in a share card or `/r/` uses it. */
export function ArtSlot({ characterId, art }: { characterId: string; art: LoadedArt }): ReactNode {
  if (art.kind === "none") return null;
  const pictures = art.kind === "ok" ? art.pictures : [];
  const pins = art.kind === "ok" ? art.pins : [];
  return <ArtManager characterId={characterId} pictures={pictures} pins={pins} />;
}

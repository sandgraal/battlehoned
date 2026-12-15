import type { ReactNode } from "react";

import { ArtManager } from "@/components/art/ArtManager";
import { playerClient } from "@/lib/account";
import { artView, bannerPicture, type ArtClient } from "@/lib/art";
import { isDemo } from "@/lib/characters";
import { supabaseConfig } from "@/lib/data";
import { playerSession } from "@/lib/player";

/**
 * The player's own picture for the banner and the panel that manages their
 * pictures (M27-06). Only the owner's character page renders it: a signed-in
 * player's pictures come as short-lived signed URLs under their own session.
 * Nothing here is used by a share card or `/r/`. In the demo (no database)
 * the panel is shown empty; a signed-out visitor sees nothing.
 */
export async function ArtSlot({ characterId }: { characterId: string }): Promise<ReactNode> {
  if (isDemo()) return <ArtManager characterId={characterId} pictures={[]} pins={[]} />;
  const config = supabaseConfig(process.env);
  if (!config) return null;
  try {
    const who = await playerSession<ArtClient>(config, {
      client: (c, t) => {
        const made: unknown = playerClient(c, t);
        return made as ArtClient;
      },
    });
    if (!who?.userId) return null;
    const view = await artView(who.db, who.userId);
    const banner = bannerPicture(view, characterId);
    return (
      <>
        {banner ? (
          <div className="art-banner" data-testid="art-banner">
            {/* eslint-disable-next-line @next/next/no-img-element -- a signed storage URL */}
            <img src={banner.url} alt="" />
          </div>
        ) : null}
        <ArtManager characterId={characterId} pictures={view.pictures} pins={view.pins} />
      </>
    );
  } catch {
    return null;
  }
}

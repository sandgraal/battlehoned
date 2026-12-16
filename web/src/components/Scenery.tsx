import { fieldPicture, resultPicture } from "@/lib/scenery";
import type { MatchResult } from "@/lib/types";

/* eslint-disable @next/next/no-img-element -- the site's own pictures, one file each as made */

const BANNERS = {
  "throne-room": "A dark throne room lit by torches, two moons beyond its far arch",
  "rune-hall": "A torch-lit hall carved with runes, its arches opening onto mountains and a golden nebula",
  "banner-addons": "A tinker's workshop with a brass mechanical bird on the bench",
  "banner-backups": "A great round vault door standing open on shelves of blue crystals",
  "banner-crew": "A tavern table with a map, tankards and a candle beside the fire",
  "banner-readiness": "A war camp at dawn, spears racked and a planning table set out",
  "banner-search": "A moonlit library with a star globe and books in the air",
  "banner-simulation": "An alchemist's study under a great brass orrery",
  "banner-talents": "A golden tree glowing in a vast stone hall",
  "banner-timeline": "A long road winding from dark hills to a snow peak at sunset",
};

export type BannerName = keyof typeof BANNERS;

/** A picture across the top of a page. No text is drawn on it. */
export function PageBanner({ name }: { name: BannerName }) {
  return (
    <div className="art-hero page-banner">
      <img src={`/art/${name}.webp`} alt={BANNERS[name]} width={1200} height={name.startsWith("banner-") ? 514 : 670} />
    </div>
  );
}

/**
 * The battleground's picture with the result's in its corner. `small` is the
 * thumbnail for a match card: lazy, and silent to a screen reader, since the
 * card already says the battleground and the result in words.
 */
export function MatchScene({ map, result, small = false }: { map: string; result: MatchResult; small?: boolean }) {
  const field = fieldPicture(map, small);
  const outcome = resultPicture(result);
  const lazy = small ? ("lazy" as const) : undefined;
  return (
    <span className={small ? "match-scene match-scene-small" : "match-scene"} data-testid="match-scene">
      <img className="match-scene-field" src={field.src} alt={small ? "" : field.alt} width={small ? 320 : 1280} height={small ? 180 : 720} loading={lazy} decoding="async" />
      {outcome ? (
        <img className="match-scene-result" src={outcome.src} alt={small ? "" : outcome.alt} width={480} height={270} loading={lazy} decoding="async" />
      ) : null}
    </span>
  );
}

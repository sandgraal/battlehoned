import { fieldPicture, resultPicture } from "@/lib/scenery";
import type { MatchResult } from "@/lib/types";

/* eslint-disable @next/next/no-img-element -- the site's own pictures, one file each as made */

const BANNERS = {
  "throne-room": "A dark throne room lit by torches, two moons beyond its far arch",
  "rune-hall": "A torch-lit hall carved with runes, its arches opening onto mountains and a golden nebula",
};

/** A picture across the top of a page. No text is drawn on it. */
export function PageBanner({ name }: { name: keyof typeof BANNERS }) {
  return (
    <div className="art-hero page-banner">
      <img src={`/art/${name}.webp`} alt={BANNERS[name]} width={1200} height={670} />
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

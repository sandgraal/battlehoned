# The site's art

All of these are the owner's pictures, published here and on the site with
their approval. None is game-extracted art or SteamGridDB art. Another picture
is added only on the owner's say; several of theirs were left out on purpose.

| File | Shows | Used as |
|---|---|---|
| `dragon-keep.webp` | dragons on a keep, a ringed planet | the backdrop behind every page |
| `rune-gateway.webp` | a rune-carved gateway under moons | the banner on the home page |
| `frozen-fortresses.webp` | iron fortresses in a frozen kingdom | the home page, privacy |
| `cliff-citadel.webp` | a citadel on a lava-streaked cliff | the home page, your record |
| `throne-room.webp` | a torch-lit obsidian throne room | the banner on My characters |
| `rune-hall.webp` | a ruined rune-carved hall | the banner on Practice and Opponents |
| `class-<class>.webp` (nine) | a scene for each class, nobody in it | the character page header |
| `field-{flag,resources,valley,unknown}.webp` | a battleground of each kind | the match recap and match cards |
| `field-*-small.webp` | the same, 320 px wide | match cards |
| `result-{victory,defeat,draw}.webp` | a banner for each result | the corner of the field picture |
| `icon-<section>.webp` (seventeen) | one object for each part of the site | navigation, tabs and a few headings |
| `goal-{pvp,solo,dungeon,raid}.webp` | swords, a lantern, a gate, a shield | the talents page's goal buttons |
| `status-{good,warning,problem}.webp` | a green, amber and cracked red gem | beside words that say the same |
| `empty-<panel>.webp` (seven) | a still object for each empty panel | panels with nothing synced yet |
| `error-404.webp` | a rope bridge that ends in mid-air | the not-found page |
| `emblem.webp` | a flask in a brass ring | the site's mark (`src/app/icon.png` is the same) |
| `banner-<page>.webp` (eight) | a room or a view for each page | across the top of that page |

`src/app/opengraph-image.jpg` (a sunlit marble hall) is the picture a shared
link shows unless the page draws its own; it holds nothing about any player.

The `class-*`, `field-*`, `result-*`, `icon-*`, `goal-*`, `status-*`,
`empty-*`, `banner-*`, `error-404`, `emblem`, `throne-room`, `rune-hall` and
share pictures were generated with an image model at the owner's request.

Which battleground gets which field picture is decided by name in
`src/lib/scenery.ts`; a name it does not hold gets `field-unknown`.

Each was resized and re-encoded as WebP with all metadata dropped
(`cwebp -metadata none`). `tests/unit/assets.test.ts` holds their bytes.

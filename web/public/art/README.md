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

The `class-*`, `field-*`, `result-*`, `throne-room` and `rune-hall` pictures
were generated with an image model at the owner's request.

Which battleground gets which field picture is decided by name in
`src/lib/scenery.ts`; a name it does not hold gets `field-unknown`.

Each was resized and re-encoded as WebP with all metadata dropped
(`cwebp -metadata none`). `tests/unit/assets.test.ts` holds their bytes.

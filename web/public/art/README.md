# The site's art

These two pictures are the owner's own, added to their `wowlab ui` art
library as their own files, and published here and on the site with their
approval. They are not game-extracted art and not SteamGridDB art, and no
other picture from that library may be added here.

| File | Shows | Used as |
|---|---|---|
| `dragon-keep.webp` | dragons on a keep, a ringed planet | the backdrop behind every page |
| `warlock-voidwalker.webp` | a warlock and a voidwalker | the banner on the home page |

Each was resized and re-encoded as WebP with all metadata dropped
(`cwebp -metadata none`). `tests/unit/assets.test.ts` holds their bytes.

# web/ — the battleground companion's site

Next.js (App Router) in strict TypeScript, under ADR-0050 and ADR-0051. Node 22
is the target (`engines`), and dependencies are pinned by `package-lock.json`.
The site's name is a working name until the owner picks one; it may contain
neither "WoW" nor "Warcraft".

## Run it locally

```bash
cd web
npm ci
npm run dev                 # http://localhost:3000, demo data
```

Or the whole check, as CI runs it, from the repository root: `make web`.
Step by step:

```bash
npx tsc --noEmit            # typecheck
npm run lint                # ESLint
npx vitest run              # unit tests
npm run build               # production build
npx playwright install --only-shell chromium   # once
npx playwright test         # smoke tests against `next start`
```

## Data

With `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` both
set (in `web/.env.local`, gitignored, or Vercel's environment), the site reads
Supabase with the publishable key, so row-level security decides every read.
A public recap is read only through the `public_recap(recap_id uuid)`
function, one recap by its random id; recaps cannot be listed.
With either unset it renders the constructed demo data in `fixtures/` and says
so in a banner on every page. Both are `NEXT_PUBLIC_` values, which Next
inlines at build time: change them, then rebuild.

The match summary types in `src/lib/types.ts` are interim. M26-05 generates
the real ones from the Python packet models into `src/generated/`, and every
import of a packet type goes through `src/lib/types.ts` so the swap is local.

## The character lookup

`/lookup` (and `GET /api/lookup?region=…&name=…&realm=…`, where `realm` is the
character's second name) asks Blizzard's profile API for one character. It
needs `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`, server-only (Vercel's
environment, or `web/.env.local`); without them the page and the route say the
lookup is not configured, and `/lookup/example` shows a constructed answer.
Answers are kept in the server's memory for a day (Blizzard's terms allow 30
days at most), each shows when it was fetched, and lookups are limited to 10 a
minute per address. Tests never reach Blizzard: `fixtures/blizzard/` holds
constructed answers (its README says why no recorded one exists).

The Wowhead and ForeverTwinking addresses, and the profile API's path, come
from the local tool's `link_sites.toml` and `bnet_games.toml` through
`src/generated/links.json`. Regenerate it with
`uv run python scripts/gen_web_links.py` from the repository root; CI runs it
with `--check`.

## Rules this code keeps

- **Opponent names are private to the uploader.** Public recaps go through
  `toPublicRecap` (`src/lib/privacy.ts`) or `parsePublicRecap`, both
  allowlists. `tests/unit/privacy.test.tsx` and the Playwright suite check
  every fixture's public page for every opponent name.
- **Quiet launch:** `noindex, nofollow` on every page, an `X-Robots-Tag`
  header, a `robots.txt` that disallows everything, and no analytics script.
- **Tests never reach a live service** (ADR-0012): they render from
  `fixtures/`.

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

## Staying signed in

A sign-in lasts 30 days on one browser, counted from the sign-in. `src/proxy.ts`
renews the access token (`wl_access`) with the refresh token (`wl_refresh`)
before any page or `/api/` route reads the session. It renews only for a
browser whose access token, run out or not, this project signed; `src/lib/renew.ts` says how
parallel requests and outages are handled, and `docs/SETUP.md` which Supabase
settings it relies on. Pages and routes read
the access token through `sessiontoken.ts` or `heldSession`; the cookie outlives the
token, so its presence does not mean signed in. On https both names start with `__Host-`. The tests use
`tests/authstandin.ts`, which rotates tokens as Supabase documents.

## The character lookup

`/search` with a character's two names (and
`GET /api/lookup?region=…&name=…&realm=…`, where `realm` is the second name) asks Blizzard's profile API for one character. It
needs `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET`, server-only (Vercel's
environment, or `web/.env.local`); without them the page and the route say the
lookup is not configured, and `/search/example` shows a constructed answer.
The old `/lookup` addresses redirect to Search.
Answers are kept in the server's memory for a day (Blizzard's terms allow 30
days at most), each shows when it was fetched, and lookups are limited to 10 a
minute per address. Tests never reach Blizzard: `fixtures/blizzard/` holds
constructed answers (its README says why no recorded one exists).

The Wowhead and ForeverTwinking addresses, and the profile API's path, come
from the local tool's `link_sites.toml` and `bnet_games.toml` through
`src/generated/links.json`. Regenerate it with
`uv run python scripts/gen_web_links.py` from the repository root; CI runs it
with `--check`.

### Readiness for a looked-up character

A lookup shows the bracket readiness view (ADR-0050 decision 4; M26-22): what
the character wears, from Blizzard, against each slot's best items for the
bracket, counted by the same `readinessView` as a synced character's
readiness page (`src/lib/lookupReadiness.ts`). The bracket is the one of the
character's level, or `?bracket=` when the visitor picks another.

The best items come from `src/generated/twink-best/` (M26-31), which
`uv run python scripts/gen_web_twink.py` writes and CI checks with `--check`
(`tests/scripts/test_gen_web_twink.py`). Never edit it by hand.

- **Data source.** The generator runs the local `char twink`
  (`battlehoned.twink`, with the shipped `upgrades.toml`) over the wago.tools
  game tables recorded in `lab/core/tests/fixtures/wago/` (provenance in
  `lab/core/tests/fixtures/README.md`). Build 1.60.1.71542 is the whole
  tables, so every class, race, weight set and bracket of `upgrades.toml` has
  lists. Build 1.60.1.70888 stays as recorded (L5): ID-filtered subsets that
  give the full lists for an Undead warlock (affliction) at 19 and 29 only.
  The newest build that has the class, race and bracket is used. Files hold
  item ids, names, scores, stats, required levels and Wowhead and
  ForeverTwinking addresses: no icon, no art, no extracted asset.
- **Layout.** `index.json` (classes, weights, races, brackets per build);
  per build `items.json` (name, level, suffix names), per class and weight
  set `<CLASS>.<weights>.scores.json` (score of every weapon and armour
  piece) and `<CLASS>.<weights>.<bracket>.json` (the best items per slot, one
  list per distinct race group). A request reads one bracket's file, the
  items file and one scores file, once per server process (`src/lib/twinkTable.ts`).
  Lookup uses a class's first weight set, as `char twink` does.
- **Scope.** A class or race `upgrades.toml` has no weights or planner word for
  (a death knight, a goblin) gets no lists, and the page says so plainly.
- **Missing, never guessed.** A worn item the table does not hold, or a
  random-suffix item whose suffix Blizzard did not name (`bonus_list`), is
  listed as not scored, with why, and left out of the percentage. The table
  has neither the game's hotfix cache nor QuestieDB, which only a player's
  own game folder has: items only the hotfix cache knows are absent, and no
  item says where it comes from.
- **Server only.** The files hold about 12 MB; only server components read
  them. Next's tracer finds the files by itself; `next.config.ts` also lists
  them for each page that reads them, as a fallback, and
  `tests/unit/nextTraceKeys.test.ts` fails if a page that reads them has no key.

## The shell (M27-02)

What a page ticket builds on, so it need not edit a shared file:

- **Look.** `src/app/globals.css` holds `battlehoned ui`'s tokens and type, with a
  light theme of the site's own. Use the tokens, not literal colours. Fonts are
  in `public/fonts/`, the owner's pictures in `public/art/` (no other art).
- **Navigation.** `src/lib/nav.ts` already lists every planned route; the
  header and its tabs come from it.
- **Reports.** `src/lib/reportstore.ts`: `getCharacterReports(id, kinds)` and
  `getPlayerReports(kinds)`, demo and Supabase. In demo mode a new
  `fixtures/reports/<kind>.json` is picked up by itself.
- **Pieces.** `src/components/ui/`: `Panel`, `EmptyReport`, `SyncedAt`,
  `LocalCommand`, `PlanAction`, and `Placeholder` for a page not built yet.
- **Slots.** `components/character/slots/` and `components/keybinds/slots/`
  are stubs the character and Keybinds pages already draw, given `characterId`.
- **Plans.** `src/generated/plans.ts` is a stand-in: M27-10's generator writes
  it with the same two exports, `GENERATED_PLAN_KINDS` and
  `GeneratedPlanBodies`, and `lib/plans.ts` takes the new kinds from there.
- **Names.** `src/lib/gamenames.ts`: classes, races, talent trees and their
  icons on Blizzard's render host.

## Rules this code keeps

- **Opponent names are private to the uploader.** Public recaps go through
  `toPublicRecap` (`src/lib/privacy.ts`) or `parsePublicRecap`, both
  allowlists. `tests/unit/privacy.test.tsx` and the Playwright suite check
  every fixture's public page for every opponent name.
- **Quiet launch:** `noindex, nofollow` on every page, an `X-Robots-Tag`
  header, a `robots.txt` that disallows everything, and no analytics script.
- **Tests never reach a live service** (ADR-0012): they render from
  `fixtures/`.

# Demo fixtures (constructed)

`matches.json` is **constructed demo data**, written by hand for M26-04. It is
not a capture: no line of it came from a combat log, a scoreboard or a real
player. Every character name and the realm "Demo Realm" are invented.

The site renders from it when `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` are unset, and every page says so in a
banner. The Vitest and Playwright suites use it too.

Its shape is the interim match summary in `src/lib/types.ts`, which M26-05
replaces with the types generated from the Pydantic packet
(`src/generated/sync.ts`). `tests/unit/fixtures.test.ts` checks every entry
against the shape, so a drift fails there first.

What the entries cover:

- one **provisional** recap (`demo-wsg-0007`), the newest, which `/me` lists
  but leaves out of win rates and records;
- two brackets (`10-19` on one character, `20-29` on another) and two maps;
- wins and losses, deaths with a killer, and opponents met more than once,
  so the opponent record on `/me` has running totals.

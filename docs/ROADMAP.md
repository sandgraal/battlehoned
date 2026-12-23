# Roadmap: what is left, why, and what is yours

This page is for the owner. [`docs/BACKLOG.md`](BACKLOG.md) is the agents' spec for each ticket. The conductor updates this page in the same PR that ticks a ticket there. The long roadmap of 2026-12-15 is in this file's git history.

*Last updated 2026-12-22, when the owner chose the smaller plan, then set the purpose and the name Battlehoned (ADR-0050, amendments of that date).*

## The plan

**The goal:** the owner and their friends use Battlehoned (battlehoned until the rename), and a friend can join from a link without help.

**What it is for:** becoming as powerful as you can throughout your adventure in Forever: seeing how your gear compares with the best for your level, getting your keybinds and macros right, and backing up and restoring your game settings. Match recaps come after those.

**How: the glue, not another addon.** Battlehoned uses the addons a player already likes, shows what they know in one place, and safely fixes a player's setup from outside the game. Before anything is built, we look for something that already does it (ADR-0050, amendment of 2026-12-22).

### 1. Build, until about 2026-12-28

| Piece | What it gives a player | Ticket |
|---|---|---|
| Sign in and see your characters | Something useful with nothing installed | M30-01, done |
| Setup in one command | One line to paste, plain questions, done | M30-02, M30-03, M30-09 |
| The companion sends everything you chose | Gear and reports stay fresh with no typing | M30-10 |
| Windows works | The first friend can join | M30-11 |
| Tests cannot touch real settings | battlehoned is safe to work on | M30-12 |
| The site leads with gear, keybinds and backups | The first page shows what it is for | M30-13 |
| Readiness for every class | Gear help for more than warlocks | M26-31 |
| Bright tooltip, boss fights logged | Finished because it was under way | M30-08, done |
| Battlehoned: the new name everywhere, and words for every player | Nobody installs under the old name | M30-14, M30-15 |
| README, wiki, release v0.8.0 | A link the owner can send | M30-04, M30-05, M30-06 |

### 2. Test, until 2027-01-26, with no new features

| By | It passes if |
|---|---|
| 2027-01-05 | A friend sets it up in under 30 minutes, with the owner not touching their computer |
| 2027-01-26 | At least 3 friends have each used it on 3 or more days without being reminded |

- **Both pass:** the owner picks the next work from what those players asked for.
- **One passes:** only what blocked the other is fixed.
- **Both fail:** building for other people stops, and it stays the owner's own tool.

### 3. Frozen

These keep working and get bug fixes only: match recaps, the crew book, 3D, looks, market, practice, the coach's further parts, new addon sources, and macro failure counts (built, parked on PR 998).

Decided and waiting for the tests to end: Sandgraal's voice and story page (M30-21), unless the owner asks for them sooner.

## Yours

- [ ] Install the new lab-addon with the game closed, once M30-08 has merged.
- [ ] One dungeon with a boss, to prove that boss fights are recorded.
- [ ] With the game closed, run the last safety check before the release. The conductor gives you the command.
- [ ] Create the new PyPI project and let the release workflow publish to it. The conductor gives you the steps.
- [ ] Tag v0.8.0 and approve the two release jobs.
- [ ] Send the link to the first friend by 2027-01-05, and only watch.
- [ ] Battlehoned (picked 2026-12-22): search CurseForge and Wago for an addon of that name before the rename starts, decide on a web address, add it to the Battle.net client when the conductor asks, and run the one-time data move with the game closed.
- [ ] After the testing period: make "Web: lint, typecheck, tests" a required check in `.github/rulesets/main.json`, then run `scripts/bootstrap-github.sh`. It guards merges to the site.

Done since the last version of this page: the Battle.net client is registered, sign-in and character lookups run live (so the two Blizzard keys are set), and v0.7.0 is published.

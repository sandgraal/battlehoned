# Roadmap: what is left, why, and what is yours

This page is for the owner. [`docs/BACKLOG.md`](BACKLOG.md) is the agents' spec for each ticket. The conductor updates this page in the same PR that ticks a ticket there. The long roadmap of 2026-12-15 is in this file's git history.

*Last updated 2026-12-25: v0.8.4 is published.*

## The plan

**The goal:** the owner and their friends use Battlehoned, and a friend can join from a link without help.

**What it is for:** becoming as powerful as you can throughout your adventure in Forever: seeing how your gear compares with the best for your level, getting your keybinds and macros right, and backing up and restoring your game settings. Match recaps come after those.

**How: the glue, not another addon.** Battlehoned uses the addons a player already likes, shows what they know in one place, and safely fixes a player's setup from outside the game. Before anything is built, we look for something that already does it (ADR-0050, amendment of 2026-12-22).

### 1. Build, until about 2026-12-28

| Piece | What it gives a player | Ticket |
|---|---|---|
| Sign in and see your characters | Something useful with nothing installed | M30-01, done |
| Setup in one command | One line to paste, plain questions, done | M30-02, M30-03, M30-09, done |
| The companion sends everything you chose | Gear and reports stay fresh with no typing | M30-10, done |
| Windows works | The first friend can join | M30-11, done |
| Tests cannot touch real settings | battlehoned is safe to work on | M30-12, done |
| The site leads with gear, keybinds and backups | The first page shows what it is for | M30-13, done |
| Readiness for every class | Gear help for more than warlocks | M26-31, done |
| Bright tooltip, boss fights logged | Finished because it was under way | M30-08, done |
| Battlehoned: the new name everywhere, and words for every player | Nobody installs under the old name | M30-14, M30-15, done |
| README, wiki, release v0.8.0 | A link the owner can send | M30-04, M30-05, M30-06, done |
| v0.8.1: gear advice for your side only, item data that keeps itself current, quieter output | What a friend would trip over first | M30-22 to M30-25, done |
| The first five minutes: pages that show the answer first, a signed-in home page, 30-day sign-in, gear steps you can act on, Sandgraal's voice, v0.8.2 to v0.8.4 | You found the site underwhelming, and a friend decides in five minutes | M31-01 to M31-21, M31-24, M31-26 to M31-30, M30-21, done |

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

Proposed, and not decided: a Coach page that puts gear, keys and the last battleground in one list of tips, without AI. The owner decides after the first friend's setup on Windows.

## Yours

- [ ] Send the link to the first friend by 2027-01-05, and only watch. Pick someone on Windows: theirs is the first real Windows PC. Tell them so, and that something may go wrong. Ask your brother if he can try it by then, and if he is on Windows. Afterwards, say which steps went wrong.
- [ ] Upgrade your Mac to v0.8.4 and leave the companion running for 10 minutes, so its processor use can be measured. Then quit and start it again: the second start should be much quicker.
- [ ] One dungeon with a boss, to prove that boss fights are recorded.
- [ ] After the testing period: make "Web: lint, typecheck, tests" a required check in `.github/rulesets/main.json`, then run `scripts/bootstrap-github.sh`. It guards merges to the site.

Done on 2026-12-25: v0.8.3 and v0.8.4 are on GitHub and PyPI: Quit answers at once, the companion uses less of the processor, and it does not build its reports again when nothing has changed. Done on 2026-12-24: v0.8.2 is on GitHub and PyPI, and Sandgraal speaks on the site. Done on 2026-12-23: v0.8.0 and v0.8.1 are on GitHub and PyPI, battlehoned.com is live with sign-in, the old address forwards to it, the wiki is new, and your own computer moved to Battlehoned.

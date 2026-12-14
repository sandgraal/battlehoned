# M26: the battleground companion

Owner direction, 2026-12-10. Reshaped on 2026-12-13 by the owner's answers in session and the independent product review the owner asked for ([product-reckoning-2026-12-13.md](product-reckoning-2026-12-13.md)). Both are recorded in ADR-0050 and ADR-0051, accepted by the owner on 2026-12-13.

**What it is:** "The battleground companion for Forever: every match you play, recapped automatically; your bracket gear gap; your rivals." It has three parts:
- a public site (Vercel, Supabase, Next.js under `web/`), whose name contains neither "WoW" nor "Warcraft";
- a background companion, run by double-click and Windows first, that tails the combat log and syncs summaries;
- the lab-addon.

The local `wowlab ui` is frozen at the M25 release.

**One rule until the day-90 numbers are met:** no ticket that is not in the core loop (ADR-0050, decision 2).

## Before M26: finish M25 lean

- **The in-flight fixes:** M25-66 and M25-71.
- **M25-23:** the addon's error recording.
- **The owner's session, M25-O1:** it also measures the combat log on Forever (see the go/no-go test below).
- **The release:** the README (M25-51), the release itself, and the review (M25-32).
- **The ready M25 tickets in areas ADR-0050 drops stop:** M25-59 (banner art), M25-63 (Economy watch list), M25-64 (simc), M25-69 (3D facts). The rest carry into M26 by id.

## The 90 days (from the review, section 5)

**Days 0–14: prove the moat, and fix the plumbing.**
1. **M26-01, combat-log spike on Forever,** over three or more battlegrounds and one world-PvP session. Measure:
   - whether logging needs turning on each session;
   - the flush delay;
   - events at range;
   - size per hour;
   - whether match boundaries can be found.
   **Go/no-go (amended 2026-12-13 after the first spike):** a provisional recap within about 60 s of the scoreboard, and the final one within about 5 minutes. First results: [M26-01-combat-log-spike-2026-12-13.md](M26-01-combat-log-spike-2026-12-13.md). Still to measure: Windows, arenas and world PvP.
2. **M26-02, Blizzard API spike:** what the profile, equipment, talents, media and PvP endpoints return for Forever, and whether `/profile/user/wow` lists Forever characters. Recorded as fixtures with a provenance row.
3. **M26-03, the Windows suite green again,** and a companion build that runs from a double-click.
4. **Owner:** choose the site's name, then register the domain and the Battle.net client.

**Days 15–45: the loop, for 10–20 invited players.**
5. **M26-04, the `web/` scaffold:**
   - the ADR-0051 CI job and `.claude/rules/web.md`;
   - Supabase with row-level security on every table;
   - noindex and the cookieless counter.
6. **M26-05, Battle.net sign-in,** with claiming and deletion or de-link.
7. **M26-06, the companion:** device-code login, opt-in scopes, the sync log, Pause, and match cutting and summaries. The summary packet's types are generated from Pydantic.
8. **M26-07, the recap page:** live push, history, and the share card.

**Days 46–75: what makes players stay.**
9. **M26-08, readiness:** the bracket gap per slot and where to get each item, with ForeverTwinking links.
10. **M26-09, the private opponent book,** and the addon tooltip written through `guard`.
11. **M26-10, the lab-addon on CurseForge and Wago,** with value of its own.

**Days 76–90: the coach, then the decision.**
12. **M26-11, the coach:**
    - deterministic findings with evidence;
    - an on-demand LLM summary under a spending cap;
    - a one-click plan the companion applies.
13. **The decision:** announce publicly if the numbers hold.

| Metric | Day 45 | Day 90 |
|---|---|---|
| Installs reaching a first synced match within 24 h | ≥ 60% | ≥ 70% |
| Weekly active syncing players | ≥ 15 | ≥ 100 |
| Matches synced per active player per week | ≥ 10 | ≥ 15 |
| Still syncing after 4 weeks | — | ≥ 40% |
| Share links opened by others, per week | ≥ 20 | ≥ 300 |
| Lab-addon downloads | — | ≥ 2,000 |

**Kill or pivot:** if fewer than 20 players a week are still syncing 30 days after the announcement, the web build stops. The addon ships alone, with an in-game recap from the scoreboard.

### How to verify continuity

1. At the M25 release tag, retain the generated [CLI and local UI inventory](../UI_PARITY.md) as the comparison point. Supplement it with the workflows it cannot enumerate, including in-game addon commands and captures, UI-only views, library and MCP interfaces, and existing saved-data formats. Carry forward unfinished tickets and their dependencies by ID so later work can use them.
2. For each capability affected by M26, record how a player reaches it today, how they will reach it after the change, and the check that exercises it. A feature waiting for a web view keeps its working local entry point. Group related views freely while preserving access to their actions, options and data.
3. Exercise upgrades using copies of existing player data. Cover reading older addon records, character and encounter history, profiles, snapshots and journals. Verify a pre-upgrade backup can still be restored and a journaled change undone on a fixture install. Keep install writes behind the existing local guard.
4. Run the existing regression and UI parity checks on the changed tree. Exercise affected local workflows with the hosted service disconnected and without a web account. For each new web counterpart, compare its results with the local implementation on the same inputs, accounting for source and observation time. Reuse the existing readers and comparison logic wherever the inputs agree.

The release review records the M25 baseline revision, the checks performed, any outstanding live checks, and the local route for each capability still awaiting a web view.

## Starting work in a fresh session

Read, in this order:
1. ADR-0050 and ADR-0051;
2. the product review;
3. the current M25 backlog.

Use the final M25 tag for the continuity checks once it exists. Start with M26-01, the combat-log spike: nothing on the site is designed before the go/no-go test answers.

**Code to reuse:**
- the log readers in `combatlog.py`, `live.py` and `worldpvp.py`;
- the twink gap of `char twink`;
- `bnet.py` and `geardiff.py` for the API;
- `macros check` and `binds coach` for the first findings.

**Still open for the owner:**
- the site's name;
- whether to lighten review outside `guard`, `luadata` and sync security;
- whether to ask ForeverTwinking about sharing data.

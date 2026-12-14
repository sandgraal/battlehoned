# M26 web app handoff

Owner direction, 2026-12-10. Changed on 2026-12-13 by the owner's answers in session, and recorded in proposed ADR-0050 and ADR-0051: the website **replaces the local UI**. It is public and launched quietly, runs on Vercel and Supabase, signs in with Battle.net, and is written in TypeScript and Next.js under `web/`. The local `wowlab` CLI stays: it uploads with `wowlab sync`, and it is the only thing that ever writes to the game. Nothing below starts until the owner accepts both ADRs and the `AGENTS.md` amendment they need.

Finish M25 lean first. The in-flight fixes (M25-66, M25-71), then M25-23, the owner's session M25-O1, the README (M25-51), the release and the review (M25-32). Every other ready M25 ticket carries into M26 by id.

## Proposed first tickets (filed after acceptance)

1. **M26-01, spike:** what Blizzard's profile API returns for Forever. Region, realm list, character profile, equipment, specializations and talents, media, PvP. Recorded as fixtures with a provenance row, and the gaps written down. No page is designed before this.
2. **M26-02, scaffold:**
   - `web/` with Next.js and strict TypeScript, plus the CI job of ADR-0051 and `.claude/rules/web.md`;
   - Supabase project setup with row-level security on every table;
   - quiet-launch settings (noindex, no analytics).
3. **M26-03, lookup:** a character by region, realm and name, with gear, talents and portrait from the API and links from `link_sites.toml`. Each answer shows its fetch time and marks missing fields. Acceptance: a friend opens the link without installing anything.
4. **M26-04, sign-in:** Battle.net sign-in, the player's own character list, and claiming a character.
5. **M26-05, snapshots:** a dated build snapshot and its unlisted share link, plus deletion.
6. **M26-06, sync endpoint and its graders:** versioned packets generated from the Pydantic models (TypeScript types generated, never hand-written).
7. **M26-07, `wowlab sync`:** a device-code login, the whole packet shown before sending, and confirm. Works offline without a login.
8. **M26-08 onward, views move over one at a time:** characters (gear, binds, macros, talents), match history, practice. Each passes the continuity checks below before its `wowlab ui` view retires.
9. **Plans the site builds and the CLI applies:** a bind layout, an addon set, a profile, a proposal file.

### How to verify continuity

1. At the M25 release tag, retain the generated [CLI and local UI inventory](../UI_PARITY.md) as the comparison point. Supplement it with the workflows it cannot enumerate, including in-game addon commands and captures, UI-only views, library and MCP interfaces, and existing saved-data formats. Carry forward unfinished tickets and their dependencies by ID so later work can use them.
2. For each capability affected by M26, record how a player reaches it today, how they will reach it after the change, and the check that exercises it. A feature waiting for a web view keeps its working local entry point. Group related views freely while preserving access to their actions, options and data.
3. Exercise upgrades using copies of existing player data. Cover reading older addon records, character and encounter history, profiles, snapshots and journals. Verify a pre-upgrade backup can still be restored and a journaled change undone on a fixture install. Keep install writes behind the existing local guard.
4. Run the existing regression and UI parity checks on the changed tree. Exercise affected local workflows with the hosted service disconnected and without a web account. For each new web counterpart, compare its results with the local implementation on the same inputs, accounting for source and observation time. Reuse the existing readers and comparison logic wherever the inputs agree.

The release review records the M25 baseline revision, the checks performed, any outstanding live checks, and the local route for each capability still awaiting a web view.

## Starting work in a fresh session

Read the current M25 backlog and release handoff first. Use the final M25 tag for continuity checks once it exists. The planning checkout was at 1fa3401, while M25 was still in progress.

Start with a Forever character lookup by region, realm and name. Check what Blizzard actually returns for gear, talents, portraits and item images. Record timestamps, missing fields and the player experience when no profile is available. Use the existing profile client and slot comparison in `lab/core/src/wowlab_core/bnet.py` and `geardiff.py` as references. The first browser acceptance check is for a friend to open both a latest-profile link and a dated build link without installing wowlab.

Then resolve the data gaps for the next workflows. The QuestieDB reader provides reference locations. Verify how to capture the character's active quests and progress. For open-world encounters, measure the delay between a fight and a readable combat-log event on Forever. Check `worldpvp.py` and `live.py` for the existing readers. Label opponent gear with its observation time. For coaching, begin with a specific finding such as a missing spell binding or a broken macro, show its evidence, and let the player choose an action.

Open design decisions include how a player claims and publishes a character, which fields each link exposes, how a player withdraws a profile or snapshot, and how optional local sync works. Record these in a proposed ADR against the current local-only architecture before implementing hosted transfers. The release sequence and preservation requirements above are settled.

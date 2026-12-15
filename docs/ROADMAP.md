# Roadmap: what is left, why, and what is yours

This page is for the owner. `docs/BACKLOG.md` is the agents' spec, with acceptance criteria, dependencies and review rules for each ticket. This page says what each piece is for, what it lets a player do once it lands, how big it is, and where you need to act or decide.

**How it stays current.** The conductor ticks a box here in the same batched `docs(backlog)` PR that ticks the ticket in `BACKLOG.md`, once that ticket's PR has merged. A box is never ticked for work that is only "built" or "in review". Subagents cannot edit this file's owner sections. When a ticket is filed, closed unbuilt or re-scoped, the same PR updates this page.

**Sizes** are for one agent and include reviews and CI. CI's full suite alone takes 60 to 85 minutes per push.
- **XS:** an hour or two.
- **S:** half a day.
- **M:** about a day.
- **L:** several days.

*Last updated 2026-12-15, to match `main` at `a6a4bfd7` (through #931), the milestone M27 amendments of ADR-0050 and the owner's acceptance of every recommendation in section 4. The exact state of work in flight at the end of 2026-12-14 is in [`docs/handoffs/M26-handoff-2026-12-14.md`](handoffs/M26-handoff-2026-12-14.md).*

---

## 1. Where we are

**The goal (ADR-0050).** wowlab becomes a battleground companion for Forever. You play a battleground, a recap appears on the site within about a minute, and over time the site shows your history, your readiness for your bracket, and what to change. Changes to the game are still made only on your own machine, through `guard`, and only after you confirm them.

**What works today:**
- **On your machine:**
  - `wowlab recap` reads your combat log and lists your real battlegrounds;
  - `wowlab sync` can build and send match summaries;
  - the Python app and CLI do everything they did in v0.6.
- **On the site, with demo data:** https://wowlab-peach.vercel.app is built to show these pages (section 3B has the full list):
  - My matches, the recap share card, bracket readiness and character lookup;
  - the roster, and the character page with its Today, Keybinds, Practice, State, Talents, Looks, Opponents and 3D views;
  - Addons (with share strings and the sv merge form), Backups, Economy, Live, Sync and setup;
  - Explorer, Look up items and spells, and the Commands page.
- **Sign-in and the login code:** Battle.net sign-in (M26-09) and the login code button on `/me` (M26-35) are merged. A signed-in player's pages read their own rows.
- **Apply on my PC and read requests:** the plan queue is merged, with plan kinds for wowlab's data folder and for the install. So are read requests, which the site asks and your PC answers once you turn them on locally.
- **Sync:** report sync, a bound on stored matches and a rate limit are merged.
- **Hosted database:** the Supabase project `bg-companion` had the init, final-update and realtime migrations applied. Whether the later migrations (plans, sign-in claims, report kinds, sync bounds, plan kinds, requests) are applied there is not recorded in the repository.

**What does not work yet, and why:**
- **Your real data on the site.** The sign-in code is merged, but it needs **your registered Blizzard client** to run for real: sync needs a login code, and a login code needs you signed in. That is still the single biggest blocker.
- **Real character lookups.** They need `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` set in Vercel.
- **Apply on my PC.** It is built, but its buttons only show to a signed-in player, so they also wait on your Blizzard client.
- **The background companion** (M26-30), so every sync is still a command you run.
- **Your own art, and the crew pages** (section 3B, planned).

---

## 2. Your list

In order of what each one unlocks.

- [ ] **Register the Battle.net client and give the conductor the redirect details.** The sign-in code is merged and needs this to run live. It unlocks real sync, your matches on the site and Apply on my PC. Everything in section 3A waits on this.
- [ ] **Set `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` in Vercel.** This unlocks real character lookups, and M26-23, which records one real reply so the lookup is tested on real data.
- [ ] **Pick the site's name, then do the renames:** the GitHub repo, the Supabase project and the Vercel project. The name may contain neither "WoW" nor "Warcraft" (Blizzard's API terms). A domain is optional.
- [ ] **Read and approve the README draft** on branch `m25/51-readme`.
- [ ] **Publish v0.7.0.** The branch is `m25/release-v0.7.0`.
  1. Run the live L1 sweep with WoW closed.
  2. Tag and push.
  3. Approve the release and PyPI jobs.
- [ ] **Run `wowlab addon install lab` once** after updating, with WoW closed.
- [ ] **Make "Web: lint, typecheck, tests" a required check** in `.github/rulesets/main.json`, then run `scripts/bootstrap-github.sh`. It now reports on every PR (#888).
- [ ] **Finish the in-game session, M25-O1** (`docs/handoffs/M25-O1.md`). Two battlegrounds are already done. This unlocks M26-17, M25-53 and M25-67.

---

## 3. The work left

### A. Make the loop real: your own matches on the site

**Why:** this is the whole product. Until it works end to end, the site only shows demo data. Once it does, you play a battleground and your recap is on the site, live, without copying anything.

| | Ticket | What it gives you | Size | State |
|---|---|---|---|---|
| [x] | M26-05 | The sync packet and the database, with row-level security on every table | M | merged #870 |
| [x] | M26-06 | `wowlab recap`: finds each battleground in your combat log | M | merged #881 |
| [x] | M26-07 | `wowlab sync`: opt in once, see what will be sent, then send it | M | merged #890 |
| [x] | M26-08 | Recaps appear live on My matches, plus a share card | M | merged #884 |
| [x] | M26-09 | Battle.net sign-in, claim your characters, de-link and delete | M | merged #913; running it for real needs your registered Blizzard client |
| [x] | M26-35 | A login code button on `/me`, for `wowlab sync login` | S | merged #925 |
| [x] | M26-11 | Report sync: your gear, binds, addons and other reports, private to you on the site | M | merged #894 |
| [x] | M26-28 | A per-player bound on stored matches, and a rate limit that still allows a first sync's backlog | S | merged #911 |
| [x] | M26-25 | A per-player cap of 50 characters on match sync | XS | merged #897, applied to Supabase |
| [x] | M26-29 | Windows CI green again, a prerequisite for the companion | M | merged #914 |
| [ ] | **M26-30** | **The background companion:** a tray app that tails the combat log and syncs after each match | L | not started; M26-29 is merged |
| [ ] | M26-17 | The addon saves your own scoreboard row and level per match, so recaps show honor and level | S | waits on M25-O1 |

**Why the companion matters:** today, sync is a command you run. The companion, a small tray app that is Windows first, tails the combat log and syncs after each match, so you never type `wowlab sync`. **It is the go/no-go piece:** a recap within about 60 s. The Windows CI run has been red since 2026-11-20, and the companion is Windows first, so M26-29 came before it.

### B. The site takes over the app (parity, milestone M27)

**Why:** you asked for the web app to be on par with the Python app (ADR-0050 amendment of 2026-12-14). Later that day you widened it to everything, 3D included ("Everything, 3D too"). No area of the app is dropped any more. `wowlab ui` stays frozen at its last release and gets fixes only. The site takes over each of its views, except what has to run on your computer.

**The rules that did not move (ADR-0050 and its amendments):**
- The site never writes to your machine and never reads an install. A change becomes a plan (Apply on my PC) or a proposal file. Your PC fetches it with an outgoing request, shows it, asks you, and applies it through `guard` with the client closed, a snapshot first and undo.
- Extracted game assets are never served from the site. It uses Blizzard's render URLs.
- 3D works only on files you open in your own browser. They are never uploaded, stored or sent.
- Art: the repository carries only your three self-added pictures (`web/public/art/`). Your own uploads would be private to you. No game-extracted or SteamGridDB art is stored or served.
- Anything that runs a program (simc) stays on your PC. The site links to WoWSims.
- Read requests: the site may ask your PC for an allowlisted read. They are off until you turn them on locally, they write nothing, and the answer is redacted and private to you.
- The crew book may be synced under its own opt-in `crew` scope, ratings and notes included, private to you. No other player's name appears on a public page or card.
- Parsers stay in Python. The site reads only the versioned summaries your PC sends.

**Merged on `main`** (as of 2026-12-15, `a6a4bfd7`). A page without synced data says "not synced yet" and shows the local command.

| | Ticket | What | Size | State |
|---|---|---|---|---|
| [x] | M26-04 | Scaffold, landing page, recap page, My matches, Privacy | L | merged #871 |
| [x] | M26-12 | Character page: gear, talents, twink gaps | M | merged #873 |
| [x] | M26-13 | Keybinds and macros | M | merged #883 |
| [x] | M26-14 | Addons | M | merged #874 |
| [x] | M26-15 | Practice, Economy, State, Backups | M | merged #882 |
| [x] | M26-10 | Bracket readiness, and character lookup | M | merged #885 |
| [x] | M26-22 | Readiness for a looked-up character | M | merged #892 |
| [x] | M26-16 | **Apply on my PC:** the plan queue, and `wowlab sync apply` on your PC | M | merged #895 |
| [x] | M26-19 | Copy commands in PowerShell form, with a switch | S | merged #893 |
| [x] | M26-26 | `char twink` works from cached tables | S | merged #917 |
| [x] | M26-24 | `char show` syncs for characters wearing crafted gear | S | merged #915 |
| [x] | M27-02 | The shell: nav (Characters, Keybinds, Addons, Backups, Live, Advanced), the app's look, report loader, slots | M | merged #925 |
| [x] | M27-03 | The remaining synced report kinds, and the CLI schema | L | merged #921 |
| [x] | M27-04 | My characters: the roster home | M | merged #925 |
| [x] | M27-07 | The opponent book (private) | M | merged #925 |
| [x] | M27-08 | The 3D viewer, from files you open in your browser | M | merged #925 |
| [x] | M27-09 | Character Today: note, links, kept characters, Blizzard compare | M | merged #925 |
| [x] | M27-10 | Plan kinds that write only wowlab's data folder | L | merged #924 |
| [x] | M27-11 to M27-16 | Live; Practice (segments, compare, keep, goals); Sims and the assistant; copy another character's keys; the Sync and setup page; Economy parity | S to M | merged #925 |
| [x] | M27-17 | Talent planner | L | merged #930 |
| [x] | M27-18 | Plan kinds that change the install | L | merged #926 |
| [x] | M27-19 | Addons actions, and the sv merge form | M | merged #929 |
| [x] | M27-20 | Backups actions | M | merged #929 |
| [x] | M27-21 | Looks | M | merged #930 |
| [x] | M27-22 | Commands page | M | merged #925 |
| [x] | M27-23 | Read requests: the site asks, your PC answers | L | merged #927 |
| [x] | M27-24, M27-25, M27-26 | Explorer and Gaps; look up items and spells; share strings | M + S + M | merged #931 |
| [ ] | M26-27 | Apply on my PC buttons go live with sign-in | XS | its session wiring merged with M27-30; the ticket is not ticked yet |
| [x] | M27-30 | Signed-in players see their own data; recent recaps are polled every 20 s (the poll amendment of 2026-12-15 is still Proposed) | M | merged #925 |

**Still planned, not on `main`:**

| | Ticket | What | Size | Note |
|---|---|---|---|---|
| [ ] | M27-05, M27-06, M27-31 | Your own art: the schema, the upload and pin pages, and deleting art files with the account | S + M + S | only the three pictures in the repository exist today |
| [ ] | M27-27 | Crew sync: the opt-in `crew` scope and its plan kinds | L | after M25-65; security review |
| [ ] | M27-28 | Crew pages (`/crew` is a placeholder today) | M | after M27-27 |
| [ ] | M27-29 | Parity ledger and the M27 review | S | last |
| [ ] | M26-23 | A real recorded Blizzard reply for the lookup tests | S | waits on your Blizzard keys |

**Known limit:** lookup readiness covers only an Undead warlock at levels 19 and 29, because the repo holds only cut-down item tables. Covering every class needs a full recording of five game tables (about 6 MB). That is M26-31, filed for before the public announcement.

### C. What makes players stay

These are not ticketed. They come from ADR-0050's 90-day plan, `docs/handoffs/M26-web-companion.md`.

- [ ] **The private opponent book on the site, and the in-game tooltip** (M; ADR-0050 decision 10). Your record against each opponent, visible only to you, and shown on their tooltip in game. The tooltip is written by the companion through `guard`.
- [ ] **The lab-addon on CurseForge and Wago** (S, plus your account work). It gets players to the companion through the addon.
- [ ] **The coach** (L). It finds problems in your matches and gear, with evidence, adds an optional short AI summary under a spending cap, and turns each finding into a plan you can Apply on my PC.
- [ ] **One cookieless page counter** (S). The only analytics ADR-0050 allows, so the day-45 and day-90 numbers can be measured.

### D. M25 leftovers that still make sense

| | Ticket | What | Size | Note |
|---|---|---|---|---|
| [ ] | M25-O1 | Your in-game session | S | yours, partly done |
| [ ] | M25-51 | README | S | draft ready, waits on your approval |
| [ ] | M25-32 | M25 wave review | S | after O1 and the README |
| [x] | M25-62T, M25-62 | `guard` removes a folder that an addon update emptied (graders first) | S + S | merged #916, #920 |
| [ ] | M25-65 | Read the crew database read-only | S | small safety fix |
| [ ] | M25-53, M25-67 | Addon records race and sex by name, spellbook tab names and rested XP | S + S | wait on M25-O1 |
| [ ] | M25-55 | Crash reports linked to addons | S | only if you capture a crash that names addons |
| [ ] | M25-49, M25-50 | Addon updates from Wago and CurseForge | S + S | need your API keys for each site |
| [ ] | M25-60, M25-61 | One proposal builder; one OAuth token per portrait run | S + S | cleanups |
| [ ] | M25-70 | `wowlab state apply` | M | fits Apply on my PC well |
| [ ] | M25-26 | Patch an addon from an error, as an Apply on my PC plan | M | re-targeted to the site 2026-12-14 |
| [ ] | M25-34 | How often a macro or key fails, shown on the Keybinds page | M | re-targeted to the site 2026-12-14 |
| [ ] | M25-58 | Item slot types, enchant and gem names on the character page | S | re-targeted to the site 2026-12-14 |
| [ ] | M22-13 | The coach, on the site (section 3C) | L | re-targeted to the site 2026-12-14 |
| [ ] | M22-19 | Read and compare addon share strings | M | still open; your call |

---

## 4. Decisions waiting for you

1. **Decided 2026-12-14 ("Do as recommended"):** the old `wowlab ui` tickets.
   - **Closed, not built:**
     - M25-57: map art comes from game assets, and the site never stores or serves game-extracted art;
     - M22-17: simc is dropped (a later amendment keeps simc on your PC and links the site to WoWSims);
     - M25-56 and M25-68: they belong to the frozen UI.
   - **Re-targeted to the site:**
     - M22-13 becomes the site's coach (section 3C);
     - M25-26: an addon patch becomes an Apply on my PC plan, with its own security review;
     - M25-34: the macro failure log shows on the Keybinds page;
     - M25-58: item names show on the character page.
   - **Still open, undecided:** M22-19, share strings. It is a CLI reader as much as a UI feature, so it can stay as is.
2. **Decided 2026-12-14:** M16-32, M16-33, M16-46 and M16-47 are closed. The README (M25-51) and ADR-0050's announcement replace them. The older owner checks (M19-07, M20-06, M21-O2, M22-O1 and M24-O1) close when M25-O1 does.
3. **Decided 2026-12-14 ("I accept all of your recommendations"):** sign-in (M26-09) comes first, as soon as your Blizzard client exists, and the companion right after.
   - Sign-in can't start until then, so the Windows CI fix (M26-29) starts now.
   - The companion itself (M26-30) follows it, built and tested against the local tools without needing the live site.
4. **Decided 2026-12-14:** lookup readiness for every class (M26-31) is filed, and runs before the public announcement, not now.
5. **Decided 2026-12-14:** no announcement until the loop in section 3A works end to end, including the companion.
6. **Decided 2026-12-14:** M22-19, share strings, stays open as it is.

---

## 5. How we will know it works

From `docs/handoffs/M26-web-companion.md`.

| Measure | Day 45 | Day 90 |
|---|---|---|
| Installs that sync a first match within 24 h | ≥ 60% | ≥ 70% |
| Weekly active syncing players | ≥ 15 | ≥ 100 |
| Matches synced per active player per week | ≥ 10 | ≥ 15 |
| Still syncing after 4 weeks | — | ≥ 40% |
| Share links opened by others, per week | ≥ 20 | ≥ 300 |
| Lab-addon downloads | — | ≥ 2,000 |

**Go/no-go:** a provisional recap within about 60 s of the scoreboard, and the final one within about 5 minutes. The first spike met this on macOS. Windows, arenas and world PvP are still to measure.

---

## 6. Rough effort to a working loop

- **Already merged:** sign-in and the login code, report sync, Apply on my PC, the sync bounds, Windows CI, and the M27 pages and sync kinds of section 3B.
- **Once your Blizzard client exists:** the site can show your real matches. No further agent work is needed for that.
- **The companion (M26-30):** about 4 to 6 agent-days. Its prerequisite, M26-29, is merged.
- **Planned in M27:** art (M27-05, M27-06, M27-31), crew sync and pages (M27-27, M27-28), and the review (M27-29).
- **Smaller ready tickets** that can run any time: M25-65, about 1 agent-day.
- **Section 3C** (opponent book, addon listing, coach, counter): about 5 to 8 agent-days.

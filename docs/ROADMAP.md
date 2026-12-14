# Roadmap: what is left, why, and what is yours

This page is for the owner. `docs/BACKLOG.md` is the agents' spec, with acceptance criteria, dependencies and review rules for each ticket. This page says what each piece is for, what it lets a player do once it lands, how big it is, and where you need to act or decide.

**How it stays current.** The conductor ticks a box here in the same batched `docs(backlog)` PR that ticks the ticket in `BACKLOG.md`, once that ticket's PR has merged. A box is never ticked for work that is only "built" or "in review". Subagents cannot edit this file's owner sections. When a ticket is filed, closed unbuilt or re-scoped, the same PR updates this page.

**Sizes** are for one agent and include reviews and CI. CI's full suite alone takes 60 to 85 minutes per push.
- **XS:** an hour or two.
- **S:** half a day.
- **M:** about a day.
- **L:** several days.

*Last updated 2026-12-14, after #893 and #897, and the owner's acceptance of every recommendation in section 4. The exact state of work in flight at the end of 2026-12-14 is in [`docs/handoffs/M26-handoff-2026-12-14.md`](handoffs/M26-handoff-2026-12-14.md).*

---

## 1. Where we are

**The goal (ADR-0050).** wowlab becomes a battleground companion for Forever. You play a battleground, a recap appears on the site within about a minute, and over time the site shows your history, your readiness for your bracket, and what to change. Changes to the game are still made only on your own machine, through `guard`, and only after you confirm them.

**What works today:**
- **On your machine:**
  - `wowlab recap` reads your combat log and lists your real battlegrounds;
  - `wowlab sync` can build and send match summaries;
  - the Python app and CLI do everything they did in v0.6.
- **On the site, with demo data:** https://wowlab-peach.vercel.app shows these pages:
  - My matches, with live updates;
  - the recap share card;
  - the character page;
  - Addons;
  - Keybinds and macros;
  - Practice, Economy, State and Backups;
  - bracket readiness;
  - character lookup.
- **Hosted database:** the Supabase project `bg-companion` has the init, final-update and realtime migrations applied.

**What does not work yet, and why:**
- **Your real data on the site.** Sync needs a login code, a login code needs you signed in on the site, and sign-in needs **Battle.net sign-in (M26-09)**, which needs **your Blizzard client**. That is the single biggest blocker.
- **Real character lookups.** They need `BLIZZARD_CLIENT_ID` and `BLIZZARD_CLIENT_SECRET` set in Vercel.
- **Apply on my PC.** It is built, but its buttons only show to a signed-in player, so they also wait on M26-09.

---

## 2. Your list

In order of what each one unlocks.

- [ ] **Register the Battle.net client and give the conductor the redirect details.** This unlocks M26-09, sign-in, and with it real sync, your matches on the site and Apply on my PC. Everything in section 3A waits on this.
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
| [ ] | **M26-09** | **Battle.net sign-in**, claim your characters, de-link and delete | M | **waits on your Blizzard client** |
| [ ] | M26-11 | Report sync: your gear, binds, addons and other reports, private to you on the site | M | PR #894, reviewed, in CI |
| [ ] | M26-28 | A per-player bound on stored matches, and a rate limit that still allows a first sync's backlog | S | filed; after M26-11 |
| [x] | M26-25 | A per-player cap of 50 characters on match sync | XS | merged #897, applied to Supabase |
| [ ] | M26-29 | Windows CI green again, a prerequisite for the companion | M | started 2026-12-14 |
| [ ] | M26-30 | **The background companion:** a tray app that tails the combat log and syncs after each match | L | after M26-29 |
| [ ] | M26-17 | The addon saves your own scoreboard row and level per match, so recaps show honor and level | S | waits on M25-O1 |

**Why the companion matters:** today, sync is a command you run. The companion, a small tray app that is Windows first, tails the combat log and syncs after each match, so you never type `wowlab sync`. **It is the go/no-go piece:** a recap within about 60 s. The Windows CI run has been red since 2026-11-20, and the companion is Windows first, so M26-29 comes before it.

### B. The site does what the local app does (parity)

**Why:** you asked for the web app to be on par with the Python app (ADR-0050 amendment of 2026-12-14). Each page here means one less reason to open `wowlab ui`, which is frozen at its last release.

| | Ticket | Page | Size | State |
|---|---|---|---|---|
| [x] | M26-04 | Scaffold, landing page, recap page, My matches, Privacy | L | merged #871 |
| [x] | M26-12 | Character page: gear, talents, twink gaps | M | merged #873 |
| [x] | M26-13 | Keybinds and macros | M | merged #883 |
| [x] | M26-14 | Addons | M | merged #874 |
| [x] | M26-15 | Practice, Economy, State, Backups | M | merged #882 |
| [x] | M26-10 | Bracket readiness, and character lookup | M | merged #885 |
| [x] | M26-22 | Readiness for a looked-up character | M | merged #892 |
| [ ] | M26-16 | **Apply on my PC:** press a button on the site; `wowlab sync apply` on your PC shows the change, asks you, and applies it through `guard` | M | PR #895, security-reviewed, in CI; buttons live after M26-09 (M26-27) |
| [x] | M26-19 | Copy commands in PowerShell form, with a switch | S | merged #893 |
| [ ] | M26-27 | Apply on my PC buttons go live with sign-in | XS | waits on M26-09 |
| [ ] | M26-26 | `char twink` works from cached tables, so the twink panel gets synced data | S | ready after M26-11 |
| [ ] | M26-24 | `char show` syncs for characters wearing crafted gear (yours does) | S | ready after M26-11 |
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
| [ ] | M25-62T, M25-62 | `guard` removes a folder that an addon update emptied (graders first) | S + S | load-bearing; safe to do any time |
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
     - M25-57: map art comes from game assets, which ADR-0050 drops;
     - M22-17: simc is dropped;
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

- **Already built and in CI:** M26-11 and M26-16. They merge over the next few hours, with no more agent work expected. M26-19 and M26-25 have merged.
- **Once your Blizzard client exists:** M26-09 and M26-27, about 1.5 agent-days. After that, the site shows your real matches.
- **The companion:** Windows green, then the tray app, about 4 to 6 agent-days.
- **Smaller ready tickets** that can run any time: M26-24, M26-26, M26-28, M25-62T/62 and M25-65, about 2 to 3 agent-days in parallel.
- **Section 3C** (opponent book, addon listing, coach, counter): about 5 to 8 agent-days.

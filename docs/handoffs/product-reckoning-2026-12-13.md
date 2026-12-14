# Product reckoning, 2026-12-13

An outside review the owner asked for: are we building what World of Warcraft: Forever players want, and what would the best Forever app be? Nothing was treated as fixed. Web research was done on 2026-12-13. Repository facts come from `main` at 36b5547a and from the branch `origin/docs/m26-adrs`.

Claims marked **[verify]** come from one source or a fan site, and should be checked before anything is built on them.

---

## 1. The verdict

**The market is real, the engine is good, and the product is still aimed at the wrong square.** The web direction is right in principle. As drafted, though, it starts with the most crowded and least defensible feature, a character lookup by name. It also keeps the one rule that would stop it from working: every upload is a manual CLI step, which most players will never take.

### The numbers

- **Forever is huge.** Blizzard reported 15.16 million characters created in its first two weeks, and its busiest weekly player count in 15 years ([PC Gamer](https://www.pcgamer.com/games/world-of-warcraft/wow-forever-is-huge-players-have-created-over-15-million-characters-so-far/), [Guided.news](https://guided.news/en/news/wow-forever-two-launch-records-no-player-numbers/), [Warcraft Tavern](https://www.warcrafttavern.com/forever/news/largest-weekly-player-count-in-15-years-wow-forever-by-the-numbers/)). No player count was published.
- **wowlab has almost no users.** About 13 weeks of work, 443 closed tickets and 841 commits produced roughly 146K lines of Python source and 269K lines of tests. Release assets were downloaded 9 to 37 times per release (v0.6.0: 3 wheel downloads), and the repository has 1 star. PyPI shows 22 downloads last week, most of them probably mirrors.
- **A single addon did far better.** ForeverGear, one upgrade-arrow addon on CurseForge, reached **13,295 downloads in 25 days** ([CurseForge](https://www.curseforge.com/wow/addons/forever-gear)).

The November review said "strong engine, wrong product shape" and pointed at distribution as the problem. That is still true, and the gap is now measured: Forever players install from CurseForge and open websites. They do not install Python CLIs.

### Keep

- **The combat-log reader (`combatlog`, `live`, `worldpvp`, `binds coach`, the match readers). This is the moat.** Forever does not let addons read the combat log: the Spy port says so, and Raid Ledger reads Blizzard's built-in meter instead ([Spy Forever](https://www.curseforge.com/wow/addons/spy-forever), [Raid Ledger](https://www.curseforge.com/wow/addons/raid-ledger)). `WoWCombatLog.txt` on disk is still written, and our launch-client fixture at 1.60.1.71037 has four-part names for every player. So only a program outside the game can produce per-match and per-opponent PvP history. No Forever product I found does this. Warcraft Logs' Forever support is unconfirmed.
- **`guard`, `luadata`, snapshots and undo.** Safe, reversible writes of bindings, macros and UI settings are the "apply" half of plan-then-apply, and nobody else offers it.
- **The lab-addon, narrowed** to what the API and the on-disk log don't give: bindings, action bars, macros, bags, and battleground scoreboard results.
- **`char twink` (the gap per slot), `macros check`, `talents decode`, `bnet`, `link_sites`.**

### Cut or freeze (stop spending tickets)

- **The asset pipeline: `casc`, `blp`, `m2`, glTF and the three.js viewer.** Blizzard's API media endpoint already provides renders, and timesaver.gg, outof.games and others show portraits. This is the most expensive code in the repository for the least user value, and the most exposed under the terms (asset extraction).
- **The customization sandbox (`looks`), `art` (SteamGridDB, uploaded art), `market`, `sv merge`, `names`, and `db2` as a user-facing command.** Keep `db2` and `filemap`/`explain` as internals. Auction prices are done better by outof.games and timesaver.gg ([outof.games](https://outof.games/realms/forever/character/eu/pram-schneider/wrapped/), [timesaver.gg](https://timesaver.gg/tools/wow-forever/sim)).
- **The crew book, as a product feature.** Keep the data model for the private opponent book (§3).
- **Talent planners.** At least ten Forever planners existed within two days of launch ([MeinMMO](https://mein-mmo.de/en/wow-forever-talent-planner-10-websites-in-comparison-by-currency-language-and-features,1595278/)). Link out; never build one.
- **Sims.** WoWSims Forever (MIT) and its front ends own this ([pkg.go.dev](https://pkg.go.dev/github.com/wowsims/forever), [timesaver.gg](https://timesaver.gg/tools/wow-forever/sim)). The `simc-forever` work of ADR-0048 should stop. Link out to WoWSims instead.
- **Process weight.** Six reviewer roles, multi-round fixes and 40-line ADRs per decision suit a load-bearing writer, but not a product search. Put full ceremony on `guard`, `luadata` and the sync endpoint's security, and make everything else lighter.

### The web direction

The web is right for three reasons: zero-install discovery, a second-monitor or phone companion, and share links that travel in Discord. It is wrong in three ways:

- **(a)** It leads with a lookup that at least four sites already do: outof.games (armory, leaderboards, Wrapped), timesaver.gg (lookup by name, a gear budget), ForeverTwinking's armory, and Raider.IO.
- **(b)** It makes uploading a manual CLI ritual.
- **(c)** It freezes the local UI before the web has the one thing worth visiting for.

Reorder it: the first web feature is the thing only wowlab can produce, the automatic match recap from the combat log, for the battleground and twink niche.

---

## 2. Who the users are and what they want

**Who plays Forever.** It is a level 1–60 game on the original continents with new zones, nine new dungeons, the Skyborne race, new race and class pairs, an account-wide Legacy system, and rulesets in place of realms (Normal, PvP, Roleplay, Roleplay PvP; Hardcore later). Names are first plus last, unique per region. Raids opened on December 9 ([Maxroll](https://maxroll.gg/wow-forever/news/wow-forever-launch-details), [wowforever.be](https://wowforever.be/forever/) [verify]). It is a modern client with Midnight-era addon restrictions: secret values, and no combat log for addons ([warcraft.wiki.gg](https://warcraft.wiki.gg/wiki/Secret_aspects)).

The players split into three groups:

1. **Levelers and returning players, the majority.** They want upgrades, routes and talents. That need is saturated by guide sites (Maxroll, Icy Veins, Mobalytics, Method, Wowhead) and addons (ForeverGear, Questie, leveling guides).
2. **Raiders at 60, since Dec 9.** They want meters and sims. Raid Ledger and WoWSims serve them, and Warcraft Logs is unclear.
3. **PvP players: battlegrounds, twinks, world PvP.** They are smaller in number but intense, organized and tool-hungry, and this is the owner's group.

**Evidence for the PvP and twink group:**

- **ForeverTwinking exists.** It has a gear planner with BiS by bracket (10, 19, 29, 39, 49, 59), guides, an item-finds leaderboard, forums, a Discord and a Discord bot. It had about 171 people online when fetched, and it is community funded at $0 of a $100/month goal ([forevertwinking.com](https://forevertwinking.com)).
- **Battleground addons are multiplying:** Forever BG (win math, timers; 792 downloads) ([CurseForge](https://www.curseforge.com/wow/addons/forever-bg)), and several Spy-style trackers rebuilt around nameplates because the combat log is closed ([Forever Simple Spy](https://www.curseforge.com/wow/addons/forever-simple-spy), [SpyNet Forever](https://www.curseforge.com/wow/addons/spynet-forever), [Argus Watch](https://www.curseforge.com/wow/addons/argus-watch)). Players want to know who is around them and who beat them, and addons can now only half do it.
- **PvP mechanics are argued over in public.** Reddit threads do the math on Alterac Valley efficiency ([PC Gamer](https://pcgamer.com/games/world-of-warcraft/wow-forever-min-maxers-are-upset-that-its-40-player-pvp-mode-now-actually-requires-pvp-to-win)). Forum feedback cites line of sight, caster-versus-melee balance and ruleset splits ([US forum](https://us.forums.blizzard.com/en/wow/t/forever-feedback-broken-line-of-sight-forced-pvp-and-dungeon-bugs/2424608), [EU forum](https://eu.forums.blizzard.com/en/wow/t/biggest-issues-with-forever-right-now-from-someone-who-actually-enjoys-the-game-it-is-built-upon/644750), [ruleset split](https://us.forums.blizzard.com/en/wow/t/wow-forever-feedback/2427582)). Data people want data.
- **Players paste their characters into tools in bulk.** timesaver.gg shows 35,632 characters checked by `/simc` paste in 30 days ([timesaver.gg stats](https://timesaver.gg/tools/wow-forever/upgrade-finder/stats)).

**What nobody fills for Forever (the gap):**

1. **Match history and recaps from the combat log.** Addons are blind to it, and no website has it without an uploader.
2. **A twink readiness view that joins what you wear (the API) to the bracket's BiS (ForeverTwinking) and where to get each piece.** ForeverTwinking has the lists, but I found no "your character against the list" view [verify against their armory].
3. **A private opponent record: "you fought them 4 times, 1–3".** Spy-likes see who is nearby, not outcomes.
4. **Applying a plan to the game safely:** binds, macros and UI profiles, with undo.

I could not reach the r/wowforever subreddit or Discord member counts from here. The owner should read the ForeverTwinking Discord directly before M26-03.

---

## 3. The best possible Forever app

**Positioning:** *"The battleground companion for Forever: every match you play, recapped automatically; your bracket gear gap; your rivals."* It is a website, plus a small companion that runs in the background, plus the in-game addon. It is built for x9 twinks and battleground regulars first, and widens only after it has retained them.

### The core loop

1. The player plays a battleground.
2. Within about 30 seconds of the match ending, a recap appears on the phone or second monitor, pushed by Supabase Realtime.
3. The recap shows:
   - their damage, healing, killing blows and deaths;
   - who killed them, with what, and when;
   - the result;
   - their running record against each opponent and each class.
4. It gives one finding with its evidence, for example: "you died three times with Death Coil off cooldown; it isn't on a key".
5. Each finding offers a fix (a bind or macro plan) the player applies with one click in the companion, with the client closed.
6. The player queues again.

### Killer features, in priority order

1. **Automatic match recaps and a match history.** Only an out-of-game log reader can do this on Forever, and wowlab already has the reader. The companion tails `WoWCombatLog.txt`, cuts it into matches, parses them locally, and uploads a summary of a few KB (never the raw log). The page is the recap card, plus a season view: win rate by battleground, by bracket and by class matchup.
   - Prerequisite: measure on Forever whether the log needs `/combatlog` each session or is auto-enabled, how long it takes to flush (the M26 handoff already asks), and whether battleground-wide events reach the log at range.
2. **The bracket gear gap ("twink readiness").** This is `char twink` brought to the web: equipped gear (from the API or the addon) against the bracket's BiS, a percentage, and per slot what is missing, where it comes from, and its required level or quest gate.
   - **Partner with ForeverTwinking rather than compete.** Link to their planner and lists, ask whether they will publish their BiS as data, and offer them the recap embed. Their site is unfunded; an ally with traffic is worth more than a clone.
3. **The opponent book, private by default.** Per opponent: fights, W–L, the last seen time, and a nemesis mark. It also surfaces in game as a tooltip line ("fought 4 times, 1–3"): the companion writes the data into the addon's SavedVariables through `guard` while the client is closed, and the addon shows it.
   - This is the owner's most specific ask, it is sticky, and nobody has it.
   - It stays private to the player. See §6 for why it must never be a public "kill list".
4. **A coach that names evidence, LLM-assisted.** Deterministic findings come first: an unbound defensive, a macro error from `macros check`, a missed interrupt window. An LLM (a small model such as Claude Haiku, only when the player asks, cached per match) turns a recap into three plain-language points and a practice plan. Players who want more can keep using lab-mcp (ADR-0049) with their own Claude Code. The coach never invents numbers: every sentence cites a log line or a field.
5. **Share cards.** Each recap and each readiness view has an Open Graph image, for example "Sandgraal, 29 Warlock: 87% BiS, 64% WSG win rate this week". This is the growth loop into the ForeverTwinking Discord and guild channels. Bracket leaderboards are opt-in only, with no scraping of non-users.

### Why people would install it or bookmark it

- The recap simply appears, and no other Forever tool can make one.
- The share card is worth posting.
- The tooltip in game makes the companion feel like part of the game.

### Tech that makes it exceptional rather than competent

- **Supabase Realtime** for live push to the second screen. The owner's "live companion" becomes a phone in a stand.
- **Local-first parsing.** The Python readers stay where the logs are, and only compact versioned JSON crosses the wire (types generated from Pydantic, as ADR-0051 says).
- **Vercel OG images (`@vercel/og`)** for the cards.
- **Small-model summarization on demand, plus the existing MCP server** for people who want a deep assistant.
- **No 3D.** Blizzard's render URLs are enough. Spend the effort on the recap.

---

## 4. Critique of the 2026-12-13 decisions

| # | Decision | Verdict | Why |
|---|---|---|---|
| ADR-0050 §1 | Public site, quiet, noindex | **Agree, with a date** | Quiet for 4–6 weeks while 10–20 invited twinks use it. Then announce in ForeverTwinking's Discord and the forums. "Quiet until the owner says" with no date is how v0.1–v0.6 reached 8 users. |
| §2 | Lookups first, no account | **Change: demote it** | It is a commodity (outof.games, timesaver.gg, ForeverTwinking's armory, Raider.IO). Keep it as a landing step ("enter your name, see your readiness, then connect the companion for recaps"), but don't make it M26-03's headline. The M26-01 API spike is still the right first ticket. |
| §3 | Battle.net only | **Agree** | It is the right identity, and Blizzard requires no password handling. [verify] whether `/profile/user/wow` lists Forever characters and under which namespace; if not, claiming falls back to the companion's proof (the account folder holds the character). |
| §4 | Publishing is manual each time | **Reverse** | It kills the core loop. Make it opt-in once per character, with scopes (match summaries, gear, binds) shown at setup, a "pause sync" switch, and a sync log the player can audit. Keep the full packet preview as an option. The trust comes from the scopes, the log and deletion, not from a click per upload. |
| §4 | Never the crew book; match rows name other players | **Change** | Opponent names in match rows should be **visible only to the uploader** by default. A public page listing "players I beat or lost to" becomes a harassment or KOS board, and EU character names are arguably personal data. Public pages show only the player's own figures and class-level aggregates. |
| §5 | Unlisted or private, deletion within a day | **Agree** | Blizzard's API terms also require deleting a player's data when they de-link, and a 30-day maximum cache for API data ([Blizzard Developer API Terms](https://www.blizzard.com/en-us/legal/a2989b50-5f16-43b1-abec-2ae17cc09dd6/blizzard-developer-api-terms-of-use)). Add both to the ADR. |
| §6 | The CLI is the uploader | **Change** | Most WoW players are on Windows; there is no Windows build, and `windows.yml` has been red since 2026-11-20. The uploader has to be a double-click **background companion** (PyInstaller per ADR-0038, Windows first, then the Mac app) that sits in the tray, tails the log and syncs. `wowlab sync` stays for power users. |
| §7 | The site never writes; the local tool applies plans | **Agree strongly** | This is the right split and the trust story. The companion can also apply a downloaded plan with one click, behind `guard`, only with the client closed. |
| §8 | Freeze the local UI | **Agree, with a change** | Freeze it now (fixes only), but don't retire views one by one under a heavy continuity process. Most views (looks, art, casc, market) should simply be dropped, not ported. Port only what the loop needs: recap, history, readiness, binds and macros, opponents. |
| §9 | No analytics | **Change** | You can't run §5 without measurement. Most metrics are database rows (syncers, matches, shares), so they need no script. Add one cookieless page-view counter (Vercel Web Analytics or a home-made counter) under a short ADR. |
| ADR-0051 | TypeScript and Next.js under `web/` | **Agree** | It is the best-supported stack for Vercel, Supabase and agents. Generating TypeScript types from Pydantic is the right guard against drift. Keep the stack minimal: no state library, no CSS framework beyond one. |
| Hosting | Vercel and Supabase | **Agree, with cost notes** | Vercel Hobby is for non-commercial use, which fits because Blizzard's terms ban premium tiers and donation prompts anyway. **Supabase free projects pause after a week of inactivity**, and a quiet launch will hit that: budget $25/month for Supabase Pro from the day of the first invite. Never store raw logs. |
| Name | "wowlab" as the site's name and URL | **Change** | Blizzard's API terms say its trademarks may not appear in an application's title or URL ([terms](https://www.blizzard.com/en-us/legal/a2989b50-5f16-43b1-abec-2ae17cc09dd6/blizzard-developer-api-terms-of-use)), and "WoW" is one. Pick a name for the public site without "WoW" or "Warcraft" before registering the Battle.net client and the domain. The repository and package can keep their name. |

---

## 5. A concrete first 90 days

**Days 0–14: prove the moat, fix the plumbing.**

- Ship the M25 release lean, and stop all non-loop M25 tickets.
- **Combat-log spike on Forever.** Over three or more battlegrounds and one world-PvP session, measure:
  - whether logging must be turned on each session;
  - the flush delay;
  - event coverage at range;
  - file size per hour;
  - whether match boundaries are detectable.
  - Go/no-go: a recap within 60 seconds of the match ending, for 3 of 3 matches.
- **M26-01 API spike,** including whether the Battle.net user character list returns Forever characters.
- **Windows:** get the Windows suite green and build a Windows companion that runs from a double-click.
- **Choose the site's name.**

**Days 15–45: the loop for 10–20 people.**

- Scaffold `web/`, with Battle.net sign-in.
- The companion's login and opt-in auto-sync of match summaries.
- The recap page, with Realtime push and the share card.
- Deletion and de-link.
- The owner invites twinks from ForeverTwinking's Discord and from guildsforever.

**Days 46–75: stickiness.**

- The readiness view: the bracket gap and its sources, with ForeverTwinking links (or their data, if they agree).
- The private opponent book, and the addon tooltip written through `guard`.
- The lab-addon published on CurseForge and Wago with standalone value (a battleground result log from the scoreboard, and the tooltip), pointing to the site. This is the distribution channel that demonstrably works on Forever.

**Days 76–90: coach and decide.**

- The coach: deterministic findings with evidence, an on-demand LLM summary, and a one-click plan to apply.
- Announce publicly if the numbers below hold.

**What to measure.** All of these except link opens are database rows. Link opens need the counter from §4.

| Metric | Day 45 | Day 90 |
|---|---|---|
| Companion installs that reach a first synced match within 24 h | ≥ 60% | ≥ 70% |
| Weekly active syncing players | ≥ 15 | ≥ 100 |
| Matches synced per active player per week | ≥ 10 | ≥ 15 |
| Syncing players still syncing after 4 weeks | — | ≥ 40% |
| Share links opened by someone other than the owner, per week | ≥ 20 | ≥ 300 |
| Lab-addon downloads on CurseForge | — | ≥ 2,000 |

**Kill or pivot rule:** if fewer than 20 weekly syncers remain 30 days after the public announcement, stop the web build. Then ship the addon alone, with the recap shown in game from the scoreboard, and keep the local tool for the owner.

---

## 6. Risks

### Blizzard's terms

- **Reading `WoWCombatLog.txt` and editing WTF files with the client closed are long-accepted practice.** Warcraft Logs is built on the first, and L7 already excludes anything riskier.
- **The API terms bind the site:**
  - a 36,000 calls/hour cap;
  - a **30-day maximum** cache;
  - delete a player's data on request or de-link;
  - **no premium features, no paid access, no donation prompts**;
  - attribute Blizzard as the data source;
  - **no trademark in the title or URL**;
  - a privacy policy is required;
  - not for under-13s ([terms](https://www.blizzard.com/en-us/legal/a2989b50-5f16-43b1-abec-2ae17cc09dd6/blizzard-developer-api-terms-of-use)).
  - So this is a hobby cost line forever. Don't plan on revenue.
- **Asset extraction (`casc`, models, textures) served from a public site is the riskiest thing in the repository.** Never serve extracted assets from the web; use Blizzard's render URLs.

### API coverage

- **Forever is undocumented by Blizzard.** The namespace `profile-forever-<region>` comes from forum threads, and the ruleset shape already differed from what was expected (DATA_SOURCES, 2026-11-30).
- **Profiles update only at logout, start at level 10, and media can 404 for hours.** timesaver.gg reports the same limits.
- **Any of this can change on a Forever patch.** Design every view to degrade to "not available from Blizzard" (ADR-0050 already does this).

### Other players' privacy

- **The combat log names everyone in range.** A public, searchable record of named opponents with win and loss counts invites harassment, and in the EU it is personal data processing.
- **Rule:** opponent names are private to the uploader; public output is aggregates and the player's own figures; no pages for non-users; deletion on request.
- **This is stricter than the owner's "no invented privacy limits" note.** That note was about the player's own local data and links, not a public service that holds strangers' records, so the stricter rule is justified.

### Cost

- Vercel Hobby: $0, non-commercial.
- Supabase: Pro at $25/month to avoid pausing. Storage stays small if only summaries are kept.
- LLM: on demand, small model, cached. Cap a monthly spend (for example $20) and show "coach busy" past it.

### Maintenance for a solo owner

This is the biggest risk. The owner would run two stacks, a companion app on two operating systems, an addon, and weekly Forever patches, with a review harness built for a load-bearing file writer.

- Cut the code in §1. That removes perhaps 30–40% of the surface.
- Put review ceremony on `guard`, `luadata` and sync security only.
- Hold one rule: **no ticket that is not in the core loop until the day-90 metrics are met.**

### Platform risk

- Blizzard closed the combat log to addons for Forever. It could restrict on-disk logging further, though that is unlikely while Warcraft Logs exists [verify Warcraft Logs' Forever support].
- If it does, the recap falls back to the addon's scoreboard data.

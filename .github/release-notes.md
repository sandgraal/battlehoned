<!--
  Release-notes template, filled by .github/workflows/release.yml through
  scripts/release_check.py. Placeholders are TAG, VERSION and
  INSTALL, each in double braces; any other name in double braces fails the
  release before it is published. GitHub appends the list of merged pull
  requests below this text. The "Changes to `--json` output" section is the
  list ADR-0031 asks a release to carry; player text carries no ticket or
  ADR ids.
-->
Battlehoned is a companion for your World of Warcraft install: it reads your game folder, explains it, and keeps it safe as you set it up. It only reads by default, and before any change to your game files it asks first, takes a snapshot, and `battlehoned undo` reverses it. On the site, a button you press is your yes.

*An unofficial tool: not affiliated with or endorsed by Blizzard Entertainment.*

## New in {{TAG}}

The companion, the small program behind the icon, repeats much less work.

- **It starts faster when nothing has changed.** It remembers what your reports were made from. If nothing has changed since it last sent them, it builds only the health check, and any report that did not get through last time, instead of every report of every character. After you have played, it builds them all as before. It also does so when it starts more than a week after they were last built.
- **It uses less of your processor while it waits.** With both match summaries and saved data switched on, it looks through the settings folder once per check, not twice.
- **Sync now always does the full work**, and so does `battlehoned sync`.

**If you have an earlier v0.8**, in this order:

1. Quit the companion (Quit on its icon, or Control-C in its terminal). Wait until the icon is gone. Versions before v0.8.3 can take a few minutes to stop, and do not show it.
2. Run `uv tool install --python 3.12 --upgrade "battlehoned[tray]"` (with pipx: `pipx upgrade battlehoned`).
3. Start the companion again. If it says "The companion is already running", the old one has not stopped yet: wait and try once more.

**If you are new**, install with `uv tool install --python 3.12 "battlehoned[tray]"`, then run `battlehoned setup`. It takes you through the rest.

## New in v0.8.3

Three fixes to the companion.

- **Quit answers at once.** The companion stops sooner, and until it has stopped its menu says "Quitting after this step". A change to your game files that has begun is always finished first, with its backup. Before, nothing showed that the click was heard, and the companion could go on for a minute or more.
- **Starting it again too early says why.** If the old one is still finishing after Quit, you are told so.
- **It uses much less of your processor while it waits.** It no longer works out again, every two seconds, what each of your settings files is.

## New in v0.8.2

Better gear advice, and an app that keeps the site up to date by itself.

**Your gear**

- **A weapon first.** With nothing in your main hand, `battlehoned char upgrades` puts a weapon you can wear now at the top of its next steps.
- **Both hands make sense together.** It weighs three choices: a two-handed weapon, a one-hander with a new off hand, and a one-hander with the off hand you have. The best one wins, and `--all` says beside the hands which choice counts and why.
- **No two of a one-of-a-kind item.** It no longer suggests the same unique item for both rings, both trinkets or both hands. Two of an item you can have twice is one step.
- **What to do when the source is unknown.** The step says so, and says when the item can be traded, so that you can try the auction house. This needs the QuestieDB addon, as before.
- **Worn greens "of the Bear" and the like are scored** from their random suffix when the public game data lacks the item and your level is known and not above the top level you compare for. The slot says so.
- **Better one-handers show.** Two-handed weapons no longer push them out of the list when your off hand cannot be scored.

**The companion and sync**

- **Talent data and names download by themselves.** The talent tree on the site needs them. If you have downloaded the item data before, they are now fetched too, from wago.tools: by the companion once the game is closed, and by `battlehoned sync` when you run it. The request holds the table and the game version, nothing about you.
- **The site updates right after a change.** When the companion has made a backup, an undo or another change you asked for on the site, it sends the new lists at once instead of after your next play session.
- **Item data is not forgotten.** If another version of the game was open when an update of the item data was due, it is fetched once every version is closed.

v0.8.0 was the first release under the name Battlehoned. If you come from v0.7.0, read the next part.

## If you used v0.7.0

The new name changes every folder and the command. Do this once, in order.

1. Quit the old companion and close the game.
2. Install this release: `uv tool install --python 3.12 "battlehoned[tray]"`. The `[tray]` part is what lets the companion start when you log in to your computer. The old `wowlab` command stays until you remove it.
3. Run `battlehoned move`. It shows what it will do and asks once. It copies your site login, crew book, snapshots and settings to Battlehoned's own folders and checks every copy. In every game version it finds, it writes the addon's records to the file the new addon reads, installs the new addon and removes the old one, through the write gate, so a snapshot is taken first and `battlehoned undo` puts it back. It replaces the old start-at-login entry. It leaves the old folders as they are, and running it again changes nothing more. Until you run it, the new addon starts with no records.
4. When all is well, remove the old program: `uv tool uninstall wowlab`. Keep the old data folder until you are sure, then delete it: it holds a copy of your site login. Do not press Remove next to this computer on the site for that. The copy and the new program share one login, so it would disconnect both.
5. Sign in once more on the site, which has a new address, battlehoned.com.

The old `wowlab` package on PyPI is no longer updated. New versions are `battlehoned`.

## What is in it

It reads an install and tells you what each file is (and says so when it does not know), keeps snapshots of your setup, and puts them back.

- **Find and explain:** `doctor` (finds the install; a first run says what battlehoned will do and offers a first snapshot), `install show`, `tree`, `explain` (what a file is, who writes it, whether it is safe to touch, with the snapshot facts and the commands that read it), `filemap gaps`.
- **Snapshots and undo:** `snap create`, `snap list`, `snap show`, `snap diff`, `snap restore`, `snap verify`, `snap gc`, `snap export` and `snap import`, `snap rm`, `undo`.
- **Settings, binds, macros, addons:** `cvar`, `binds`, `binds coach` (from your own combat log: spells cast often on awkward keys, cast with no bind, and binds never used; read-only), `macros list`, `macros check` and `macros fix`, `addons`, `addons check`, `share show`, `share diff` and `share save`, `addons scan`, `addons install`, `addons update`, `addons updates`, `addons enable` and `disable`, `addons pin`, `addons key`, `addons crashes`, `addons errors` and `addons usage`, `sv list`, `sv dump`, `sv merge`, `sv remove-orphans`, `addon install lab` and `addon remove lab` (the Battlehoned addon, which records your spellbook, action bars and bindings at logout or `/reload`).
- **Profiles and looks:** `profile save`, `apply`, `list`, `show`, `delete`; `looks import-char`, `options`, `races`, `compare`, `save`, `list`, `show`, `page`.
- **Talent plans:** `talents trees`, `talents tree`, `talents save`, `talents show`, `talents compare`, `talents import-char`, `talents decode` and `talents char`: the class talent trees from a build's tables, plans checked against them and kept in battlehoned's data folder, the game's talent loadout strings read, and a character's recorded talents on its tree; nothing reaches the game.
- **Characters and game data:** `char list`, `char show`, `char gear`, `char binds`, `char macros` and `char history`, `char kept`, `char upgrades` (your gear against the best for a battleground bracket), `char sim-export`, `char simc`, `char pvp`, `char spells`, `char note`, `char link` and `char model`, `char advise` and `char proposal` (a packet for the assistant you use, and a check of what it proposes), `lookup`, `casc stat` and `casc cat`, `db2 builds`, `db2 fetch`, `db2 head`, `names fetch`, `log tail`, `log practice`, `log practice-save`, `practice-trends` and `practice-goal`. `log practice` also lists your deaths, with what you cast and what you tried that did not go off in the fight before each; the site's Practice page also shows the spells on your bars that you did not use.
- **The players you meet:** `crew list`, `crew show`, `crew matches`, `crew sync`, `crew scan-log`, `crew forget`, `crew rate` and `crew note` (the crew book, which the Battlehoned addon keeps once you turn it on in game with `/battlehoned crew on`), `crew send` (writes your record against each player into the game through the write gate; the game reads it at next login), `crew prices`, `spy list` and `spy show` (what the Spy addon saved), `blizzard status`, `login`, `logout`, `fetch` and `show` (public profiles from Blizzard's API, with an API client of your own), `blizzard compare`, `live recap` (the latest match and your last save).
- **Compare gear:** `battlehoned blizzard compare YOURS THEIRS` sets one of your characters' gear beside another player's, slot by slot: item level where Blizzard gives one, stat, armor and weapon damage differences, and the slots where they out-gear you. It reads only what earlier fetches saved and asks Blizzard nothing, so it needs your own character's profile saved first (`battlehoned blizzard fetch`). Enchants, gems, on-use and equip effects and set bonuses are not counted.
- **The battleground companion:** `recap` (your battlegrounds and arenas from the combat log, in the terminal, nothing sent). `sync setup` takes the setup line the site shows you, asks in plain words and sends nothing until you say yes; `sync config`, `sync login` and `sync scopes` do its steps one at a time, and `sync logout` forgets this computer's device token; `sync` sends what you opted into, `sync pause` and `resume` stop and restart it, and `sync log` lists what was sent. `sync requests on` (off until you turn it on) makes each `sync` answer the reads you ask for on the site, so data leaves this computer that way too. `sync apply` applies the plans you queued on the site with **Apply on my PC** (an addon update or a snapshot restore, for example), through the write gate for anything in the game folder. `companion` watches the combat log, sends each match you opted into and applies those plans once the game is closed. `companion --tray` adds an icon in the menu bar or system tray (macOS and Windows; `uv tool install --python 3.12 "battlehoned[tray]"`), and `companion login on` starts it when you log in to your computer. Nothing is uploaded unless you opt in, and `sync --show` prints everything that would be sent first. `sync` and `companion` accept `--flavor` in any case.
- **Prices, your own Claude Code and your settings as a file:** `market sync` and `market history` (your auction-house price history, from the Auctionator addon); `mcp` (a local server your own Claude Code reads battlehoned's reports through, with account-level names replaced; what it reads goes to its model provider), with `mcp allow`, `deny` and `log`; `state import` and `state plan` (a character's settings kept as a file, and where the game now differs).
- **For bug reports:** `doctor --redact` prints output with no character, realm, account folder, BattleTag or home path in it; names it cannot find on its own, such as your guild's, go in `--redact-name`.

**Platforms.** macOS is tested by hand on the owner's install. Windows is supported and not yet run by a person on a real PC: CI runs the test suite on Windows every night, and the first Windows player is the first real check. Linux is untested: CI runs the test suite on Linux, but there is no native Linux client. See docs/INSTALL.md (Platforms) before relying on Linux.

**`--json`.** Every read command has a `--json` form backed by a Pydantic model named in its `--help` (`DoctorReport`, `ExplainReport`, `TreeReport`, `SnapListReport`, `SnapRmReport`, `RestoreReport`, `UndoReport`, `CVarListReport`, `CVarGetReport`, `CVarSetReport`, `BindsReport`, `BindsCoachReport`, `MacrosReport`, `MacrosCheckReport`, `MacrosFixReport`, `ProposalApplyReport`, `AddonsReport`, `AddonsCheckReport`, `AddonsStateReport`, `AddonInstallReport`, `AddonRemoveReport`, `SvListReport`, `SvDumpReport`, `SvMergeReport`, `SvRemoveOrphansReport`, `DiffReport`, `ProfileReport`, `ProfileListReport`, `ProfileApplyReport`, `ProfileDeleteReport`, `LookReport`, `LooksOptionsReport`, `LooksRacesReport`, `LooksCompareReport`, `LooksImportReport`, `LooksPageReport`, `CharListReport`, `CharSummaryReport`, `CharShowReport`, `CharGearReport`, `CharBindsReport`, `CharMacrosReport`, `CharHistoryReport`, `CharKeptReport`, `BuildsReport`, `FetchReport`, `HeadReport`, `NamesFetchReport`, `LogTailReport` (`LogTailLine` per line with `--follow`), `PracticeReport`, `PracticeSaveReport`, `PracticeGoalChangeReport` and `PracticeGoalListReport`, `PracticeTrendsReport`, `ShareShowReport`, `ShareDiffReport` and `ShareSaveReport`, `CascStatReport`, `CascCatReport`, `CharModelReport`, `CharSimExportReport`, `LookupReport`, `CharTwinkReport`, `CharLinkListReport`, `CharLinkChangeReport`, `CharNoteReport`, `CharNoteChangeReport`, `CrewReport`, `CrewShowReport`, `CrewSyncReport`, `CrewMatchesReport`, `CrewScanLogReport`, `CrewEditReport`, `CrewSendReport`, `CrewPricesReport`, `BlizzardStatusReport`, `BlizzardLoginReport`, `BlizzardLogoutReport` and `BlizzardProfileReport`, `BlizzardCompareReport`, `LiveRecapReport`, `RecapReport`, `SpyListReport`, `SpyShowReport`, `McpLogReport`, `CharAdviseReport`, `ProposalCheckReport`, `AddonsScanReport`, `AddonsUpdatesReport`, `AddonsKeySetReport` and `AddonsKeyRemoveReport`, `AddonsCrashesReport`, `AddonsErrorsReport` and `AddonsUsageReport`, `AddonsInstallReport`, `AddonsPinReport`, `TalentsTreesReport`, `TalentsTreeReport`, `TalentPlanReport`, `TalentsListReport`, `TalentsCompareReport` and `TalentsImportReport`, `TalentsDecodeReport`, `TalentsCharReport`, `TalentsSavedReport`, `LooksSavedReport`, `CharSimcReport`, `CharPvpReport`, `MarketSyncReport` and `MarketHistoryReport`, `StateImportReport` and `StatePlanReport`, `CharSpellsReport`, `SyncConfigReport`, `SyncLoginReport`, `SyncLogoutReport`, `SyncScopesReport`, `SyncPauseReport` and `SyncLogReport`, `SyncRequestsReport`, `InstallTreeReport`, `LooksListReport`, and the `GapReport`, `Install`, `Manifest` (`snap create` and `snap show`), `SnapCreateReport`, `VerifyReport`, `GcReport`, `ExportReport` and `ImportReport` models, which their help names as `gaps.GapReport`, `install.Install`, `snapshot.Manifest`, `snapshot.VerifyReport`, `snapshot.GcReport`, `snaparchive.ExportReport` and `snaparchive.ImportReport`). The generated command reference on the wiki lists each one.


## Install

There is no Mac app and no Windows app: install battlehoned from PyPI.

With [uv](https://docs.astral.sh/uv/) installed:

```
uv tool install --python 3.12 "battlehoned[tray]"
```

or, with [pipx](https://pipx.pypa.io/), `pipx install --python python3.12 "battlehoned[tray]"`. The `[tray]` part is the companion's icon. To install this release's wheel from GitHub instead, with its hash on the line:

```
{{INSTALL}}
```

Then run `battlehoned setup`, which takes you through the rest. To only look at your game folder first, run `battlehoned doctor`; it changes nothing.

## Check the download

The `#sha256=` at the end of the install line is the wheel's hash from `SHA256SUMS`, but `uv tool install` does not check it, and checking a file you downloaded says nothing about the copy `uv tool install <address>` downloads again. To install exactly the file you checked:

1. Download the wheel, the sdist and `SHA256SUMS` attached below into one empty folder, and open a terminal there.
2. Check them. Run `sha256sum -c SHA256SUMS` (on macOS, `shasum -a 256 -c SHA256SUMS`); each file has to print `OK`. On Windows, run `Get-FileHash -Algorithm SHA256 <file>` in PowerShell for each file and compare the hash with its line in `SHA256SUMS` (the case of the letters does not matter). Then check where the wheel was built: the wheel and the sdist each carry a signed build-provenance attestation. With the [GitHub CLI](https://cli.github.com/) run

   ```
   gh attestation verify battlehoned-{{VERSION}}-py3-none-any.whl --repo sandgraal/battlehoned --signer-workflow sandgraal/battlehoned/.github/workflows/release.yml --source-ref refs/tags/{{TAG}}
   ```

   It has to print `Verification succeeded!`; it fails if the file was changed or was built anywhere but battlehoned's release workflow from the tag {{TAG}}.
3. Install the file you checked: `uv tool install --python 3.12 ./battlehoned-{{VERSION}}-py3-none-any.whl`.

## Changes to `--json` output

Scripts that read `battlehoned … --json` depend on the models behind it. Each release lists here every model whose shape changed, what changed, and what a script reading it has to do.

Nothing changed since v0.8.2, in v0.8.3 or in this version.

From v0.8.1 to v0.8.2, in `CharTwinkReport`:

- **Fields added:** each candidate and worn item has `unique` (true when you can have or wear only one, and, on a candidate, for an item that binds to you and comes only from quests, as far as QuestieDB knows) and `limit_category` (0 for none; you can wear only a limited number of items that share one). A worn item has `from_suffix`, true when it was scored from its random suffix alone. Each entry of `sources` has `several_zones`; when it is true, `zone` is null.
- **Values changed:** an item you can have only one of is a candidate for one of two paired slots, not for both. `binds_on_pickup` is also true for quest items. A two-handed candidate comes last when your worn off hand cannot be scored.
- **Values changed on the main hand:** `gap` is null and `verdict` is `not_scored` when your worn off hand cannot be scored, no gain above 0 is known and a two-handed candidate is open. `candidates` can hold one more than `--top`, a one-hander after a list of only two-handers.
- **Words changed:** when no source is known, `source` is "Where it comes from is not known", or a sentence that says to try the auction house. It starts with "Not known:" only when QuestieDB was not read.
- **Null more often:** `required_level` of a worn item can be null although the item is scored, when `from_suffix` is true.

From v0.8.0 to v0.8.1:

- **Field added:** in `LookupReport`, each quest has `required_races`, QuestieDB's race mask; null or 0 when any race may take it.
- **Values changed:** `CharTwinkReport` (its shape is the same):
  - Candidates the character cannot get are left out, and quests and vendors it cannot use are not listed in `source`, `sources` or `source_counts`.
  - A candidate's `required_level` is the quest's level when only quests give it and that level is higher than the item's.
  - While an off hand is worn, a two-handed candidate's `score_gain` and `stat_changes` compare with the main hand and off hand together, and the main-hand candidates are listed by biggest gain. A slot's `gap` is its first candidate's gain.
  - `gap`, `score_gain` and `stat_changes` are null, and `verdict` is `not_scored`, on a trinket slot whose worn trinket scores nothing, and on the off hand while a two-handed weapon is worn.

From v0.7.0 to v0.8.0:

- **Renamed:** the `battlehoned` key of `DoctorReport` was `wowlab`. In `DoctorReport`, the value `battlehoned_change` of `now` on each entry of `paths_left` was `wowlab_change`. The `format` of a saved desired state is now `battlehoned-desired-state`; files with the old word are still read. A script that read the old names has to read the new ones.
- **Command renamed:** `char upgrades` compares a character's gear with the best for a bracket. New name; the old one is gone. Its model is still `CharTwinkReport`.
- **Fields added:** `CharGearReport` and `CharTwinkReport` `gear_kept` and `gear_gathered_at_ns`: when the Battlehoned addon kept the gear section from an earlier session, `gear_kept` is true and `gear_gathered_at_ns` is that section's own time in nanoseconds since the epoch; both are null otherwise. `CrewEditReport` `other_files` and `other_sha256`, for `crew forget`: the addon's saved files under its old name that also hold the players, and one SHA-256 over them as read and as they would be (`absent` when there is none). On `CharShowReport` and `CharListReport`, each `gathered` entry of `record` can carry `kept` and `build`, and the `combatlog` section of `record` can carry `bosses`, the boss fights the addon saw, oldest first (`id`, `name`, `difficulty`, `size`, `started_at`, `ended_at`, `success` and `killed`; each but `id` can be null).
- **Pin changed:** the `--expect` of `crew forget` has five parts, separated by colons: `target_sha256`, `written_sha256`, `backup_sha256`, `backup_written_sha256` and `other_sha256`. Copy them from the plan that `crew forget --json` prints. A pin of four parts from v0.7.0 is still accepted and means no file under the old name.
- **Values changed for a kept section:** the value describes the earlier session that gathered the section, not the file that kept it: `CharModelReport` `gear_as_of.saved_at` and `gear_as_of.client_build`; `TalentsCharReport` and `TalentsImportReport` `recorded_client_build`; `CharSimcReport` and `CharSimExportReport` `record_build`. A record with no kept section reads as before.
- The commands that were new in v0.8.0, `setup` and `move`, have no `--json` form.

## What it connects to

The network traffic is to wago.tools, for the game's public tables (and its list of game versions, for `db2 builds`, `doctor --check-builds`, or to explain a table it cannot find); only when you ask for a character's public profile with an API client of your own, to Blizzard's API; only when you ask about or install an addon release, to GitHub; and only when you run `battlehoned sync` (or the companion runs for you), to the companion site you set up. A download from wago.tools sends your game version; a profile request sends Blizzard your region, the game and the character's names. The picture addresses in battlehoned's reports (item icons, and a portrait for a player whose Blizzard profile you fetched) point at two sites only, Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com); battlehoned itself never requests them. Battlehoned itself uploads only through `battlehoned sync`, and only what you opted into. A link to another site opens in your browser only when you click it.

The full list is in [docs/NETWORK.md](https://github.com/sandgraal/battlehoned/blob/{{TAG}}/docs/NETWORK.md).

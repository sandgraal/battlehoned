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

This release is the first under the name Battlehoned. The project, its command, its folders and its addon were called wowlab up to v0.7.0.

**If you are new**

- **Install, then one command sets up the rest.** With [uv](https://docs.astral.sh/uv/) installed, run `uv tool install --python 3.12 "battlehoned[tray]"`, then `battlehoned setup`. It finds your game, adds the Battlehoned addon, connects this computer to the site with the line the site shows you, asks which characters to share, sends the first batch, and offers to start the companion now and when you log in to your computer. Each step runs only when it is needed, so you can run `battlehoned setup` again at any time and it goes on from where it stopped. Nothing about a character is sent without your yes, and the crew book is never part of it. The game has to be closed while the addon is added.
- **Sign in first.** Sign in on the site with Battle.net and your characters appear before you install anything. The site now leads with gear for your level, keybinds and macros, and backups.
- **A game folder in an unusual place is remembered.** Give it to `battlehoned setup` once with `--root`. It is kept in Battlehoned's own settings, never in the game, and every command and the companion use it afterwards.
- **One companion at a time.** A second one says the first is running and stops.
- **The companion sends everything you opted into.** After the game closes, it sends changed gear, talents, reports and the counts of your keybinds and macros, not only match summaries. Matches keep their timing. The crew book has its own yes. When it starts at login with no console, it writes what it would print to `companion.log` in Battlehoned's data folder.
- **Ten computers at most.** When ten computers are already connected, setup says so and tells you to press Remove next to one you no longer use, under Your computers on the site.
- **Windows is supported.** The test suite runs on Windows. Nobody has yet run Battlehoned on a real Windows PC, so the first Windows player is the first real check. Tell us what you find.

**In the game**

- **Boss fights are logged.** The addon keeps the combat log on in dungeons, raids and every other instance, and keeps a short list of boss fights. This has not yet been checked in a real dungeon. In the open world, the log still stays off in a raid group.
- **Crew notes in the tooltip are bright** and coloured by what they mean.
- **A settings page.** "Battlehoned" in the game's Options, AddOns list has four check boxes: crew notes, the automatic combat log, the list of addon errors, and example crew notes. The example notes show made-up crew lines when you hover a player, marked as an example, so you can see what the book will show.
- **A short login keeps your saved character.** If you logged out before the addon's first pass, about 15 seconds in, it used to replace your earlier full record with empty sections. It now keeps the last good record, with its original date, and `battlehoned char show` says which sections were kept and from when.
- **Kept gear shows its real date.** `battlehoned char gear`, `battlehoned char upgrades` and the site give the date the gear was recorded, not the date of the file that kept it.

**Commands**

- **`battlehoned char upgrades`** compares each slot of a character's gear with the best items for a battleground level bracket. New name; the old one is gone.
- **`battlehoned sync` builds its reports much faster.** On one Mac a dry run for five characters went from 196 seconds to about 70. What is sent is unchanged. The progress lines now interleave across characters, and `battlehoned addons scan` uses a few extra processes on a large addon folder.
- **`battlehoned snap restore` warns you** when the snapshot would put the addon back under its old name beside the new one, and says to run `battlehoned move` next.
- **`battlehoned companion --tray` names the right command** when the optional tray extra is missing: `uv tool install --python 3.12 "battlehoned[tray]"`.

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
uv tool install --python 3.12 battlehoned
```

or, with [pipx](https://pipx.pypa.io/), `pipx install --python python3.12 battlehoned`. To install this release's wheel from GitHub instead, with its hash on the line:

```
{{INSTALL}}
```

Then run `battlehoned --version` and `battlehoned doctor`.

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

Since v0.7.0:

- **Renamed:** the `battlehoned` key of `DoctorReport` was `wowlab`. In `DoctorReport`, the value `battlehoned_change` of `now` on each entry of `paths_left` was `wowlab_change`. The `format` of a saved desired state is now `battlehoned-desired-state`; files with the old word are still read. A script that read the old names has to read the new ones.
- **Command renamed:** `char upgrades` compares a character's gear with the best for a bracket. New name; the old one is gone. Its model is still `CharTwinkReport`.
- **Fields added:** `CharGearReport` and `CharTwinkReport` `gear_kept` and `gear_gathered_at_ns`: when the Battlehoned addon kept the gear section from an earlier session, `gear_kept` is true and `gear_gathered_at_ns` is that section's own time in nanoseconds since the epoch; both are null otherwise. `CrewEditReport` `other_files` and `other_sha256`, for `crew forget`: the addon's saved files under its old name that also hold the players, and one SHA-256 over them as read and as they would be (`absent` when there is none). On `CharShowReport` and `CharListReport`, each `gathered` entry of `record` can carry `kept` and `build`, and the `combatlog` section of `record` can carry `bosses`, the boss fights the addon saw, oldest first (`id`, `name`, `difficulty`, `size`, `started_at`, `ended_at`, `success` and `killed`; each but `id` can be null).
- **Pin changed:** the `--expect` of `crew forget` has five parts, separated by colons: `target_sha256`, `written_sha256`, `backup_sha256`, `backup_written_sha256` and `other_sha256`. Copy them from the plan that `crew forget --json` prints. A pin of four parts from v0.7.0 is still accepted and means no file under the old name.
- **Values changed for a kept section:** the value describes the earlier session that gathered the section, not the file that kept it: `CharModelReport` `gear_as_of.saved_at` and `gear_as_of.client_build`; `TalentsCharReport` and `TalentsImportReport` `recorded_client_build`; `CharSimcReport` and `CharSimExportReport` `record_build`. A record with no kept section reads as before.
- The commands that are new in this release, `setup` and `move`, have no `--json` form.

## What it connects to

The network traffic is to wago.tools, for the game's public tables (and its list of game versions, for `db2 builds`, `doctor --check-builds`, or to explain a table it cannot find); only when you ask for a character's public profile with an API client of your own, to Blizzard's API; only when you ask about or install an addon release, to GitHub; and only when you run `battlehoned sync` (or the companion runs for you), to the companion site you set up. A download from wago.tools sends your game version; a profile request sends Blizzard your region, the game and the character's names. The picture addresses in battlehoned's reports (item icons, and a portrait for a player whose Blizzard profile you fetched) point at two sites only, Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com); battlehoned itself never requests them. Battlehoned itself uploads only through `battlehoned sync`, and only what you opted into. A link to another site opens in your browser only when you click it.

The full list is in [docs/NETWORK.md](https://github.com/sandgraal/battlehoned/blob/{{TAG}}/docs/NETWORK.md).

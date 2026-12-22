<!--
  Release-notes template, filled by .github/workflows/release.yml through
  scripts/release_check.py. Placeholders are TAG, VERSION and
  INSTALL, each in double braces; any other name in double braces fails the
  release before it is published. GitHub appends the list of merged pull
  requests below this text. The "Changes to `--json` output" section is the
  list ADR-0031 asks a release to carry; player text carries no ticket or
  ADR ids.
-->
wowlab {{VERSION}} runs on your own machine against your own World of Warcraft install. It is read-only by default. Every command that changes files asks first and goes through one write gate; a snapshot is taken before the change, and `wowlab undo` reverses it. The network traffic is to wago.tools, for the game's public tables (and its list of game versions, for `db2 builds`, `doctor --check-builds`, or to explain a table it cannot find); only when you ask for a character's public profile with an API client of your own, to Blizzard's API; only when you ask about or install an addon release, to GitHub; and only when you run `wowlab sync` (or the companion runs for you), to the companion site you set up. A download from wago.tools sends your game version; a profile request sends Blizzard your region, the game and the character's names. The picture addresses in wowlab's reports (item icons, and a portrait for a player whose Blizzard profile you fetched) point at two sites only, Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com); wowlab itself never requests them. wowlab itself uploads only through `wowlab sync`, and only what you opted into. A link to another site opens in your browser only when you click it.

*An unofficial tool: not affiliated with or endorsed by Blizzard Entertainment.*

## New in {{TAG}}

- **A short login no longer blanks the saved character.** If you logged out before the lab-addon's first pass (about 15 seconds in), it used to replace the earlier full record with empty sections. It now keeps the last good record, with its original date, and `wowlab char show` says which sections were kept and from when. To get this, run `wowlab addon install lab` once with the game closed; until you do, the game keeps running the older addon.
- **`wowlab sync` builds its reports much faster.** On one Mac a dry run for five characters went from 196 seconds to about 70. What is sent is unchanged. The progress lines now interleave across characters, and `wowlab addons scan` uses a few extra processes on a large addon folder.
- **`wowlab companion --tray` names the right command** when the optional tray extra is missing: `uv tool install --python 3.12 "wowlab[tray]"`.
- **Kept gear shows its real date.** `wowlab char gear`, `wowlab char twink` and the site give the date the gear was recorded, not the date of the file that kept it.

## What is in it

It reads an install and tells you what each file is (and says so when it does not know), keeps snapshots of your setup, and puts them back.

- **Find and explain:** `doctor` (finds the install; a first run says what wowlab will do and offers a first snapshot), `install show`, `tree`, `explain` (what a file is, who writes it, whether it is safe to touch, with the snapshot facts and the commands that read it), `filemap gaps`.
- **Snapshots and undo:** `snap create`, `snap list`, `snap show`, `snap diff`, `snap restore`, `snap verify`, `snap gc`, `snap export` and `snap import`, `snap rm`, `undo`.
- **Settings, binds, macros, addons:** `cvar`, `binds`, `binds coach` (from your own combat log: spells cast often on awkward keys, cast with no bind, and binds never used; read-only), `macros list`, `macros check` and `macros fix`, `addons`, `addons check`, `share show`, `share diff` and `share save`, `addons scan`, `addons install`, `addons update`, `addons updates`, `addons enable` and `disable`, `addons pin`, `addons key`, `addons crashes`, `addons errors` and `addons usage`, `sv list`, `sv dump`, `sv merge`, `sv remove-orphans`, `addon install lab` and `addon remove lab` (the lab-addon, which records your spellbook, action bars and bindings at logout or `/reload`).
- **Profiles and looks:** `profile save`, `apply`, `list`, `show`, `delete`; `looks import-char`, `options`, `races`, `compare`, `save`, `list`, `show`, `page`.
- **Talent plans:** `talents trees`, `talents tree`, `talents save`, `talents show`, `talents compare`, `talents import-char`, `talents decode` and `talents char`: the class talent trees from a build's tables, plans checked against them and kept in wowlab's data folder, the game's talent loadout strings read, and a character's recorded talents on its tree; nothing reaches the game.
- **Characters and game data:** `char list`, `char show`, `char gear`, `char binds`, `char macros` and `char history`, `char kept`, `char twink` (your gear against the best for a battleground bracket), `char sim-export`, `char simc`, `char pvp`, `char spells`, `char note`, `char link` and `char model`, `char advise` and `char proposal` (a packet for the assistant you use, and a check of what it proposes), `lookup`, `casc stat` and `casc cat`, `db2 builds`, `db2 fetch`, `db2 head`, `names fetch`, `log tail`, `log practice`, `log practice-save`, `practice-trends` and `practice-goal`. `log practice` also lists your deaths, with what you cast and what you tried that did not go off in the fight before each; the site's Practice page also shows the spells on your bars that you did not use.
- **The players you meet:** `crew list`, `crew show`, `crew matches`, `crew sync`, `crew scan-log`, `crew forget`, `crew rate` and `crew note` (the crew book, which the lab-addon keeps once you turn it on in game with `/wowlab crew on`), `crew send` (writes your record against each player into the game through the write gate; the game reads it at next login), `crew prices`, `spy list` and `spy show` (what the Spy addon saved), `blizzard status`, `login`, `logout`, `fetch` and `show` (public profiles from Blizzard's API, with an API client of your own), `blizzard compare`, `live recap` (the latest match and your last save).
- **Compare gear:** `wowlab blizzard compare YOURS THEIRS` sets one of your characters' gear beside another player's, slot by slot: item level where Blizzard gives one, stat, armor and weapon damage differences, and the slots where they out-gear you. It reads only what earlier fetches saved and asks Blizzard nothing, so it needs your own character's profile saved first (`wowlab blizzard fetch`). Enchants, gems, on-use and equip effects and set bonuses are not counted.
- **The battleground companion:** `recap` (your battlegrounds and arenas from the combat log, in the terminal, nothing sent). `sync setup` takes the setup line the site shows you, asks in plain words and sends nothing until you say yes; `sync config`, `sync login` and `sync scopes` do its steps one at a time, and `sync logout` forgets this computer's device token; `sync` sends what you opted into, `sync pause` and `resume` stop and restart it, and `sync log` lists what was sent. `sync requests on` (off until you turn it on) makes each `sync` answer the reads you ask for on the site, so data leaves this computer that way too. `sync apply` applies the plans you queued on the site with **Apply on my PC** (an addon update or a snapshot restore, for example), through the write gate for anything in the game folder. `companion` watches the combat log, sends each match you opted into and applies those plans once the game is closed. `companion --tray` adds an icon in the menu bar or system tray (macOS and Windows; `uv tool install --python 3.12 "wowlab[tray]"`), and `companion login on` starts it when you log in to your computer. Nothing is uploaded unless you opt in, and `sync --show` prints everything that would be sent first. `sync` and `companion` accept `--flavor` in any case.
- **Prices, your own Claude Code and your settings as a file:** `market sync` and `market history` (your auction-house price history, from the Auctionator addon); `mcp` (a local server your own Claude Code reads wowlab's reports through, with account-level names replaced; what it reads goes to its model provider), with `mcp allow`, `deny` and `log`; `state import` and `state plan` (a character's settings kept as a file, and where the game now differs).
- **For bug reports:** `doctor --redact` prints output with no character, realm, account folder, BattleTag or home path in it; names it cannot find on its own, such as your guild's, go in `--redact-name`.

**Platforms.** macOS is tested by hand on the owner's install. Windows is not supported for now: the test suite does not run on Windows. Linux is untested: CI runs the test suite on Linux, but there is no native Linux client. See the README's platform table before relying on Linux.

**`--json`.** Every read command has a `--json` form backed by a Pydantic model named in its `--help` (`DoctorReport`, `ExplainReport`, `TreeReport`, `SnapListReport`, `SnapRmReport`, `RestoreReport`, `UndoReport`, `CVarListReport`, `CVarGetReport`, `CVarSetReport`, `BindsReport`, `BindsCoachReport`, `MacrosReport`, `MacrosCheckReport`, `MacrosFixReport`, `ProposalApplyReport`, `AddonsReport`, `AddonsCheckReport`, `AddonsStateReport`, `AddonInstallReport`, `AddonRemoveReport`, `SvListReport`, `SvDumpReport`, `SvMergeReport`, `SvRemoveOrphansReport`, `DiffReport`, `ProfileReport`, `ProfileListReport`, `ProfileApplyReport`, `ProfileDeleteReport`, `LookReport`, `LooksOptionsReport`, `LooksRacesReport`, `LooksCompareReport`, `LooksImportReport`, `LooksPageReport`, `CharListReport`, `CharSummaryReport`, `CharShowReport`, `CharGearReport`, `CharBindsReport`, `CharMacrosReport`, `CharHistoryReport`, `CharKeptReport`, `BuildsReport`, `FetchReport`, `HeadReport`, `NamesFetchReport`, `LogTailReport` (`LogTailLine` per line with `--follow`), `PracticeReport`, `PracticeSaveReport`, `PracticeGoalChangeReport` and `PracticeGoalListReport`, `PracticeTrendsReport`, `ShareShowReport`, `ShareDiffReport` and `ShareSaveReport`, `CascStatReport`, `CascCatReport`, `CharModelReport`, `CharSimExportReport`, `LookupReport`, `CharTwinkReport`, `CharLinkListReport`, `CharLinkChangeReport`, `CharNoteReport`, `CharNoteChangeReport`, `CrewReport`, `CrewShowReport`, `CrewSyncReport`, `CrewMatchesReport`, `CrewScanLogReport`, `CrewEditReport`, `CrewSendReport`, `CrewPricesReport`, `BlizzardStatusReport`, `BlizzardLoginReport`, `BlizzardLogoutReport` and `BlizzardProfileReport`, `BlizzardCompareReport`, `LiveRecapReport`, `RecapReport`, `SpyListReport`, `SpyShowReport`, `McpLogReport`, `CharAdviseReport`, `ProposalCheckReport`, `AddonsScanReport`, `AddonsUpdatesReport`, `AddonsKeySetReport` and `AddonsKeyRemoveReport`, `AddonsCrashesReport`, `AddonsErrorsReport` and `AddonsUsageReport`, `AddonsInstallReport`, `AddonsPinReport`, `TalentsTreesReport`, `TalentsTreeReport`, `TalentPlanReport`, `TalentsListReport`, `TalentsCompareReport` and `TalentsImportReport`, `TalentsDecodeReport`, `TalentsCharReport`, `TalentsSavedReport`, `LooksSavedReport`, `CharSimcReport`, `CharPvpReport`, `MarketSyncReport` and `MarketHistoryReport`, `StateImportReport` and `StatePlanReport`, `CharSpellsReport`, `SyncConfigReport`, `SyncLoginReport`, `SyncLogoutReport`, `SyncScopesReport`, `SyncPauseReport` and `SyncLogReport`, `SyncRequestsReport`, `InstallTreeReport`, `LooksListReport`, and the `GapReport`, `Install`, `Manifest` (`snap create` and `snap show`), `SnapCreateReport`, `VerifyReport`, `GcReport`, `ExportReport` and `ImportReport` models, which their help names as `gaps.GapReport`, `install.Install`, `snapshot.Manifest`, `snapshot.VerifyReport`, `snapshot.GcReport`, `snaparchive.ExportReport` and `snaparchive.ImportReport`). The generated command reference on the wiki lists each one.


## Install

There is no Mac app and no Windows app: install wowlab from PyPI.

With [uv](https://docs.astral.sh/uv/) installed:

```
uv tool install --python 3.12 wowlab
```

or, with [pipx](https://pipx.pypa.io/), `pipx install --python python3.12 wowlab`. To install this release's wheel from GitHub instead, with its hash on the line:

```
{{INSTALL}}
```

Then run `wowlab --version` and `wowlab doctor`.

## Check the download

The `#sha256=` at the end of the install line is the wheel's hash from `SHA256SUMS`, but `uv tool install` does not check it, and checking a file you downloaded says nothing about the copy `uv tool install <address>` downloads again. To install exactly the file you checked:

1. Download the wheel, the sdist and `SHA256SUMS` attached below into one empty folder, and open a terminal there.
2. Check them. Run `sha256sum -c SHA256SUMS` (on macOS, `shasum -a 256 -c SHA256SUMS`); each file has to print `OK`. On Windows, run `Get-FileHash -Algorithm SHA256 <file>` in PowerShell for each file and compare the hash with its line in `SHA256SUMS` (the case of the letters does not matter). Then check where the wheel was built: the wheel and the sdist each carry a signed build-provenance attestation. With the [GitHub CLI](https://cli.github.com/) run

   ```
   gh attestation verify wowlab-{{VERSION}}-py3-none-any.whl --repo sandgraal/wowlab --signer-workflow sandgraal/wowlab/.github/workflows/release.yml --source-ref refs/tags/{{TAG}}
   ```

   It has to print `Verification succeeded!`; it fails if the file was changed or was built anywhere but wowlab's release workflow from the tag {{TAG}}.
3. Install the file you checked: `uv tool install --python 3.12 ./wowlab-{{VERSION}}-py3-none-any.whl`.

## Changes to `--json` output

Scripts that read `wowlab … --json` depend on the models behind it. Each release lists here every model whose shape changed, what changed, and what a script reading it has to do.

Since v0.6.0:

- **Removed:** `wowlab art` and `wowlab ui`, and the art models with them. `DoctorReport` no longer has `art`, and `NamesFetchReport` no longer reports `art_tables` for each flavor. A script that read any of these has to stop.
- **Fields added:** `DoctorReport` `addon_keys`; `AddonsReport` `sizes`; `AddonsCheckReport` `first_names`; `BindsCoachReport` `duplicate_keys`, `layout_cannot_judge`, `modifier_overload` and `movement_conflicts`, and `fix` and `no_fix` on its findings; `MacrosCheckReport` `mouseover` and `suggestions`; `CharBindsReport` `bindings_in_use`; `CharGearReport` `today`; `CharShowReport` and `CharListReport` `errors` and `resources` on `record`; `CharMacrosReport` `on_no_bar` and `shared_on_no_bar` on a macro; `CharHistoryReport` `icons_absent`, `item_icons` and `texts`, and on a row `profession_changes`, `professions_not_compared`, `spec_changed_from`, `spec_changed_from_name`, `talents_changed` and `talents_not_compared`; `CharSummaryReport` `icon` on a profession; `CharModelReport` `facts_path`; `CharTwinkReport` `verdict` on a slot, `item_level` on the worn item, `score_gain` and `stat_changes` on a candidate; `CrewReport` `below_min_met`, `class_token`, `limit`, `matched`, `max_level`, `min_level`, `min_met`, `offset` and `seen_since`; `BlizzardProfileReport` `armor`, `dps`, `inventory_type` and `stats` on an item; `LiveRecapReport` `crew_book`, `crew_words`, `result_words` and `crew` on an opponent; `PracticeReport` `builds_words`, `comparison`, `deaths`, `deaths_left_out`, `goals`, `of_character`, `other`, `other_file`, `segments_cut`, `since` and `until`, `debuffs`, `log_patch` and `timeline` on a summary, and `drift`, `first_use`, `ready_from`, `ready_unused` and `ready_unused_share` on a cooldown. A script that ignores unknown keys needs no change.
- The models of commands that are new in v0.7.0 are new.

Since v0.7.0:

- **Fields added:** on `CharShowReport` and `CharListReport`, each `gathered` entry of `record` can carry `kept` and `build` (a section the lab-addon kept from an earlier session). A script that ignores unknown keys needs no change.
- **Values changed for a kept section:** the value now describes the earlier session that gathered the section, not the file that kept it: `CharModelReport` `gear_as_of.saved_at` and `gear_as_of.client_build`; `TalentsCharReport` and `TalentsImportReport` `recorded_client_build`; `CharSimcReport` and `CharSimExportReport` `record_build`. A record with no kept section reads as before.

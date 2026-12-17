<p align="center">
  <a href="https://github.com/sandgraal/wowlab/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sandgraal/wowlab/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Python 3.12" src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white">
  <img alt="Local only, uploads nothing" src="https://img.shields.io/badge/local--only-uploads%20nothing-2ea44f">
  <a href="https://github.com/sandgraal/wowlab/releases/tag/v0.6.0"><img alt="Current release, v0.6.0" src="https://img.shields.io/badge/release-v0.6.0-2ea44f"></a>
  <a href="LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

<h3 align="center">Every character you have played on this computer in one place, and a UI you can put back.</h3>

<p align="center">
  <a href="#-what-it-does">What it does</a> ·
  <a href="#-the-safety-promises">Safety promises</a> ·
  <a href="#-running-it-from-source">Run it from source</a> ·
  <a href="https://github.com/sandgraal/wowlab/wiki">The wiki</a> ·
  <a href="https://github.com/sandgraal/wowlab/wiki/Roadmap">What's next</a>
</p>

**wowlab** is a free companion for World of Warcraft that runs on your own computer. It reads your game folder, never the game itself.

🧙 **All your characters in one place.** 🆕 `wowlab char list --summary` lists every character you have played on this computer, in every game version you have installed, as of its last logout, with its level, race and class, item level, top professions and when you last played it; `wowlab char show` shows what the lab-addon recorded for one and `wowlab char gear` its gear, and `wowlab char history` shows what changed between your snapshots. Race, class and profession names come from the game's own tables, which wowlab downloads from wago.tools only when you ask: run `wowlab names fetch`, once for each game version. Until then races and professions show as numbers, and the class by its English name.

🛟 **A UI you can put back.** 🆕 `wowlab snap create` saves your settings, keybinds, macros, addons and their saved settings into wowlab's own folder, never your game folder, and `wowlab snap list` shows the backup of each game version. `wowlab snap restore` shows what putting one back would change before anything changes.

Take one before patch day or an addon update; afterwards, take another and `wowlab snap diff` shows what changed between them, and `wowlab snap restore` puts the files back. `wowlab undo` reverses wowlab's own last change. And:

- 📈 **Each character over time.** 🆕 `wowlab char history` reads your snapshots back, one row per snapshot you took: level, item level and spec, and the gear and currencies that changed.
- 🧩 **A patch-day check.** 🆕 `wowlab addons check` lists every addon against your game version: out of date, missing an addon it needs, and which characters have it turned on.
- ⚔️ **The players you meet.** 🆕 `wowlab crew list` lists the players you grouped with or fought, from the lab-addon's crew book (off until you turn it on in game with `/wowlab crew on`) and your combat logs: their record against you, your nemeses and rival teams, the matches you played, and links to their profiles. The lab-addon logs your battlegrounds and arenas, and the killing blows there and the fights Spy recorded count in your record too. Your record against a player also shows on their tooltip in game, once `wowlab crew send` has written it.
- 🎹 **A keybind coach.** `wowlab binds coach` reads your own combat log and shows the spells you cast most on awkward keys. It needs combat logging turned on in the game and the lab-addon's record of your action bars.

Level, class, gear and the rest appear once wowlab's small in-game addon has recorded them: run `wowlab addon install lab`, then log out or `/reload` once. Action bars and talents are kept on Blizzard's servers, not in your game folder, so a snapshot cannot put those back, and a bar button that holds a macro runs whichever macro is now at that place in your macro list.

> [!NOTE]
> The install lines below install v0.6.0, the current release. Everything marked 🆕 on this page is new since v0.1.0. There is no Mac app and no Windows app any more: install wowlab from PyPI, with the lines below. Windows is not supported for now. Updating? Run `wowlab addon install lab` once (game closed) for the new lab-addon. Installed v0.1.0 (`wowlab-core`)? Run `uv tool uninstall wowlab-core` first.

**📦 Install** (you need [uv](https://docs.astral.sh/uv/); it brings Python 3.12):

To try wowlab without installing it, this downloads it from PyPI, the Python package index, and runs its first check in the terminal:

<!-- not-run: from the network -->
```bash
uvx --python 3.12 wowlab doctor
```

To install it, so that `wowlab` works in any new terminal (`uv tool upgrade wowlab` updates it later; with [pipx](https://pipx.pypa.io/) instead of uv, `pipx install --python python3.12 wowlab`):

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 wowlab
```

Or install the release's own file from GitHub, named by its fingerprint:

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 https://github.com/sandgraal/wowlab/releases/download/v0.6.0/wowlab-0.6.0-py3-none-any.whl#sha256=09ac46f00fb1dd256d75bc8be6d5ed109df2dd54fe445b8e424bd00162148cb2
```

PyPI holds the same two files as the release, byte for byte. The `#sha256=` part is the download's fingerprint, the same as its line in the release's `SHA256SUMS`. `uv tool install` does not check it for you: [the install guide](docs/INSTALL.md) shows how to check the download and install that very file, how to compare PyPI's copy with the release, and what to do when your game is not in the usual place.

**⚔️ The first three commands:**

```bash
wowlab doctor        # finds your install; on a first run, says what wowlab will do and offers a first snapshot
wowlab char list     # every character you have played on this computer, in one place
wowlab snap create   # back up your setup before patch day or an addon update
```

**🛡️ What it will and will not do:**

- **Read-only by default.** Looking at your install never writes to it: no temp, cache or lock file.
- **Every command that changes files in your install asks first** (unless you pass `--yes`), refuses while the game is running, and goes through one write gate that takes a snapshot before it writes. `wowlab undo` reverses the change.
- **It never touches the game itself:** no game memory, no `Data/` or program files, no key presses. Addon data is read as data, never run.

<!-- network:begin -->
**What leaves your machine. Only `wowlab sync` uploads, and only what you opted into: these seven are wowlab's only network traffic, and no other command makes a request.**

- `wowlab doctor --check-builds` downloads the public list of game versions from wago.tools, a community-run public site of game data, and looks for your installed versions in it; nothing from your install is sent. Without `--check-builds`, `doctor` makes no network request.
- `wowlab db2` and `wowlab looks` download public game data from wago.tools: its list of game versions, and tables for one version at a time. A table request names that version: your installed one, or the one you give with `--build`. `wowlab names fetch` downloads the tables that name races, classes, specs and professions the same way, for each version you have installed, and only the ones not already downloaded. `wowlab char model` downloads the tables it needs for your installed version, once, and `wowlab char twink` the item tables it scores with and the item icon tables, once. `wowlab talents` downloads the talent tables for the version it reads, your installed one or the one you give with `--build`, once; `wowlab talents char` only with `--fetch`. `wowlab lookup --fetch` downloads the item and zone tables (ItemSparse and AreaTable) for your installed version, only the ones not already downloaded; without `--fetch`, `wowlab lookup` makes no network request. `wowlab db2 fetch` downloads the one table you name, only when you run it: the one the crew commands name when it is missing downloads the game's map table, and the one `wowlab log practice` names downloads the spell timing table; `wowlab talents char --fetch` downloads the talent tables, the ones `wowlab talents` reads; `wowlab char sim-export` downloads nothing, and names the talent table it reads for `wowlab db2 fetch`. Each of these requests sends the table's name and a build string, the number of the game version the table is for, and names the program asking: wowlab, its version and its project page.
- `wowlab blizzard fetch` asks Blizzard's own API for one character's public profile, gear, guild and portrait address, only when you run it. It asks only with the API client you created at develop.battle.net and gave to `wowlab blizzard login`: the request names your region, the game and the character's names; the client ID and secret go only to Blizzard's sign-in address; nothing else from your install is sent. Without an API client nothing is asked.
- The picture addresses in wowlab's reports, item icons on the gear and Twink rows, profession icons and a character's portrait, point at two sites only, and wowlab never opens them: whatever shows a report, such as the companion site's pages, loads them in your browser from Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com). An icon's request names the icon, the game's own name for it, so that site can tell which item or profession you are looking at; a portrait's request is the picture's path Blizzard's API gave for that character, so Blizzard can tell whose portrait you are looking at. A portrait is shown only for a player whose Blizzard profile you fetched. Like any page, each request carries your IP address and any cookies your browser keeps for that site. wowlab itself sends nothing to either site.
- `wowlab addons updates` asks GitHub's API (api.github.com) for the latest releases of the addons you name, or of every addon folder with a known GitHub repository with `--all`, only when you run it; never at start, on a timer or in the background. One request per repository, one at a time, at most 30 in a run, and a redirect is followed only to another GitHub address wowlab lists. Each request names the repository (its owner and name, which may come from the addon's TOC file or from an addon app's record) and the program asking, wowlab and its version, and carries your GitHub token when you kept one with `wowlab addons key set github`; the token goes to api.github.com only, is kept in wowlab's settings folder, readable by you only, and is never shown or logged. Like any request, each carries your IP address. Nothing else from your game folder is sent: no character, account or realm name, and no addon you did not ask about. `addons updates` downloads and installs nothing. `wowlab addons install` and `wowlab addons update` ask the same way for the release list (`addons install` for one repository, or not at all with `--file`; `addons update` for each addon you name, or every one with `--all`), then download the release's zip archive from GitHub (github.com, which sends it on from release-assets.githubusercontent.com; a redirect to any other address is refused), at most 200 MiB each, only when you run them, or when the companion applies a plan you queued on the site (below). The download carries no token and names the program asking, wowlab and its version. The archive is kept in wowlab's data folder, an archive kept already is not downloaded again when GitHub lists its SHA-256, and your game folder changes only after you confirm the plan.
- `wowlab sync` uploads to the companion site you name with `wowlab sync config` (its https address and its public key) or with the setup line you give `wowlab sync setup`, which names the site and asks before anything goes to it, and only there: no redirect is followed. `wowlab sync login` and `wowlab sync setup` send the one-time invite code the site gave you, once, and keep the device token the site answers with in wowlab's data folder, readable by you only and never shown or logged; the token goes only to that site. `wowlab sync` sends, only when you run it and not while sending is paused with `wowlab sync pause`, what is new for each character you opted in with `wowlab sync scopes`, and only the scopes you chose: matches (your figures, the result, who killed you, and your record against each opponent and class), gear_talents (level, class, item ids, enchants, gems and the talent string), binds_macros (how many key bindings and macros, never their text), crew (your crew book, with the ratings and notes you wrote: each player's name, realm, class, level and guild, your record against them, the matches, the prices asked in the Trade channel and what the Spy addon saw; never a chat line, a whisper, a GUID or a combat log line; kept private to you on the site, and sent only for a character you opted into `crew`, which no other scope includes) and reports (the `--json` report of each read command the site's pages show, kept private to you on the site; most are that character's, but some cover the whole game account or this computer: `doctor`, `snap list`, every `addons` report, `sv list`, and `char pvp`, which sends the account's match tallies and fights with your opponents' names). The first send, and every `wowlab sync --show`, prints the whole of what would go and asks first, unless you add `--yes`. While `wowlab companion` runs and sending is not paused, it sends each new or finished match the same way, under the same scopes, without asking each time: a provisional one at most every 15 seconds while a combat log or the lab-addon's saved data changes, and the final one once nothing has changed for 45 seconds. When a report is made, account folder names are removed from it and every path in it is cut to its place in the game folder or a placeholder; a send whose report still holds an email address, a BattleTag, a GUID or your home folder's path is stopped. The crew book, ratings and notes included, is sent only under the `crew` scope. `wowlab companion`, every 30 seconds while it runs, is not paused and the game is closed, and `wowlab sync apply`, when you run it, send the device token to that site to fetch the plans you queued there with Apply on my PC, claim each one (so only one of your computers applies it, and give it back when it must wait), and tell it which were applied, with the id of the snapshot taken first, or refused; they send nothing read from your game folder, and nothing on your computer listens for the site. A plan to install or update an addon asks GitHub as above without asking you again: pressing the button on the site was your yes. Each request names the program asking, wowlab and its version, and like any request carries your IP address.
- A link to another site, such as a dressing room or a character's profile, opens in your own browser, and only when you click it, carrying what that page needs: a character's name, realm, region and guild, and game ids such as race, body type, class, level and equipped item and bonus ids. wowlab itself makes no request to it.
<!-- network:end -->

**🗺️ Platforms:**

| | Status |
|---|---|
| macOS | **Supported.** CI runs the test suite on macOS, and [a first run on a real Mac install is recorded](docs/handoffs/M13-10-macos.md). |
| Windows | **Paused.** The Windows test suite is paused for now: CI no longer runs the suite on Windows on its own, and there is no Windows app. Nobody has yet run the first-run flow on a real Windows install. |
| Linux | **Untested.** CI runs the test suite on Linux, but there is no native Linux client (Wine or Proton) and nobody has run wowlab against one. |

wowlab is built and tested on Forever on macOS; retail and Windows SavedVariables are untested.

**📖 The guide:** [the wiki](https://github.com/sandgraal/wowlab/wiki) has a page for every command, the safety rules in plain words and the first run step by step.

<!-- The first screen ends here (M13-10; tests/scripts/test_readme.py). -->

---

## 🤔 Why you might want it

| You're thinking… | wowlab's answer |
|---|---|
| **"I have alts everywhere and lose track of them."** | 🆕 `wowlab char list --summary` lists every character you have played on this computer, as of its last logout: level, race and class, item level, professions, and when you last played it. |
| **"Patch day broke my UI."** | Take a snapshot before patch day or an addon update. If something goes wrong, take another and `wowlab snap diff` shows what changed, `wowlab snap restore` puts the files back (files added since are left alone), and 🆕 `wowlab addons check` shows which addons are out of date. |
| **"What is `config-cache.wtf`, and is it safe to change?"** | `wowlab explain config-cache.wtf` answers that for any file in your install: what it is, who writes it, when, and whether editing it is safe. 🆕 A bare file name is enough: it finds every file by that name. |
| **"My addon settings are a mess."** | Read any addon's saved settings as plain text, with nothing executed and nothing changed. Merge one addon's settings between characters without touching the rest. |
| **"I play on the Forever beta and nothing is documented."** | wowlab was built against a real Forever install: its folder layout, file formats and combat log are written up in plain words. |
| **"My macros and keybinds grew over years."** | `wowlab macros check` finds broken spell names, overlong and duplicate macros, and macros on no action bar. `wowlab binds coach` reads your own combat log and shows the spells you cast most on awkward keys. |
| **"I want to see my character without logging in."** | The lab-addon records your gear, talents and more at logout. `wowlab char show` and the 🆕 Character tab read it back offline, and 🆕 `wowlab char history` shows how it changed from one snapshot to the next. |

## ✨ What it does

Features marked 🆕 are new since v0.1.0.

### 🔍 Understand your install

| | Feature | Command |
|---|---|---|
| 🔍 | **Explain any file.** Every path in your install mapped: what it is, who writes it, when, and whether wowlab may edit it. | `wowlab explain PATH` · `wowlab tree --explain` |
| 🩺 | **Health check and first run.** Finds your install, its flavors and versions, whether the game is running, and your server-sync settings. On a first run it says what wowlab will and won't do and offers a first snapshot. `--redact` prints output safe to paste into an issue. | `wowlab doctor` · `wowlab doctor --redact` |
| 🧩 | **Patch-day check** 🆕. Every addon against your game version: out of date, missing an addon it needs, loaded on demand, and which characters have it turned on. | `wowlab addons check` |
| 📦 | **Where each addon came from** 🆕. Which app installed each addon folder, as the WowUp and CurseForge apps recorded it: the site, the version, an update the app knew of, and whether the record still matches the folder. Their files are only read. | `wowlab addons list` |
| 🧾 | **Share strings** 🆕. Paste an addon's export string (an ElvUI profile, a GSE sequence, a GRIP-EMS CVar profile, an EllesmereUI profile) to see what it is and every value it holds, compare it with another or a CVar profile with your game settings, and keep a dated copy in wowlab's own folder. Read as data, never run; the Share strings panel under Addons does the same. | `wowlab share show` · `share diff` · `share save` |
| 🗃️ | **The game's own files** 🆕. Whether one of the game's files is on this computer, by its file data id, and a copy of a local one in wowlab's own folder. wowlab never downloads a game file. | `wowlab casc stat` · `casc cat` |
| 📜 | **Read your saved data.** Addon SavedVariables, CVars, keybinds, macros and your addon list, as readable text or JSON. | `wowlab sv dump` · `cvar` · `binds` · `macros` · `addons` |
| 📚 | **Game data.** Any game table for your exact build, from [wago.tools](https://wago.tools), cached forever and keyed by build. | `wowlab db2 fetch TABLE` |
| ⚔️ | **Combat log.** A streaming combat-log reader and a live `tail` that follows the game as it writes, even across new log files. | `wowlab log tail --follow` |

### 🛟 Change things without fear

| | Feature | Command |
|---|---|---|
| 📸 | **Snapshots.** Save your whole setup (settings, keybinds, macros, addons and their saved data) and compare any two snapshots, down to the individual addon setting. | `wowlab snap create` · `snap diff A B` |
| ↩️ | **Undo, for real.** Put a snapshot back, or undo the last change. You see the plan first, and it refuses while the game is running. Putting a whole snapshot back never deletes files added since it was taken; the plan lists them as left alone. | `wowlab snap restore` · `wowlab undo` |
| 🏷️ | **After the launch rename** 🆕. When a beta launches, the game's folder gets a new name. Log in once on the launched game, then put a snapshot or a profile into the new folder, or into another install folder, on this computer or, after `snap export` and `snap import`, on another: you name the target, and the plan shows both folders and which account folder goes where. Character settings go to the same realm and character only. | `snap restore <id> --into-flavor <folder>` · `--into-root <path>` · `snap export <id> <file>` · `snap import <file>` · `profile apply <name> --into-flavor <folder>` |
| 🎛️ | **Profiles.** Save named UI setups (`raid`, `clean`, `gamepad`) and switch between them with one command. You see the plan first, applying one also deletes files created since it was saved, and `wowlab undo` reverses it. On the Forever launch client (tested 2026-11-12), settings and a character's own key bindings and macros put back this way survived the next login; account-wide key bindings are not yet confirmed. Action bars and talents are kept by the server, but a bar button holding a macro runs whichever macro is now at that place in your list, so adding or removing macros can change what it does. | `wowlab profile save` · `profile apply` |
| 🔀 | **Merge addon settings.** Copy one addon's settings between characters, or from a snapshot, without clobbering the rest. Conflicts are listed and never guessed, and it first checks that the client has been loading saved data correctly. | `wowlab sv merge` |

### 🧙 Your characters and your keys

| | Feature | Command |
|---|---|---|
| 🧩 | **The lab-addon.** wowlab's own small in-game addon records a character's gear, talents, customization, collections, currencies and professions when you log out or `/reload`, and wowlab reads them back offline. | `wowlab addon install lab` · `wowlab char show` |
| 🏰 | **Characters** 🆕. Every character you have played on this computer, in every game version you have installed, as of its last logout, with level, race and class, item level, professions, and when you last played it. | `wowlab char list --summary` |
| 🔤 | **Names, not numbers** 🆕. One download, made only when you ask, that shows races, classes, specs and professions by name. It fetches from [wago.tools](https://wago.tools) only the tables not already downloaded, for each game version you have installed, and never replaces one. Until then races and professions show as numbers, and the class by its English name. | `wowlab names fetch` |
| 📈 | **A character over time** 🆕. One row per snapshot you took: level, item level and spec, and the gear and currencies that changed since the one before. | `wowlab char history` |
| 🧙 | **The character page** 🆕. `wowlab char show` shows a character's gear with item-quality colours, its progress and what changed between saves, its professions and action bar, and a **See it dressed on Wowhead** link that opens an outside dressing room in your own browser. Gear and Twink rows show each item's icon 🆕, an address on Wowhead's icon site. Read-only: it never changes a file. | `wowlab char show` |
| 🗄️ | **Characters kept in a backup** 🆕. A character no longer in your game folder (a closed beta, a deleted folder) that one of your backups still holds: its newest save there, and with `--character` its gear from that save and every save your backups hold. Read-only: it restores nothing. | `wowlab char kept` |
| 🎒 | **Gear, keys and macros from the command line** 🆕. The same three views as text or JSON. | `wowlab char gear` · `char binds` · `char macros` |
| 🧹 | **Macro checker.** Broken spell names, overlong and duplicate macros, macros on no action bar, a `/command` the game does not know 🆕, and a `#showtooltip` line moved to the top for you 🆕. | `wowlab macros check` · `macros fix` |
| 🎹 | **Keybind coach.** From your own combat log: spells cast often on awkward keys, spells cast with no bind, and binds never used. Read-only, with an editable "awkward key" table. It needs combat logging turned on in the game and the lab-addon's record of your action bars. | `wowlab binds coach` |
| 🎯 | **Twink gaps** 🆕. For a battleground level bracket, each slot's worn item beside the best items the character could wear there, scored with stat weights you can edit, and where each item comes from 🆕: the quests, drops and vendors the QuestieDB addon knows. The first run for a game version downloads its item tables from wago.tools. | `wowlab char twink` |
| 🔗 | **Links out** 🆕. From the character page: its armory, Journey Companion and Raider.IO pages (Raider.IO 🆕 once you fetched its Blizzard profile, WoW Forever characters), its talents on WoW Forever Builds, its look on Purist, each item's Wowhead page, and the ForeverTwinking or Warcraft Logs pages you paste. A link opens only when you click it. | `wowlab char gear` · `char link set` |
| 📋 | **Copy for WoWSims** 🆕. One character as the text WoWSims' Addon Import reads, or an **Open in WoWSims** link that opens its gear and talents in the sim without pasting. | `wowlab char sim-export` · `char sim-export --link` |
| 🏋️ | **Practice** 🆕. One stretch of a combat log, such as a session at a training dummy: casts per spell, how busy your global cooldown kept you, cooldown use, buff uptime and your damage with your pets'. | `wowlab log practice` |
| 🧊 | **A 3D model** 🆕. One character, its look and its gear, as a glTF file drawn from the game's own files on this computer. | `wowlab char model` |
| 🗺️ | **Look up** 🆕. Where an item drops or which quest gives it, who sells it, and where an NPC or quest is, from the QuestieDB addon (read as data) and the game's tables. | `wowlab lookup TEXT` |
| 🛡️ | **Public profiles from Blizzard** 🆕. A character's public profile, gear and guild from Blizzard's own API (WoW Forever characters only, for now), with an API client you create yourself; asked only when you run the command or press the button. | `wowlab blizzard login` · `blizzard fetch` |
| 🎨 | **Customization looks.** Browse every race's customization options from the game's own tables, save and compare looks, import one from a character, and open it all as a local web page. Data only: it never touches the game. | `wowlab looks races` · `save` · `compare` · `page` |

### ⚔️ The players you meet

| | Feature | Command |
|---|---|---|
| 👥 | **The crew book** 🆕. The players you grouped with, kept by the lab-addon once you turn it on in game, with your rating and note. | `wowlab crew list` · `crew show` · `crew rate` · `crew note` · `crew forget` |
| 💬 | **Your record on their tooltip, and chat** 🆕. Your record against a player on their tooltip in game, written while the game is closed; and, each behind its own switch in game, the whispers, group invites and Trade-channel prices the crew book keeps. | `wowlab crew send` · `crew prices` |
| ⚔️ | **Matches and fights** 🆕. The battlegrounds and arenas you played, from the crew book, and the players who fought you, from your combat logs: in the open world, told apart by the game's own map table, and in battlegrounds and arenas, which the lab-addon now logs. | `wowlab crew matches` · `crew scan-log` |
| 😠 | **Nemeses and rival teams** 🆕. Your record against each player: who killed you most, from open-world fights, battleground killing blows and the fights Spy recorded, and whose side beat yours most. | `wowlab crew list --nemeses` · `crew list --rivals` |
| 🕵️ | **Seen by Spy** 🆕. What the Spy addon saved about the players it saw, read only, and taken into the crew book: last seen, kill on sight, and its fights. | `wowlab spy list` · `crew list --spy` |
| 📺 | **Live, for a second screen** 🆕. The latest match from your combat log, and your last save against an earlier one, refreshed by itself while you play. | `wowlab live recap` |

<details>
<summary><b>See it in action</b> (output from a test copy of a Forever install; `…` marks what is left out)</summary>

```text
$ wowlab explain WTF/Account/<ACCOUNT>/SavedVariables/DBM-Party-Vanilla.lua
WTF/Account/<ACCOUNT>/SavedVariables/DBM-Party-Vanilla.lua (in flavor folder _classic_beta_)
  what:         An addon's saved data for the whole account
  written by:   The game, on logout or `/reload`…
  edit:         yes, through wowlab's write gate only, with the client closed…
  file-map row: account-savedvariables
…

$ wowlab sv dump SavedVariables/DBM-StatusBarTimers.lua
DBT_AllPersistentOptions["Default"]["DBM"]["HugeBorderColorG"] = 0
DBT_AllPersistentOptions["Default"]["DBM"]["HugeBarsEnabled"] = true
DBT_AllPersistentOptions["Default"]["DBM"]["TimerY"] = -260
…

$ wowlab doctor
First run: wowlab has no snapshot of this install yet. What it will and will not do:
…
Install: /path/to/World of Warcraft (found by a default location)
Flavor _classic_beta_: product wow_classic_beta, version 1.60.1.69913
  Game data: not checked (--check-builds asks wago.tools)
…
Client: not running
wowlab: version …, …
Snapshot store: … (not created yet)
…
```

</details>

## 🛡️ The safety promises

> [!IMPORTANT]
> These are hard rules in the code, checked by tests on every change, not intentions.

| | Promise | What it means |
|---|---|---|
| 👀 | **Reading never writes.** | Looking at your install changes nothing: no temp files, caches or lock files inside it. |
| 🚪 | **One door for every change.** | Anything wowlab writes goes through a single *write gate*. The gate refuses while the game is running, takes a snapshot first, records what it did, and replaces files atomically. There is no "force" switch that skips any of that. |
| 🚫 | **No Lua is ever run.** | Addon data is read as data by a strict parser. Functions or code in a saved file are refused, never executed. |
| 🧱 | **Nothing is lost.** | The parsers keep every byte they don't understand. An unedited file comes back byte for byte. |
| 🏠 | **Stays on your machine.** | No accounts, no server, no uploads. Everything wowlab sends over the network is listed once, under "What leaves your machine" at the top. |
| ⛔ | **Clearly out of bounds, permanently.** | No memory reading, no injection, no packet tampering, no input automation, no touching game `Data/` or executables, no bypassing integrity checks. wowlab only changes what the game itself treats as your settings. |

## 🧭 What's next

wowlab grows one step at a time, and each step is picked after the last one ships. What is planned, and the longer list of ideas behind it, is on [the wiki's Roadmap page](https://github.com/sandgraal/wowlab/wiki/Roadmap). Nothing there is promised until it is on `main`.

## 🚀 Running it from source

> [!NOTE]
> Players install a release with the `uv tool install` lines at the top of this page. Running from source is for trying `main` or working on wowlab. There is no hosted version, and nothing is uploaded either way.

You need [uv](https://docs.astral.sh/uv/) (it brings Python 3.12) and git.

<!-- not-run: a source checkout, from the network -->
```bash
git clone https://github.com/sandgraal/wowlab && cd wowlab
uv sync --frozen
uv run wowlab doctor        # finds your install and checks everything
uv run wowlab --help        # every command
```

Every `wowlab …` command on this page and on the wiki works the same from a checkout: put `uv run` in front of it. Set `WOWLAB_WOW_ROOT` if your install is not in a default location ([the install guide](docs/INSTALL.md)). To work on wowlab itself (the tests, the developer commands, machine setup), see [`CONTRIBUTING.md`](CONTRIBUTING.md).

> [!TIP]
> Exit codes: `0` ok, `1` error (and `explain` of a path that matches nothing), `2` usage, `3` refused by the write gate. Only these ten commands change your install: `snap restore`, `undo`, `profile apply`, `sv merge`, `macros fix`, `addon install` / `addon remove` and `crew forget` / `crew rate` / `crew note`. Every one goes through the write gate and shows the plan and asks first unless you pass `--yes`; most of them also take `--dry-run`.

## ⚙️ How it works

```mermaid
flowchart LR
    I[("Your WoW install<br/>WTF · Interface · Logs")]
    subgraph core["wowlab_core"]
      D[install discovery] --> L[layout + file map]
      L --> P["parsers<br/>SavedVariables · WTF · TOC · combat log"]
      G[game data<br/>wago.tools, by build]
      S[(snapshot store)]
      W{{write gate}}
    end
    I -- "read only" --> D
    P --> CLI[wowlab CLI]
    G --> CLI
    CLI -- "restore / undo / apply / merge" --> W
    W -- "1. game closed?<br/>2. snapshot first<br/>3. atomic write" --> I
    W --> S
```

Flavor folders, product codes and build numbers are **discovered from your install**, never hard-coded, so wowlab works the same on retail and on *World of Warcraft: Forever*. The details: [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) (the spec), [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) (every path) and [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) (every file format).

## 🏗️ How it's built

wowlab is written by Claude Code agents coordinated by a *conductor* session, while the owner makes every decision and captures the real test files from the game. Each change is a small ticket with checkable acceptance criteria. Every branch gets an independent code review, plus security and WoW-accuracy reviews wherever they apply. The files that rewrite your data (the SavedVariables parser and the write gate) get their tests written first by a different agent than the one that writes the code. Test files are real captures from the game, scrubbed of names and identifiers before they are committed. Details: [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md) and [`AGENTS.md`](AGENTS.md).

```
lab/core/   wowlab (imported as wowlab_core): the library and the wowlab CLI (later apps: lab/<app>/)
scripts/    repository tooling, including the fixture capture and scrub tool
tests/      tests for the agent harness hooks
docs/       spec, formats, file map, ideas, decisions, backlog, glossary, workflow
.claude/    agent definitions, skills, path rules, guard hooks
```

## 📖 Documents

| Document | What it holds |
|---|---|
| [The wiki](https://github.com/sandgraal/wowlab/wiki) | Guides for every command, the safety rules in plain words, a command reference, notes on the Forever beta, a glossary and the roadmap. |
| [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) | The spec: purpose, architecture, every module, testing, how waves work, the Wave 2 to 5 plans. |
| [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) | Every path in an install: what it is, who writes it, whether it is safe to edit. |
| [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) | The client file formats, with what real Forever captures showed. |
| [`docs/LAB_IDEAS.md`](docs/LAB_IDEAS.md) | The menu for later waves. |
| [`docs/GLOSSARY.md`](docs/GLOSSARY.md) | WoW and client terms, several of them misleading. |
| [`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md) | The install, wago.tools, and a log of every surprise. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture decisions (ADRs). |
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | The current wave's tickets. |
| [`docs/handoffs/`](docs/handoffs/) | Capture runbooks and wave reviews. |
| [`AGENTS.md`](AGENTS.md) | The constitution: the hard rules above, in full. |
| [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md) · [`docs/SETUP.md`](docs/SETUP.md) | How work moves; machine setup. |

## License and affiliation

[Apache-2.0](LICENSE). The companion site sets its type in fonts kept unchanged under the SIL Open Font License 1.1, whose three texts sit beside the font files in [`web/public/fonts`](web/public/fonts): Inter (Copyright 2020 The Inter Project Authors), Sora (Copyright 2019 The Sora Project Authors) and IBM Plex Mono (Copyright 2017 IBM Corp.). World of Warcraft and Blizzard Entertainment are trademarks of Blizzard Entertainment, Inc. wowlab is an independent project, not affiliated with or endorsed by Blizzard. No game assets or Blizzard code are committed here. Security and privacy reports: [`SECURITY.md`](SECURITY.md). This repository previously held a different project, retired on 2026-09-21 (ADR-0025, git tag `bronze-final`).

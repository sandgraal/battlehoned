# wowlab

wowlab is a local toolchain for World of Warcraft that runs on your own computer: it reads your game folder (built for WoW Forever), explains what every file in it is, and snapshots it. It can also change the game's settings, keybinds, macros and addons for you, and every change it makes can be undone.

It reads files, never the game itself. It never changes your files while the game is running, it does not touch game memory or the game's own program files, and it never presses a key for you. Your characters appear once the small lab-addon it ships has recorded them in game.

## What it will and will not do

- **Read-only by default.** Looking at your install never writes to it: no temp, cache or lock file in your game folder. wowlab keeps its own data, snapshots included, in its own folder.
- **Every command that changes files in your install asks first** (unless you pass `--yes`), shows the plan of what it will change, and refuses while the game is running.
- **One write gate.** Every change goes through the same gate, which takes a snapshot before it writes and records the change. `wowlab undo` reverses the last one.
- **Addon files are read as data, never run.** SavedVariables and every other Lua file are parsed as text; nothing in them is executed.
- **Nothing is uploaded.** Every request wowlab makes, and what each one sends, is in this list:

<!-- network:begin -->
**What leaves your machine. Nothing is uploaded: these seven are wowlab's only network traffic, and no other command makes a request.**

- `wowlab doctor --check-builds` downloads the public list of game versions from wago.tools, a community-run public site of game data, and looks for your installed versions in it; nothing from your install is sent. Without `--check-builds`, `doctor` makes no network request.
- `wowlab db2` and `wowlab looks` download public game data from wago.tools: its list of game versions, and tables for one version at a time. A table request names that version: your installed one, or the one you give with `--build`. `wowlab names fetch` downloads the tables that name races, classes, specs and professions the same way, for each version you have installed, and only the ones not already downloaded, with the four tables wowlab finds the art in your game folder through. `wowlab char model` downloads the tables it needs for your installed version, once, and `wowlab char twink` the item tables it scores with and the item icon tables, once. `wowlab talents` downloads the talent tables for the version it reads, your installed one or the one you give with `--build`, once; `wowlab talents char` only with `--fetch`. `wowlab lookup --fetch` downloads the item and zone tables (ItemSparse and AreaTable) for your installed version, only the ones not already downloaded; without `--fetch`, `wowlab lookup` makes no network request. In `wowlab ui`, the Character tab's Download the talent tables button, for Open my talents, downloads the talent tables, the Talents panel's button of the same name the tables `wowlab talents` reads, the Crew tab's Download the game's map table button downloads the game's map table, and the Practice tab's Download spell timings button downloads the spell timing table; `wowlab char sim-export` downloads nothing, and names the talent table it reads for `wowlab db2 fetch`. Each of these requests sends the table's name and a build string, the number of the game version the table is for, and names the program asking: wowlab, its version and its project page.
- `wowlab blizzard fetch`, and the page's Fetch from Blizzard buttons (on the character page and a crew player's Blizzard profile panel), ask Blizzard's own API for one character's public profile, gear, guild and portrait address, only when you run it or press it; the Crew tab's Fetch portraits button looks up each player on the page it shows (a few requests each), and only then. Each asks only with the API client you created at develop.battle.net and gave to `wowlab blizzard login`: the request names your region, the game and the character's names; the client ID and secret go only to Blizzard's sign-in address; nothing else from your install is sent. Without an API client nothing is asked.
- The pictures in `wowlab ui`, item icons on the gear and Twink rows, profession icons and a portrait on a Crew row or a character's banner, are loaded by your browser from two sites only: Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com). An icon's request names the icon, the game's own name for it, so that site can tell which item or profession you are looking at; a portrait's request is the picture's path Blizzard's API gave for that character, so Blizzard can tell whose portrait you are looking at. A portrait is shown only for a player whose Blizzard profile you fetched. Like any page, each request carries your IP address and any cookies your browser keeps for that site. wowlab itself sends nothing to either site, and without a network the page shows empty boxes.
- `wowlab art fill` asks SteamGridDB, a community-run site of game artwork, for pictures only when the art level is `full` (the default; `wowlab art level` changes it) and you have kept a SteamGridDB key of your own with `wowlab art key set`; without a key, or at either of the other two art levels, it asks nothing. In `wowlab ui`, the Character tab runs the same `art fill` for the character shown when one of its pictures is still a plain gradient, once per character each time you open the page. Each click on Choose art, and each click on its More, runs `wowlab art fill --choices` once, which fetches up to 20 thumbnails of the pictures SteamGridDB lists for the chosen slot, in at most 20 requests (the next 20 on More). Pinning a SteamGridDB thumbnail to the background, banner or logo runs the same `art fill` once, for the character shown, to get that picture's full size; never at start, on a timer or for a character not on screen. One fill makes at most 12 requests, at most one a second, and follows no redirect: it looks up World of Warcraft by that name at www.steamgriddb.com (once; the answer is kept), asks there for the game's list of pictures of one kind by SteamGridDB's number for the game (each list is kept for 30 days), and downloads the pictures it chooses from SteamGridDB's image site (cdn2.steamgriddb.com). The requests to www.steamgriddb.com send your key, the game's name or number, the kind of picture and which page of its list, asking only for still pictures in PNG, JPEG or WebP, with adult, joke and flashing pictures left out; a picture's request sends the picture's address from that list. Every one of these requests also names the program asking: wowlab and its version. Your key goes to www.steamgriddb.com only, never to the image site; it is kept in wowlab's settings folder, readable by you only, and never shown or logged. Like any request, each carries your IP address. Nothing from your game folder and nothing about your characters is sent. Pictures from your game folder are read from the game's files on your computer and ask nothing, and the page loads every art picture from wowlab itself, never from another site.
- `wowlab addons updates` asks GitHub's API (api.github.com) for the latest releases of the addons you name, or of every addon folder with a known GitHub repository with `--all`, only when you run it, or click it in `wowlab ui`; never at start, on a timer or in the background. One request per repository, one at a time, at most 30 in a run, and a redirect is followed only to another GitHub address wowlab lists. Each request names the repository (its owner and name, which may come from the addon's TOC file or from an addon app's record) and the program asking, wowlab and its version, and carries your GitHub token when you kept one with `wowlab addons key set github`; the token goes to api.github.com only, is kept in wowlab's settings folder, readable by you only, and is never shown or logged. Like any request, each carries your IP address. Nothing else from your game folder is sent: no character, account or realm name, and no addon you did not ask about. `addons updates` downloads and installs nothing. `wowlab addons install` and `wowlab addons update` ask the same way for the release list (`addons install` for one repository, or not at all with `--file`; `addons update` for each addon you name, or every one with `--all`), then download the release's zip archive from GitHub (github.com, which sends it on from release-assets.githubusercontent.com; a redirect to any other address is refused), at most 200 MiB each, only when you run them, or in `wowlab ui` press Show the plan for a release picked under a row's Update…, or for Update all…. The download carries no token and names the program asking, wowlab and its version. The archive is kept in wowlab's data folder, an archive kept already is not downloaded again when GitHub lists its SHA-256, and your game folder changes only after you confirm the plan.
- A link to another site, such as a dressing room or a character's profile, opens in your own browser, and only when you click it, carrying what that page needs: a character's name, realm, region and guild, and game ids such as race, body type, class, level and equipped item and bonus ids. wowlab itself makes no request to it.
<!-- network:end -->

Action bars and talents are kept on Blizzard's servers, not in your game folder, so a snapshot cannot put those back.

## Install

You need [uv](https://docs.astral.sh/uv/), which brings Python 3.12 with it. To try wowlab without installing it, this downloads it from PyPI and opens the browser view (or `uvx --python 3.12 wowlab doctor` for a quick check in the terminal):

<!-- not-run: from the network, and `wowlab ui` does not exit -->
```bash
uvx --python 3.12 wowlab ui
```

To install it, so that `wowlab` works in any new terminal (`uv tool upgrade wowlab` updates it later; with [pipx](https://pipx.pypa.io/) instead of uv, `pipx install --python python3.12 wowlab`):

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 wowlab
```

Each release on [GitHub](https://github.com/sandgraal/wowlab/releases/latest) carries the same files as PyPI, with their SHA-256 sums. [The install guide](docs/INSTALL.md) shows how to check a download and install that very file, and what to do when your game is not in the usual place. Installed v0.1.0 (`wowlab-core`)? Run `uv tool uninstall wowlab-core` first.

## Quick start

<!-- not-run: `wowlab ui` does not exit -->
```bash
wowlab doctor        # finds your install, says what wowlab will do, offers a first snapshot
wowlab ui            # opens the browser view on all your characters
wowlab snap create   # a snapshot of your settings, addons and saved data
```

`wowlab doctor` ends with what to do next. The first thing it will suggest is the lab-addon, which records your characters' level, gear, professions, action bars, keybinds and the players you meet (once you turn the crew book on): run `wowlab addon install lab` with the game closed, then log in and log out or `/reload` once. Run it again after a wowlab update when a release's notes say so.

`wowlab ui` opens a page in your browser that only this computer can reach, and keeps working until you stop it with Ctrl-C. If no browser opens, paste the link it prints. Its sections are Characters (with All characters, the character page, Crew, Look up, Practice and Economy), Backups, Addons, Keybinds, Live and Advanced, where you can run most wowlab commands from the page. `wowlab ui` changes game files only when you confirm a plan it showed you. It is made for a single-user machine: **on a shared Linux machine**, other accounts can see its link in their process listing for a while (a newly started browser can keep it in its command line), and can open it until you stop `wowlab ui`.

Every command has `--help`, and most have `--json`.

## Platforms

| | Status |
|---|---|
| macOS | **Supported.** CI runs the test suite on macOS, and [a first run on a real Mac install is recorded](docs/handoffs/M13-10-macos.md). |
| Windows | **Paused.** CI no longer runs the test suite on Windows on its own, and nobody has run the first run on a real Windows install. |
| Linux | **Untested.** CI runs the test suite on Linux, but there is no native Linux client (players run the Windows client under Wine or Proton), and nobody has run wowlab against one. |

wowlab is built and tested on Forever on macOS; retail and Windows SavedVariables are untested.

The [wiki](https://github.com/sandgraal/wowlab/wiki) is the guide: a page for every command, the safety rules in plain words, and the first run step by step.

<!-- The first screen ends here (tests/scripts/test_readme.py). -->

## What you can do

### Your characters

- **All characters**, the home of `wowlab ui`: a card for every character you have played on this computer, in every game version you have installed, as of its last logout or `/reload`, with level, race and class, item level, professions and when you last played it. `wowlab char list` is the same in a terminal.
- **The character page**: a banner, the gear on a paperdoll around a 3D model of the character, what each item is worth for a battleground bracket, a timeline of progress and what changed between saves, professions, the spellbook, talents and your own notes. In a terminal: `wowlab char show`, `wowlab char gear`, `wowlab char spells`, `wowlab talents char` and `wowlab char note`.
- **Over time.** `wowlab char history` reads your snapshots back, one row per save: level, item level, spec, and the gear and currencies that changed.
- **Twinks.** `wowlab char twink --bracket 29` compares each slot's item with the best one for a battleground level bracket, scored with stat weights you can edit.
- **Sims.** `wowlab char simc` writes a SimulationCraft profile for simc-forever, and `wowlab char sim-export` the JSON WoWSims imports.
- **Characters you no longer have.** A character whose folder is gone but that a snapshot still holds stays on the page, dimmed; `wowlab char kept` lists them.

Race, class and profession names come from the game's own tables: press **Download names** on the home page, or run `wowlab names fetch`, once for each game version.

### Battlegrounds and practice

- **Live**: the latest battleground or arena, as a match card: the result, your killing blows and deaths, and each opponent with your record against them, and their class when the crew book has them. It refreshes by itself while the Live view is open; `wowlab live recap` prints the same.
- **Matches.** `wowlab crew matches` lists the battlegrounds and arenas wowlab keeps: when, where, whether your side won, and who was on each side.
- **Practice**: pick a stretch of a combat log, such as a session at a training dummy, and see your casts per spell, how busy you kept your global cooldown, your cooldowns and buffs, and where you sat idle; compare two attempts side by side. `wowlab log practice` in a terminal. Keep a session with `wowlab log practice-save`, set goals with `wowlab log practice-goal`, and follow them with `wowlab log practice-trends`.
- Combat logging must be on in game (`/combatlog`) for a log to exist.

### Addons

- **The Addons page**: every addon as a table, with whether it loads on this game version, what it needs that is missing, which characters have it turned on, and the saved data no installed addon claims. In a terminal: `wowlab addons check`.
- **A static scan.** `wowlab addons scan` reads every addon's code as text, without running it, and flags what is worth a look, with file and line.
- **Crash reports.** `wowlab addons crashes` lists the reports the game left in its `Errors` folder.
- **Updates from GitHub.** `wowlab addons updates` asks GitHub for the latest release of the addons you name; `wowlab addons install` and `wowlab addons update` install one, with a plan first and undo after. `wowlab addons pin` keeps one at its version. Your saved settings are never touched.
- **On and off.** `wowlab addons enable` and `wowlab addons disable` turn an addon on or off for one character (not yet confirmed in game), and `wowlab sv remove-orphans` removes saved data no installed addon declares.

### Keybinds and macros

- **The Keybinds page**: a drawn keyboard with each key coloured by what is on it, with Shift, Ctrl and Alt layers and the mouse buttons. Click a key to bind, unbind or swap; edit, create and remove macros beside it. Every edit becomes a plan you confirm, with the game closed. A character's own bindings and macros written this way were seen kept after the next login; account-wide and server-synced ones are not yet confirmed. Removing a macro changes what a later macro's action-bar button does, because a button holds a macro by its place in the list.
- **A keybind coach.** `wowlab binds coach` reads your combat log and shows the spells you cast often on awkward keys, spells you cast with no key, and keys whose spells you did not cast in that log. On the Keybinds page most findings have a fix you can confirm.
- **Macros.** `wowlab macros check` finds common macro mistakes, and `wowlab macros fix` fixes the ones it can.
- In a terminal: `wowlab binds list`, `wowlab char binds` and `wowlab char macros`.

### The crew book

The lab-addon can keep a book of the players you grouped with or fought, off until you type `/wowlab crew on` in game. wowlab reads it, with your combat logs and what the Spy addon saw.

- **The Crew tab**: Enemies and Friends, each with your nemeses, your rival teams and the players you met most, and every player's record against you. Search by name or guild, and filter by class, level and when you last saw them.
- **In a terminal**: `wowlab crew list` and `wowlab crew show`; `wowlab crew rate` and `wowlab crew note` for your own rating and note; `wowlab crew forget` to remove a player.
- **In game.** `wowlab crew send` writes your record against each player into the lab-addon's file, so it shows on their tooltip when you next log in.

### Snapshots and undo

- **Backups**: the snapshot of each game version, **Take a backup now**, what changed since the one before, and **Restore this backup…**. After a patch, the home page says the game updated since your last backup.
- **In a terminal**: `wowlab snap create` before patch day or an addon update; `wowlab snap diff` for what changed between two snapshots; `wowlab snap restore` to put files back, with a plan first.
- **Undo.** `wowlab undo` reverses wowlab's last change, whichever command made it.
- **Profiles.** `wowlab profile save` keeps a named set of your UI settings files, and `wowlab profile apply` puts it back for every character it was saved with, and deletes files created there since; `wowlab undo` reverses it.
- **Elsewhere.** `wowlab snap export` writes a snapshot to one file, and `wowlab snap import` reads it on another computer.

### And more

- `wowlab explain` says what any file in your install is, who writes it and whether wowlab may edit it; `wowlab tree` shows what a game version's folder holds.
- `wowlab lookup` finds where an item drops, who sells it, and where an NPC or quest is, from the QuestieDB addon's data.
- `wowlab market sync` copies the prices Auctionator saved into wowlab's own history, and `wowlab market history` shows the sudden moves.
- `wowlab talents` reads the class talent trees and checks a talent plan against them.
- `wowlab looks` lists every race's customization options, and keeps the looks you save.
- `wowlab char advise` writes a packet about one character for the assistant you use, and `wowlab char proposal` checks the changes it suggests before you apply them with `wowlab binds coach --apply` or `wowlab macros fix --apply`.
- `wowlab mcp` is a local MCP server for your own Claude Code. It talks only to Claude Code on this computer; Claude Code sends what it reads to its model provider.

## Documents

| | |
|---|---|
| [The wiki](https://github.com/sandgraal/wowlab/wiki) | The guide: every command, the safety rules in plain words, the first run step by step, a glossary, and the [roadmap](https://github.com/sandgraal/wowlab/wiki/Roadmap). |
| [`docs/INSTALL.md`](docs/INSTALL.md) | Install, checking a download, pointing wowlab at your install, where it keeps its files. |
| [`SECURITY.md`](SECURITY.md) | What counts as a security or privacy problem, and how to report one. |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Running wowlab from source and working on it. |
| [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) | The spec: purpose, architecture and every module. |
| [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) | Every path in an install: what it is, who writes it, whether it is safe to edit. |
| [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) | The game's file formats, as real Forever files showed them. |
| [`docs/GLOSSARY.md`](docs/GLOSSARY.md) | WoW and game-folder terms, several of them misleading. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | The project's design decisions. |

## License

[Apache-2.0](LICENSE). The page `wowlab ui` serves uses fonts that ship inside the package unchanged, under the SIL Open Font License 1.1, with their licence texts beside the font files: Inter (Copyright 2020 The Inter Project Authors; [`OFL-Inter.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-Inter.txt)), Sora (Copyright 2019 The Sora Project Authors; [`OFL-Sora.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-Sora.txt)) and IBM Plex Mono (Copyright 2017 IBM Corp.; [`OFL-IBMPlexMono.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-IBMPlexMono.txt)).

World of Warcraft and Blizzard Entertainment are trademarks of Blizzard Entertainment, Inc. wowlab is an independent project, not affiliated with or endorsed by Blizzard. No game files or Blizzard code are in this repository.

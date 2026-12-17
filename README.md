<p align="center">
  <a href="https://github.com/sandgraal/wowlab/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sandgraal/wowlab/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Python 3.12" src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white">
  <a href="https://github.com/sandgraal/wowlab/releases/tag/v0.6.0"><img alt="Current release, v0.6.0" src="https://img.shields.io/badge/release-v0.6.0-2ea44f"></a>
  <a href="LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

<h3 align="center">Know what is in your World of Warcraft folder, change it safely, and see how your battlegrounds went.</h3>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#first-steps">First steps</a> ·
  <a href="#the-battleground-companion">The companion</a> ·
  <a href="#what-it-will-and-will-not-do">Safety</a> ·
  <a href="https://github.com/sandgraal/wowlab/wiki">The wiki</a>
</p>

**wowlab** is a free toolkit for World of Warcraft that runs on your own computer. It reads your game folder, never the game itself. It has three parts that work together or alone:

- **A toolkit for your game folder.** It finds your install, explains what every file in it is and who writes it, takes backups of your settings, addons and saved data, and changes the game's configurable state and puts it back. It lists every character you have played, what is on their action bars, which addons the next patch will break, and what your combat log says about your fights.
- **A companion.** A small background program that watches your combat log and, if you opt in, sends a short summary of each battleground you finish to the site.
- **The site.** A web page that turns those summaries into a recap of each match, your history, how ready you are for your bracket, the opponents you meet and a coach. Where you want a change made (restore a backup, update an addon), you press a button on the site and the companion on your computer makes it, backing up first.

Everything in the first part works with no account and no network. The site and the companion are optional, and nothing is uploaded unless you turn it on.

## Install

You need [uv](https://docs.astral.sh/uv/); it brings Python 3.12. To try wowlab without installing it, this downloads it from PyPI, the Python package index, and opens the browser view (or `uvx --python 3.12 wowlab doctor` for a quick check in the terminal):

<!-- not-run: from the network, and `wowlab ui` does not exit -->
```bash
uvx --python 3.12 wowlab ui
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

PyPI holds the same two files as the release, byte for byte. The `#sha256=` part is the download's fingerprint, the same as its line in the release's `SHA256SUMS`. `uv tool install` does not check it for you: [the install guide](docs/INSTALL.md) shows how to check the download and install that very file, and what to do when your game is not in the usual place (set `WOWLAB_WOW_ROOT`).

## First steps

<!-- not-run: `wowlab ui` does not exit -->
```bash
wowlab doctor        # finds your install; on a first run, says what wowlab will do and offers a first snapshot
wowlab ui            # the browser view, opening on every character in one place
wowlab snap create   # back up your setup before patch day or an addon update
```

`wowlab ui` opens your browser on a page only this computer can reach, and keeps working until you stop it with Ctrl-C. If no browser opens, paste the link it prints. It opens on **Characters**: a card for each character you have played here, with gear, level and item level over time, professions and the keys on their action bars. Other pages cover **Backups** (take one, see what changed, restore), **Addons** (a patch-day check, and where each addon came from), **Keybinds** (every key and its macros, with a checker for common mistakes) and **Advanced** (an explorer that says what every file in your install is, and a form that runs any wowlab command). For the lab-addon, which records what only the game can see, run `wowlab addon install lab` with the game closed, then log out or `/reload` once.

`wowlab ui` changes game files only when you confirm a plan it showed you.

<details>
<summary><b>Exactly what the browser view runs, and one note for shared machines</b></summary>

&nbsp;

It runs every wowlab command except `ui` itself, `log tail --follow`, `looks page --out`, `snap export` and `snap rm`. The commands that read, and the ones that save only to wowlab's own data (snapshots, profiles, saved looks, the game-table cache, pages), run directly. A command that asks before changing anything (`--yes`) runs first as a plan that changes nothing, and runs for real only when you confirm the plan it shows: `snap gc` and `doctor --yes` change only wowlab's own store, and `snap restore`, `undo`, `profile apply`, `sv merge`, `macros fix`, `addon install` and `addon remove` change your install through the same write gate as on the command line, which takes a snapshot first, so `wowlab undo` reverses them. Three of them refuse when something changed after the plan: `undo`, when a newer change has been recorded, `sv merge`, when its target file or what it merges from changed, and `macros fix`, when its macros file changed. The others apply what is there when you confirm. It listens only on this machine. The link it opens, a reload of the page and a second tab keep working until you stop `wowlab ui` with Ctrl-C; a new `wowlab ui` makes a new link, and the old one stops working. It is made for a single-user machine. **On a shared Linux machine**, other accounts can see that link in their process listing for a while (a newly started browser can keep it in its command line), and can open it too, until you stop `wowlab ui`. From the page, `sv dump` reads only files inside your install.

</details>

Everything the page does is also a command; `wowlab --help` lists them, and [the wiki](https://github.com/sandgraal/wowlab/wiki) has a page for each. A few to start with:

<!-- not-run: these read your install or the network, and are shown for the shape of the commands -->
```bash
wowlab char history      # a character's level and item level over time
wowlab addons check      # which addons the current game version may skip
wowlab binds coach       # what your combat log says about how you use your keys
wowlab undo              # reverse the last change wowlab made to your game files
```

## The battleground companion

The site is for battleground regulars and twinks. Sign-in is with Battle.net, and for now the site is for a small group of invited players. Its pages are:

- **Match recaps**: your damage, healing, killing blows and deaths, who killed you and with what, and your record against each class and each opponent, shown as provisional while the match is still being written to your log and final after. A share link shows your own figures and class counts only.
- **History and readiness**: your matches over time, win rate by battleground and bracket, and how ready you are for your bracket.
- **Opponents and the coach**: the players you meet, kept private to you, and what to change.
- **Characters and crew**: the roster with gear, talents, keybinds, addons and practice, the players you grouped with, and search.
- **3D**: a character's model, from files you open in your own browser. They are never uploaded.

`wowlab recap` shows the same battlegrounds in your terminal, from your combat log, with nothing sent anywhere. To put them on the site:

<!-- not-run: these need a site login, and `wowlab companion` does not exit -->
```bash
wowlab sync setup           # paste the setup line from the site; asks in plain words before anything is sent
wowlab sync --show          # print everything that would be sent, and ask
wowlab companion            # watch the combat log and send each match; stop with Ctrl-C
wowlab companion login on   # optional: start it when you log in to this computer
```

`wowlab sync` sends only what you opted into for each character: match summaries, gear and talents, a count of your binds and macros, reports, and, under its own switch, the crew book. `wowlab sync log` lists what was sent, and `wowlab sync pause` stops it. For an icon in the menu bar or the system tray (macOS and Windows), install the optional extra, `uv tool install "wowlab[tray]"`, and run `wowlab companion --tray`. The icon offers Pause or Resume, Sync now, Open the site and Quit.

When you press **Update** or **Restore** on the site, the companion applies it once the game is closed. Your button press is the approval. It goes through the same write gate as any wowlab change: backup first, and `wowlab undo` reverses it. The site itself never writes to your computer and nothing on your computer listens for it; the companion asks the site for waiting plans.

## What it will and will not do

- **Reads never write.** Looking at your install never writes to it: no temp, cache or lock file.
- **One write gate.** Every command that changes files in your install asks first (unless you pass `--yes`), refuses while the game is running, and goes through one gate that takes a backup before it writes. `wowlab undo` reverses the change. Action bars and talents are kept on Blizzard's servers, so a backup cannot hold them.
- **Nothing is uploaded unless you opt in.** You opt in per character and per kind of data, and wowlab shows you what would go before it goes. Other players' names are kept private to you on the site. Account folder names, your email, BattleTag, file paths and raw combat logs are never sent, and the crew book only under its own switch. "What leaves your machine", below, says exactly what does.
- **It never touches the game itself.** No game memory, no injection, no packet capture, no key presses, nothing under `Data/` or in the program files. Addon data is read as data, never run.

<!-- network:begin -->
**What leaves your machine. Only `wowlab sync` uploads, and only what you opted into: these eight are wowlab's only network traffic, and no other command makes a request.**

- `wowlab doctor --check-builds` downloads the public list of game versions from wago.tools, a community-run public site of game data, and looks for your installed versions in it; nothing from your install is sent. Without `--check-builds`, `doctor` makes no network request.
- `wowlab db2` and `wowlab looks` download public game data from wago.tools: its list of game versions, and tables for one version at a time. A table request names that version: your installed one, or the one you give with `--build`. `wowlab names fetch` downloads the tables that name races, classes, specs and professions the same way, for each version you have installed, and only the ones not already downloaded, with the four tables wowlab finds the art in your game folder through. `wowlab char model` downloads the tables it needs for your installed version, once, and `wowlab char twink` the item tables it scores with and the item icon tables, once. `wowlab talents` downloads the talent tables for the version it reads, your installed one or the one you give with `--build`, once; `wowlab talents char` only with `--fetch`. `wowlab lookup --fetch` downloads the item and zone tables (ItemSparse and AreaTable) for your installed version, only the ones not already downloaded; without `--fetch`, `wowlab lookup` makes no network request. In `wowlab ui`, the Character tab's Download the talent tables button, for Open my talents, downloads the talent tables, the Talents panel's button of the same name the tables `wowlab talents` reads, the Crew tab's Download the game's map table button downloads the game's map table, and the Practice tab's Download spell timings button downloads the spell timing table; `wowlab char sim-export` downloads nothing, and names the talent table it reads for `wowlab db2 fetch`. Each of these requests sends the table's name and a build string, the number of the game version the table is for, and names the program asking: wowlab, its version and its project page.
- `wowlab blizzard fetch`, and the page's Fetch from Blizzard buttons (on the character page and a crew player's Blizzard profile panel), ask Blizzard's own API for one character's public profile, gear, guild and portrait address, only when you run it or press it; the Crew tab's Fetch portraits button looks up each player on the page it shows (a few requests each), and only then. Each asks only with the API client you created at develop.battle.net and gave to `wowlab blizzard login`: the request names your region, the game and the character's names; the client ID and secret go only to Blizzard's sign-in address; nothing else from your install is sent. Without an API client nothing is asked.
- The pictures in `wowlab ui`, item icons on the gear and Twink rows, profession icons and a portrait on a Crew row or a character's banner, are loaded by your browser from two sites only: Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com). An icon's request names the icon, the game's own name for it, so that site can tell which item or profession you are looking at; a portrait's request is the picture's path Blizzard's API gave for that character, so Blizzard can tell whose portrait you are looking at. A portrait is shown only for a player whose Blizzard profile you fetched. Like any page, each request carries your IP address and any cookies your browser keeps for that site. wowlab itself sends nothing to either site, and without a network the page shows empty boxes.
- `wowlab art fill` asks SteamGridDB, a community-run site of game artwork, for pictures only when the art level is `full` (the default; `wowlab art level` changes it) and you have kept a SteamGridDB key of your own with `wowlab art key set`; without a key, or at either of the other two art levels, it asks nothing. In `wowlab ui`, the Character tab runs the same `art fill` for the character shown when one of its pictures is still a plain gradient, once per character each time you open the page. Each click on Choose art, and each click on its More, runs `wowlab art fill --choices` once, which fetches up to 20 thumbnails of the pictures SteamGridDB lists for the chosen slot, in at most 20 requests (the next 20 on More). Pinning a SteamGridDB thumbnail to the background, banner or logo runs the same `art fill` once, for the character shown, to get that picture's full size; never at start, on a timer or for a character not on screen. One fill makes at most 12 requests, at most one a second, and follows no redirect: it looks up World of Warcraft by that name at www.steamgriddb.com (once; the answer is kept), asks there for the game's list of pictures of one kind by SteamGridDB's number for the game (each list is kept for 30 days), and downloads the pictures it chooses from SteamGridDB's image site (cdn2.steamgriddb.com). The requests to www.steamgriddb.com send your key, the game's name or number, the kind of picture and which page of its list, asking only for still pictures in PNG, JPEG or WebP, with adult, joke and flashing pictures left out; a picture's request sends the picture's address from that list. Every one of these requests also names the program asking: wowlab and its version. Your key goes to www.steamgriddb.com only, never to the image site; it is kept in wowlab's settings folder, readable by you only, and never shown or logged. Like any request, each carries your IP address. Nothing from your game folder and nothing about your characters is sent. Pictures from your game folder are read from the game's files on your computer and ask nothing, and the page loads every art picture from wowlab itself, never from another site.
- `wowlab addons updates` asks GitHub's API (api.github.com) for the latest releases of the addons you name, or of every addon folder with a known GitHub repository with `--all`, only when you run it, or click it in `wowlab ui`; never at start, on a timer or in the background. One request per repository, one at a time, at most 30 in a run, and a redirect is followed only to another GitHub address wowlab lists. Each request names the repository (its owner and name, which may come from the addon's TOC file or from an addon app's record) and the program asking, wowlab and its version, and carries your GitHub token when you kept one with `wowlab addons key set github`; the token goes to api.github.com only, is kept in wowlab's settings folder, readable by you only, and is never shown or logged. Like any request, each carries your IP address. Nothing else from your game folder is sent: no character, account or realm name, and no addon you did not ask about. `addons updates` downloads and installs nothing. `wowlab addons install` and `wowlab addons update` ask the same way for the release list (`addons install` for one repository, or not at all with `--file`; `addons update` for each addon you name, or every one with `--all`), then download the release's zip archive from GitHub (github.com, which sends it on from release-assets.githubusercontent.com; a redirect to any other address is refused), at most 200 MiB each, only when you run them, or in `wowlab ui` press Show the plan for a release picked under a row's Update…, or for Update all…. The download carries no token and names the program asking, wowlab and its version. The archive is kept in wowlab's data folder, an archive kept already is not downloaded again when GitHub lists its SHA-256, and your game folder changes only after you confirm the plan.
- `wowlab sync` uploads to the companion site you name with `wowlab sync config` (its https address and its public key) or with the setup line you give `wowlab sync setup`, which names the site and asks before anything goes to it, and only there: no redirect is followed. `wowlab sync login` and `wowlab sync setup` send the one-time invite code the site gave you, once, and keep the device token the site answers with in wowlab's data folder, readable by you only and never shown or logged; the token goes only to that site. `wowlab sync` sends, only when you run it and not while sending is paused with `wowlab sync pause`, what is new for each character you opted in with `wowlab sync scopes`, and only the scopes you chose: matches (your figures, the result, who killed you, and your record against each opponent and class), gear_talents (level, class, item ids, enchants, gems and the talent string), binds_macros (how many key bindings and macros, never their text), crew (your crew book, with the ratings and notes you wrote: each player's name, realm, class, level and guild, your record against them, the matches, the prices asked in the Trade channel and what the Spy addon saw; never a chat line, a whisper, a GUID or a combat log line; kept private to you on the site, and sent only for a character you opted into `crew`, which no other scope includes) and reports (the `--json` report of each read command the site's pages show, kept private to you on the site; most are that character's, but some cover the whole game account or this computer: `doctor`, `snap list`, every `addons` report, `sv list`, and `char pvp`, which sends the account's match tallies and fights with your opponents' names). The first send, and every `wowlab sync --show`, prints the whole of what would go and asks first, unless you add `--yes`. Account names, email addresses, BattleTags, GUIDs and your home folder's path are never sent: they are removed from reports, every path in a report is cut to its place in the game folder or a placeholder, and a send that still holds one is stopped. The crew book, ratings and notes included, is sent only under the `crew` scope. `wowlab companion`, every 30 seconds while it runs, is not paused and the game is closed, and `wowlab sync apply`, when you run it, send the device token to that site to fetch the plans you queued there with Apply on my PC, claim each one (so only one of your computers applies it, and give it back when it must wait), and tell it which were applied, with the id of the snapshot taken first, or refused; they send nothing read from your game folder, and nothing on your computer listens for the site. A plan to install or update an addon asks GitHub as above without asking you again: pressing the button on the site was your yes. Each request names the program asking, wowlab and its version, and like any request carries your IP address.
- A link to another site, such as a dressing room or a character's profile, opens in your own browser, and only when you click it, carrying what that page needs: a character's name, realm, region and guild, and game ids such as race, body type, class, level and equipped item and bonus ids. wowlab itself makes no request to it.
<!-- network:end -->

## Platforms

| | Status |
|---|---|
| macOS | **Supported.** CI runs the test suite on macOS, and [a first run on a real Mac install is recorded](docs/handoffs/M13-10-macos.md). |
| Windows | **Paused.** The Windows test suite is paused for now: CI no longer runs the suite on Windows on its own. Nobody has yet run the first-run flow on a real Windows install. |
| Linux | **Untested.** CI runs the test suite on Linux, but there is no native Linux client (Wine or Proton) and nobody has run wowlab against one. |

wowlab is built and tested on Forever on macOS; retail and Windows SavedVariables are untested.

**The guide:** [the wiki](https://github.com/sandgraal/wowlab/wiki) has a page for every command, the safety rules in plain words and the first run step by step. What is planned is on [its Roadmap page](https://github.com/sandgraal/wowlab/wiki/Roadmap); nothing there is promised until it is on `main`.

<!-- The first screen ends here (tests/scripts/test_readme.py). -->

---

## Running it from a clone

Players install a release with the lines under Install. A clone is for trying `main` or for working on wowlab. You need [uv](https://docs.astral.sh/uv/) and git.

<!-- not-run: a source checkout, from the network -->
```bash
git clone https://github.com/sandgraal/wowlab && cd wowlab
uv sync --frozen
uv run wowlab doctor        # finds your install and checks everything
uv run wowlab --help        # every command
```

Every `wowlab …` command on this page and on the wiki works the same from a clone: put `uv run` in front of it. Exit codes: `0` ok, `1` error, `2` usage, `3` refused by the write gate. To work on wowlab itself (the tests, the developer commands, machine setup), see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## How it works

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
    P --> CLI[wowlab CLI and companion]
    G --> CLI
    CLI -- "restore / undo / apply / merge" --> W
    W -- "1. game closed?<br/>2. snapshot first<br/>3. atomic write" --> I
    W --> S
    CLI -- "opted-in summaries" --> Site[the site]
```

Flavor folders, product codes and build numbers are **discovered from your install**, never hard-coded, so wowlab works the same on retail and on *World of Warcraft: Forever*. The site is a web app under `web/` (TypeScript, Next.js, Supabase); it never reads an install, and the parsers stay in Python. The details: [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) (the spec), [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) (every path) and [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) (every file format).

## How it's built

wowlab is written by Claude Code agents coordinated by a *conductor* session, while the owner makes every decision and captures the real test files from the game. Each change is a small ticket with checkable acceptance criteria, and every branch gets an independent review. The files that rewrite your data (the SavedVariables parser and the write gate) get their tests written first by a different agent than the one that writes the code. Test files are real captures from the game, scrubbed of names and identifiers before they are committed. Details: [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md) and [`AGENTS.md`](AGENTS.md).

```
lab/core/    wowlab (imported as wowlab_core): the library, the wowlab CLI and the companion
lab/addon/   the lab-addon, the only Lua, run by the game
web/         the site (TypeScript, Next.js)
scripts/     repository tooling, including the fixture capture and scrub tool
tests/       repository, script, addon and harness tests
docs/        spec, formats, file map, ideas, decisions, backlog, glossary, workflow
.claude/     agent definitions, skills, path rules, guard hooks
```

## Documents

| Document | What it holds |
|---|---|
| [The wiki](https://github.com/sandgraal/wowlab/wiki) | Guides for every command, the safety rules in plain words, a command reference, notes on the Forever beta, a glossary and the roadmap. |
| [`docs/INSTALL.md`](docs/INSTALL.md) | Installing, checking the download, pointing wowlab at your game, and your first run. |
| [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) | The spec: purpose, architecture, every module, testing. |
| [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) | Every path in an install: what it is, who writes it, whether it is safe to edit. |
| [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) | The client file formats, with what real Forever captures showed. |
| [`docs/GLOSSARY.md`](docs/GLOSSARY.md) | WoW and client terms, several of them misleading. |
| [`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md) | The install, wago.tools, and a log of every surprise. |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture decisions (ADRs). |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) · [`docs/BACKLOG.md`](docs/BACKLOG.md) | What is left, and the tickets. |
| [`AGENTS.md`](AGENTS.md) | The constitution: the hard rules, in full. |
| [`SECURITY.md`](SECURITY.md) | Security and privacy reports. |

## License and affiliation

[Apache-2.0](LICENSE). The page `wowlab ui` serves sets its type in fonts that ship inside the package unchanged, under the SIL Open Font License 1.1, whose three texts sit beside the font files: Inter (Copyright 2020 The Inter Project Authors; [`OFL-Inter.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-Inter.txt)), Sora (Copyright 2019 The Sora Project Authors; [`OFL-Sora.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-Sora.txt)) and IBM Plex Mono (Copyright 2017 IBM Corp.; [`OFL-IBMPlexMono.txt`](lab/core/src/wowlab_core/ui/templates/fonts/OFL-IBMPlexMono.txt)).

wowlab is an independent project. It is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and Blizzard Entertainment are trademarks or registered trademarks of Blizzard Entertainment, Inc.; all other names and marks belong to their owners. No game assets or Blizzard code are committed here. This repository previously held a different project, retired on 2026-09-21 (git tag `bronze-final`).

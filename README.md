<p align="center">
  <a href="https://github.com/sandgraal/battlehoned/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sandgraal/battlehoned/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Python 3.12" src="https://img.shields.io/badge/python-3.12-3776AB?logo=python&logoColor=white">
  <a href="https://github.com/sandgraal/wowlab/releases/tag/v0.7.0"><img alt="Current release, v0.7.0" src="https://img.shields.io/badge/release-v0.7.0-2ea44f"></a>
  <a href="LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

<h3 align="center">Know what is in your World of Warcraft folder, change it safely, and see how your battlegrounds went.</h3>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#first-steps">First steps</a> ·
  <a href="#the-battleground-companion">The companion</a> ·
  <a href="#what-it-will-and-will-not-do">Safety</a> ·
  <a href="https://github.com/sandgraal/battlehoned/wiki">The wiki</a>
</p>

*An unofficial tool: not affiliated with or endorsed by Blizzard Entertainment.*

**battlehoned** is a free toolkit for World of Warcraft that runs on your own computer. It reads your game folder, never the game itself. It has three parts that work together or alone:

- **A toolkit for your game folder.** It finds your install, explains what each file in it is and who writes it (and says so when it does not know), takes backups of your settings, addons and saved data, and changes the game's configurable state and puts it back. It lists every character you have played, what is on their action bars, which addons the game may flag as out of date or skip, and what your combat log says about your fights.
- **A companion.** A small background program that watches your combat log and, if you opt in, sends a short summary of each battleground you finish to the site.
- **The site.** A web page that turns those summaries into a recap of each match, your history, how ready you are for your bracket, the opponents you meet and a coach. Where you want a change made (restore a backup, update an addon), you press a button on the site and the companion on your computer makes it, backing up first.

The toolkit works without the site, and makes a network request only when you ask it to. The site and the companion are optional, and nothing is uploaded unless you turn it on.

## Install

Up to v0.7.0 this project was called wowlab, and so was its command. Until the first release under the name battlehoned is out, install v0.7.0 by its own file from GitHub, below, and type `wowlab` where this page says `battlehoned`.

You need [uv](https://docs.astral.sh/uv/); it brings Python 3.12. To try battlehoned without installing it, this downloads it from PyPI, the Python package index, and runs a first check of your game folder:

<!-- not-run: from the network -->
```bash
uvx --python 3.12 battlehoned doctor
```

To install it, so that `battlehoned` works in any new terminal (`uv tool upgrade battlehoned` updates it later, after you quit the companion from its tray icon on Windows; with [pipx](https://pipx.pypa.io/) instead of uv, `pipx install --python python3.12 battlehoned`):

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 battlehoned
```

Or install the release's own file from GitHub, named by its fingerprint:

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 https://github.com/sandgraal/wowlab/releases/download/v0.7.0/wowlab-0.7.0-py3-none-any.whl#sha256=f745d2370596de40a49261d765ea9bc244d559df6d9c738d571d8bdddd2fc163
```

PyPI holds the same two files as the release, byte for byte. The `#sha256=` part is the download's fingerprint, the same as its line in the release's `SHA256SUMS`. `uv tool install` does not check it for you: [the install guide](docs/INSTALL.md) shows how to check the download and install that very file, and what to do when your game is not in the usual place (set `BATTLEHONED_WOW_ROOT`).

## First steps

```bash
battlehoned doctor        # finds your install; on a first run, says what battlehoned will do and offers a first snapshot
battlehoned snap create   # back up your setup before patch day or an addon update
battlehoned char list --summary  # every character you have played, in one table
```

SavedVariables are written by the game only at logout or `/reload`, so battlehoned shows you the previous session, and the game overwrites any edit made to those files while it runs. For the lab-addon, which records what only the game can see (the keys on your action bars, your talents, your scoreboard), run `battlehoned addon install lab`, then log out or `/reload` once; install it with the game closed. `battlehoned char list --summary` lists every character you have played.

Everything is a command, and `battlehoned --help` lists them. [The wiki](https://github.com/sandgraal/battlehoned/wiki) has a page for each. A few more to start with:

```bash
battlehoned char history     # a character's level and item level over time
battlehoned addons check      # which addons the game may flag as out of date or skip
battlehoned binds coach       # what your combat log says about how you use your keys
battlehoned recap             # your battlegrounds, from the combat log
```

To reverse the last change battlehoned made to your game files, run `battlehoned undo`.

The game writes the combat log only while `/combatlog` is on, or while an addon such as the lab-addon has turned logging on. With no log there is nothing for `battlehoned recap` or `battlehoned binds coach` to read.

## The battleground companion

The site is for battleground regulars. Sign-in is with Battle.net, and for now the site is for a small group of invited players. Its pages are:

- **Match recaps**: your damage, healing, killing blows and deaths, who killed you and with what, and your record against each class and each opponent, shown as provisional while the match is still being written to your log and final after. A share link shows your own figures and class counts only.
- **History and readiness**: your matches over time, win rate by battleground and bracket, and how ready you are for your bracket.
- **Opponents and the coach**: the players you meet, kept private to you, and what to change.
- **Characters and crew**: the roster with gear, talents, keybinds, addons and practice, the players you grouped with, and search.
- **3D**: a character's model, from files you open in your own browser. They are never uploaded.

`battlehoned recap` shows the same battlegrounds in your terminal, from your combat log, with nothing sent anywhere. The log has to be switched on in the game first (`/combatlog`). To put them on the site:

Four commands set it up. They need a login at the site, so they are shown here and not as a block to paste:

- `battlehoned sync setup` takes the setup line the site shows you, asks in plain words, and sends nothing until you say yes.
- `battlehoned sync --show` prints everything that would be sent, and asks.
- `battlehoned companion` watches the combat log and sends each match. Stop it with Ctrl-C.
- `battlehoned companion login on` starts it when you log in to this computer (optional; needs the `battlehoned[tray]` extra).

`battlehoned sync` sends only what you opted into for each character: match summaries, gear and talents, a count of your binds and macros (numbers only; their text is not in that switch), reports (which include your key bindings and the full text of your macros, and which setup turns on), and, under its own switch, the crew book. `battlehoned sync log` lists what was sent, and `battlehoned sync pause` stops it. The optional extra `battlehoned[tray]` (macOS and Windows) gives the icon in the menu bar or the system tray, and is also what start at login needs. Install it with `uv tool install "battlehoned[tray]"`, and run `battlehoned companion --tray`. The icon offers Pause or Resume, Sync now, Open the site and Quit.

When you press **Update** or **Restore** on the site, the companion applies it once the game is closed. Your button press is the approval. It goes through the same write gate as any battlehoned change: backup first, and `battlehoned undo` reverses it. The site itself never writes to your computer and nothing on your computer listens for it; the companion asks the site for waiting plans.

## What it will and will not do

- **Reads never write.** Looking at your install never writes to it: no temp, cache or lock file.
- **One write gate.** Every command that changes files in your install asks first (unless you pass `--yes`), refuses while the game is running, and goes through one gate that takes a backup before it writes. `battlehoned undo` reverses the change. Action bars and talents are kept on Blizzard's servers; battlehoned knows them only from the lab-addon's record, and a backup cannot restore them. The game's own settings sync (`synchronizeConfig`, `synchronizeBindings`, `synchronizeMacros`) can also replace restored files at your next login.
- **Nothing is uploaded unless you opt in.** You opt in per character and per kind of data, and battlehoned shows you the whole of what would go before the first send (and any time you run `battlehoned sync --show`); after that, the companion sends each new match without asking again. Other players' names are kept private to you on the site. Account folder names, your email, BattleTag, your home folder's path, absolute paths and raw combat logs are never sent, and the crew book only under its own switch. "What leaves your machine", below, says exactly what does.
- **It never touches the game itself.** No game memory, no injection, no packet capture, no key presses, nothing under `Data/` or in the program files. Addon data is read as data, never run.

<!-- network:begin -->
**What leaves your machine. Only `battlehoned sync` uploads, and only what you opted into: these seven are battlehoned's only network traffic, and no other command makes a request.**

- `battlehoned doctor --check-builds` downloads the public list of game versions from wago.tools, a community-run public site of game data, and looks for your installed versions in it; nothing from your install is sent. Without `--check-builds`, `doctor` makes no network request.
- `battlehoned db2` and `battlehoned looks` download public game data from wago.tools: its list of game versions, and tables for one version at a time. A table request names that version: your installed one, or the one you give with `--build`. `battlehoned names fetch` downloads the tables that name races, classes, specs and professions the same way, for each version you have installed, and only the ones not already downloaded. `battlehoned char model` downloads the tables it needs for your installed version, once, and `battlehoned char upgrades` the item tables it scores with and the item icon tables, once. `battlehoned talents` downloads the talent tables for the version it reads, your installed one or the one you give with `--build`, once; `battlehoned talents char` only with `--fetch`. `battlehoned lookup --fetch` downloads the item and zone tables (ItemSparse and AreaTable) for your installed version, only the ones not already downloaded; without `--fetch`, `battlehoned lookup` makes no network request. `battlehoned db2 fetch` downloads the one table you name, only when you run it: the one the crew commands name when it is missing downloads the game's map table, and the one `battlehoned log practice` names downloads the spell timing table; `battlehoned talents char --fetch` downloads the talent tables, the ones `battlehoned talents` reads; `battlehoned char sim-export` downloads nothing, and names the talent table it reads for `battlehoned db2 fetch`. Each of these requests sends the table's name and a build string, the number of the game version the table is for, and names the program asking: battlehoned, its version and its project page.
- `battlehoned blizzard fetch` asks Blizzard's own API for one character's public profile, gear, guild and portrait address, only when you run it. It asks only with the API client you created at develop.battle.net and gave to `battlehoned blizzard login`: the request names your region, the game and the character's names; the client ID and secret go only to Blizzard's sign-in address; nothing else from your install is sent. Without an API client nothing is asked.
- The picture addresses in battlehoned's reports, item icons on the gear and upgrades rows, profession icons and a character's portrait, point at two sites only, and battlehoned never opens them: whatever shows a report, such as the companion site's pages, loads them in your browser from Wowhead's icon site (wow.zamimg.com) and Blizzard's picture site (render.worldofwarcraft.com). An icon's request names the icon, the game's own name for it, so that site can tell which item or profession you are looking at; a portrait's request is the picture's path Blizzard's API gave for that character, so Blizzard can tell whose portrait you are looking at. A portrait is shown only for a player whose Blizzard profile you fetched. Like any page, each request carries your IP address and any cookies your browser keeps for that site. battlehoned itself sends nothing to either site.
- `battlehoned addons updates` asks GitHub's API (api.github.com) for the latest releases of the addons you name, or of every addon folder with a known GitHub repository with `--all`, only when you run it; never at start, on a timer or in the background. One request per repository, one at a time, at most 30 in a run, and a redirect is followed only to another GitHub address battlehoned lists. Each request names the repository (its owner and name, which may come from the addon's TOC file or from an addon app's record) and the program asking, battlehoned and its version, and carries your GitHub token when you kept one with `battlehoned addons key set github`; the token goes to api.github.com only, is kept in battlehoned's settings folder, readable by you only, and is never shown or logged. Like any request, each carries your IP address. Nothing else from your game folder is sent: no character, account or realm name, and no addon you did not ask about. `addons updates` downloads and installs nothing. `battlehoned addons install` and `battlehoned addons update` ask the same way for the release list (`addons install` for one repository, or not at all with `--file`; `addons update` for each addon you name, or every one with `--all`), then download the release's zip archive from GitHub (github.com, which sends it on from release-assets.githubusercontent.com; a redirect to any other address is refused), at most 200 MiB each, only when you run them, or when the companion applies a plan you queued on the site (below). The download carries no token and names the program asking, battlehoned and its version. The archive is kept in battlehoned's data folder, an archive kept already is not downloaded again when GitHub lists its SHA-256, and your game folder changes only after you confirm the plan.
- `battlehoned sync` uploads to the companion site you name with `battlehoned sync config` (its https address and its public key) or with the setup line you give `battlehoned sync setup`, which names the site and asks before anything goes to it, and only there: no redirect is followed. `battlehoned sync login` and `battlehoned sync setup` send the one-time invite code the site gave you, once, and keep the device token the site answers with in battlehoned's data folder, readable by you only and never shown or logged; the token goes only to that site. `battlehoned sync` sends, only when you run it and not while sending is paused with `battlehoned sync pause`, what is new for each character you opted in with `battlehoned sync scopes`, and only the scopes you chose: matches (your figures, the result, who killed you, and your record against each opponent and class), gear_talents (level, class, item ids, enchants, gems and the talent string), binds_macros (only how many key bindings and macros you have, as two numbers; the bindings and the text of the macros are not in it, they go with reports), crew (your crew book, with the ratings and notes you wrote: each player's name, realm, class, level and guild, your record against them, the matches, the prices asked in the Trade channel and what the Spy addon saw; never a chat line, a whisper, a GUID or a combat log line; kept private to you on the site, and sent only for a character you opted into `crew`, which no other scope includes) and reports (the `--json` report of each read command the site's pages show, kept private to you on the site, and including your key bindings and the full text of your macros; most are that character's, but some cover the whole game account or this computer: `doctor`, `snap list`, every `addons` report, `sv list`, and `char pvp`, which sends the account's match tallies and fights with your opponents' names; `log practice` holds your deaths in the newest combat log, each with the time and length of the fight, what you cast and tried with the game's reasons, the debuffs on you, and what killed you: a creature's name, or only that it was a player). The first send, and every `battlehoned sync --show`, lists what would go (each character's gear, talents, matches and reports, and for a crew book how many players and that it holds other players' names) and asks first, unless you add `--yes`; `battlehoned sync --dry-run --json` prints the whole packet word for word. While `battlehoned companion` runs and sending is not paused, it sends each new or finished match the same way, under the same scopes, without asking each time: a provisional one at most every 15 seconds while a combat log or the lab-addon's saved data changes, and the final one once nothing has changed for 45 seconds. Once the lab-addon's saved data has changed and the game is closed (20 seconds after the last change, and once when it starts), it sends the other scopes you chose the same way, gear and talents, binds and macros, and reports, never while the game runs; a crew book only after `battlehoned sync` has shown it to you. When you turned `battlehoned sync requests on`, it also answers the site's read requests every 30 seconds, even while the game runs: the one thing it does then, and a request only reads. When a report is made, account folder names are removed from it and every path in it is cut to its place in the game folder or a placeholder; a send whose report still holds an email address, a BattleTag, a GUID or your home folder's path is stopped. The crew book, ratings and notes included, is sent only under the `crew` scope. `battlehoned companion`, every 30 seconds while it runs, is not paused and the game is closed, and `battlehoned sync apply`, when you run it, send the device token to that site to fetch the plans you queued there with Apply on my PC, claim each one (so only one of your computers applies it, and give it back when it must wait), and tell it which were applied, with the id of the snapshot taken first, or refused; they send nothing read from your game folder, and nothing on your computer listens for the site. A plan to install or update an addon asks GitHub as above without asking you again: pressing the button on the site was your yes. Each request names the program asking, battlehoned and its version, and like any request carries your IP address.
- A link to another site, such as a dressing room or a character's profile, opens in your own browser, and only when you click it, carrying what that page needs: a character's name, realm, region and guild, and game ids such as race, body type, class, level and equipped item and bonus ids. battlehoned itself makes no request to it.
<!-- network:end -->

## Platforms

| | Status |
|---|---|
| macOS | **Supported.** CI runs the test suite on macOS, and [a first run on a real Mac install is recorded](docs/handoffs/M13-10-macos.md). |
| Windows | **Supported, not yet run by a person on a real PC.** CI runs the test suite on Windows every night. Nobody has yet run the first-run flow on a real Windows install, so the first Windows player is also the first check; `battlehoned doctor` says what it sees. |
| Linux | **Untested.** CI runs the test suite on Linux, but there is no native Linux client (Wine or Proton) and nobody has run battlehoned against one. |

battlehoned is built and tested on Forever on macOS; retail and Windows SavedVariables are untested.

**The guide:** [the wiki](https://github.com/sandgraal/battlehoned/wiki) has a page for every command, the safety rules in plain words and the first run step by step. What is planned is on [its Roadmap page](https://github.com/sandgraal/battlehoned/wiki/Roadmap); nothing there is promised until it is on `main`.

<!-- The first screen ends here (tests/scripts/test_readme.py). -->

---

## Running it from a clone

Players install a release with the lines under Install. A clone is for trying `main` or for working on battlehoned. You need [uv](https://docs.astral.sh/uv/) and git.

<!-- not-run: a source checkout, from the network -->
```bash
git clone https://github.com/sandgraal/battlehoned && cd battlehoned
uv sync --frozen
uv run battlehoned doctor        # finds your install and checks everything
uv run battlehoned --help        # every command
```

Every `battlehoned …` command on this page and on the wiki works the same from a clone: put `uv run` in front of it. Exit codes: `0` ok, `1` error, `2` usage, `3` refused by the write gate. To work on battlehoned itself (the tests, the developer commands, machine setup), see [`CONTRIBUTING.md`](CONTRIBUTING.md).

## How it works

```mermaid
flowchart LR
    I[("Your WoW install<br/>WTF · Interface · Logs")]
    subgraph core["battlehoned"]
      D[install discovery] --> L[layout + file map]
      L --> P["parsers<br/>SavedVariables · WTF · TOC · combat log"]
      G[game data<br/>wago.tools, by build]
      S[(snapshot store)]
      W{{write gate}}
    end
    I -- "read only" --> D
    P --> CLI[battlehoned CLI and companion]
    G --> CLI
    CLI -- "restore / undo / apply / merge" --> W
    W -- "1. game closed?<br/>2. snapshot first<br/>3. atomic write" --> I
    W --> S
    CLI -- "opted-in summaries" --> Site[the site]
```

Flavor folders, product codes and build numbers are **discovered from your install**, never hard-coded. Only the client the author's install reports as Forever has been tested; "Forever" here is that report, not an official product name. The site is a web app under `web/` (TypeScript, Next.js, Supabase); it never reads an install, and the parsers stay in Python. The details: [`docs/LAB_PLAN.md`](docs/LAB_PLAN.md) (the spec), [`docs/LAB_FILE_MAP.md`](docs/LAB_FILE_MAP.md) (every path) and [`docs/LAB_FORMATS.md`](docs/LAB_FORMATS.md) (every file format).

## How it's built

battlehoned is written by Claude Code agents coordinated by a *conductor* session, while the owner makes every decision and captures the real test files from the game. Each change is a small ticket with checkable acceptance criteria, and every branch gets an independent review. The files that rewrite your data (the SavedVariables parser and the write gate) get their tests written first by a different agent than the one that writes the code. Test files are real captures from the game, scrubbed of names and identifiers before they are committed. Details: [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md) and [`AGENTS.md`](AGENTS.md).

```
lab/core/    battlehoned (imported as battlehoned): the library, the battlehoned CLI and the companion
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
| [The wiki](https://github.com/sandgraal/battlehoned/wiki) | Guides for every command, the safety rules in plain words, a command reference, notes on the Forever beta, a glossary and the roadmap. |
| [`docs/INSTALL.md`](docs/INSTALL.md) | Installing, checking the download, pointing battlehoned at your game, and your first run. |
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

[Apache-2.0](LICENSE). Fonts that ship inside the package unchanged are licensed under the SIL Open Font License 1.1, whose three texts sit beside the font files: Inter (Copyright 2020 The Inter Project Authors; [`OFL-Inter.txt`](lab/core/src/battlehoned/ui/templates/fonts/OFL-Inter.txt)), Sora (Copyright 2019 The Sora Project Authors; [`OFL-Sora.txt`](lab/core/src/battlehoned/ui/templates/fonts/OFL-Sora.txt)) and IBM Plex Mono (Copyright 2017 IBM Corp.; [`OFL-IBMPlexMono.txt`](lab/core/src/battlehoned/ui/templates/fonts/OFL-IBMPlexMono.txt)).

battlehoned is an independent project. It is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and Blizzard Entertainment are trademarks or registered trademarks of Blizzard Entertainment, Inc.; all other names and marks belong to their owners. No game assets or Blizzard code are committed here.

<p align="center">
  <img alt="The Battlehoned emblem: a glowing flask in a brass ring" src="docs/images/emblem.png" width="96" height="96">
</p>

<h1 align="center">Battlehoned</h1>

<p align="center"><strong>Help your character become as strong as it can be, for the whole Forever adventure.</strong></p>

<p align="center">
  <a href="https://github.com/sandgraal/battlehoned/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/sandgraal/battlehoned/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#what-it-does-and-does-not-do">Safety</a> ·
  <a href="#help">Help</a> ·
  <a href="https://github.com/sandgraal/battlehoned/wiki">The wiki</a>
</p>

<p align="center">
  <img alt="The top of the Battlehoned home page in its dark theme, with its menu, a banner picture, the headline about seeing how your character is doing, and a gold Sign in with Battle.net button. This is demo data." src="docs/images/site-home.jpg" width="720"><br>
  <sub>Demo data</sub>
</p>

*An unofficial tool: not affiliated with or endorsed by Blizzard Entertainment.*

Battlehoned is a free site and a small app for World of Warcraft Forever. The site shows how your character is doing and what to get next. The app runs on the computer you play on. It reads your game folder, backs up your settings, and sends the site what you say yes to.

## Quick start

You need a Windows PC or a Mac, and a Battle.net account. You do not need to know how to program.

1. **Sign in** at [battlehoned.com](https://battlehoned.com) with Battle.net. Your characters appear, with their level, guild and gear. For a character that has a list, you also see how its gear compares with the best for its level. Nothing is installed.
2. **Add the app.** Close the game. On the site, press **Set up your computer**, then **Make my setup line**. Paste the line into a terminal: PowerShell on Windows, Terminal on a Mac. The site shows where to click. The line installs what is missing, then asks you questions in plain words, one at a time. A few minutes later your keys, macros and backups are on the site too.
3. **Play.** Start the game and play. When you quit the game, the companion sends your gear, keys and macros to the site, as long as it is running. Setup offers to start it each time you log in to your computer.

If your game is not in the usual folder, setup asks where it is. [The install guide](docs/INSTALL.md) has the details, and what to do if something goes wrong.

## What you get

<p align="center">
  <img alt="The gear readiness part of a page for a demo character: a ring showing 77 percent ready against the best gear for level 39, and a Do next list of three items to get, each with the score it adds. This is demo data." src="docs/images/site-gear.jpg" width="720"><br>
  <sub>Demo data</sub>
</p>

- **Gear for your level.** Each character, slot by slot, against the best gear for its level, with the next items to chase. The lists exist for levels 19, 29, 39, 49 and 59 only, and for some specs of the nine classes. A character between two levels is compared with the next list up, and level 60 with 59.
- **Keys and macros.** Every key and macro in one place, with checks on your macros and the macros that are on no action bar. This needs the app, which reads them from your game folder.
- **Backups you can restore.** A copy of your settings, addons and saved data, made before anything changes, and a way to put them back when something breaks. This needs the app. The game's own settings sync can still replace restored keys, macros or settings at your next login.

<p align="center">
  <img alt="The keybinds page for a demo character, with a list of interrupts and defensives and the key each is on, and links to the keys, macros and a cheat sheet. This is demo data." src="docs/images/site-keys.jpg" width="720"><br>
  <sub>Demo data</sub>
</p>

There is more, and none of it is needed to start:

- **Match recaps** for battlegrounds you finish, from your combat log, shown on the site and by `battlehoned recap`.
- **The addon**, which setup puts in the game with your say-so. It records what only the game can see, such as the keys on your action bars and your talents.
- **Crew notes** on players you grouped with. They stay on your computer unless you turn them on for the site.

## What it does and does not do

- **It reads your game folder and does not play for you.** It reads your settings, addons, saved data and combat log. It never presses a key for you, never reads the game's memory, and never changes the game's program files or anything under `Data/`.
- **It changes your game folder only when you say so, and backs up first.** A command shows what it will change and asks. On the site, pressing a button such as Update, Restore or Apply on my PC is your yes: while the companion is running, the app does it the next time the game is closed, without asking again on your computer. A request that waits more than 24 hours expires. Either way it refuses while the game is running and takes a backup before it writes, and `battlehoned undo` puts things back. Action bars and talents are kept on Blizzard's servers, so a backup cannot restore them.
- **Nothing about you leaves your computer until you say yes.** You choose per character and per kind of data. The first send shows you a short list of what goes. `battlehoned sync log` lists each send, when and how much, not its content, and `battlehoned sync pause` stops sending. Other players' names are kept private to you on the site. The companion also asks the site whether a request is waiting for it, such as a restore you asked for.
- **A few commands fetch public data when you run them.** The game version goes to wago.tools, the addons you ask about go to GitHub, and a character's first and second name and region go to Blizzard. Nothing else from your game folder is sent. Once you have downloaded the game's item data, in setup or with a gear command, battlehoned also keeps the game's data current from wago.tools by itself, after an update of the game or of battlehoned, for the games whose reports you send. [The full list of every request the app can make](docs/NETWORK.md) says what each one carries.

## Help

- In PowerShell (Windows) or Terminal (Mac), type `battlehoned doctor` and press Enter. It finds your game and says what it sees. If setup stopped half way, type `battlehoned setup` and press Enter: it picks up where it stopped.

```bash
battlehoned doctor
```

- [The wiki](https://github.com/sandgraal/battlehoned/wiki) has a page for each task and for each command.
- [The install guide](docs/INSTALL.md) covers other ways to install, checking a download, and a game folder in an unusual place.
- To report a problem or ask a question, [open an issue](https://github.com/sandgraal/battlehoned/issues/new/choose). Do not post your setup line or anything from your account folder. A security problem goes by the route in [`SECURITY.md`](SECURITY.md).
- To update, type `uv tool upgrade battlehoned` and press Enter. On Windows, quit the companion from its tray icon first. [The install guide](docs/INSTALL.md) has the details.
- Battlehoned is built and tested on Forever, on a Mac. Other versions of the game are untested. Nobody has run it on a real Windows PC yet, so if something does not match this page, tell us.

## Contributing

Bug reports and fixes are welcome. [`CONTRIBUTING.md`](CONTRIBUTING.md) says how to set up, run the tests and send a change.

## How it is built

The app is a Python program (the command is `battlehoned`). The site is a web app under `web/`. The addon is the only Lua, and only the game runs it. Every file the app reads is read as data, and nothing in a game folder is ever run. Changes to a game folder go through one write gate. The code is written by AI agents, each change is reviewed, and the owner decides what goes in and tests it in the game.

The details for developers are in [`docs/`](docs/): the [plan](docs/LAB_PLAN.md), the [file formats](docs/LAB_FORMATS.md), a [map of every file in a game folder](docs/LAB_FILE_MAP.md), the [decisions](docs/DECISIONS.md) and the [rules](AGENTS.md).

## License and affiliation

[Apache-2.0](LICENSE). Fonts that the site serves unchanged are licensed under the SIL Open Font License 1.1, whose three texts sit beside the font files: Inter (Copyright 2020 The Inter Project Authors; [`OFL-Inter.txt`](web/public/fonts/OFL-Inter.txt)), Sora (Copyright 2019 The Sora Project Authors; [`OFL-Sora.txt`](web/public/fonts/OFL-Sora.txt)) and IBM Plex Mono (Copyright 2017 IBM Corp.; [`OFL-IBMPlexMono.txt`](web/public/fonts/OFL-IBMPlexMono.txt)).

Battlehoned is an independent project. It is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft and Blizzard Entertainment are trademarks or registered trademarks of Blizzard Entertainment, Inc.; all other names and marks belong to their owners. No game assets or Blizzard code are committed here.

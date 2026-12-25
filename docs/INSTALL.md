# Installing battlehoned and your first run

This page is for players. It covers getting battlehoned onto your computer,
pointing it at your World of Warcraft install, and what happens the first
time you run `battlehoned doctor`. Machine setup for developing battlehoned is in
[`SETUP.md`](SETUP.md).

## What battlehoned will and will not do

The first run prints this too, before it does anything else (ADR-0031):

- **It reads your install and writes nothing there**: no temporary, cache
  or lock file. One side effect to know about: if a sync service (OneDrive,
  Dropbox, iCloud Drive) keeps some of your files online-only, reading one
  makes the service download it.
- **Only nineteen commands change files in your install:** `snap restore`,
  `undo`, `profile apply`, `sv merge`, `macros fix`, `binds coach --apply`, `addon install`,
  `addon remove`, `crew forget`, `crew rate`, `crew note`, `crew send`,
  `addons disable`, `addons enable`, `cvar set`, `sv remove-orphans`,
  `addons install`, `addons update` and `move`.
  A command shows what it will change and asks first (unless you pass
  `--yes`). On the site, pressing a button such as Update, Restore or
  Apply on my PC is your yes: while the companion is running, the app does it
  the next time the game is closed, without asking again on your computer. A
  request that waits more than 24 hours expires. Either way it refuses while
  the game is running and takes a snapshot before it writes, so
  `battlehoned undo` can put things back.
- **It never changes the game itself.** It never changes a program file or
  anything under `Data/` (a few commands read there), and it never reads the
  game's memory, touches the game's network traffic or presses a key.
  It never runs code from your files: SavedVariables are read as data.
- **Its own files stay in its own folder.** Snapshots, the record of every
  change and downloaded game tables live in battlehoned's data folder, never in
  your install. `battlehoned doctor` prints where that is.

What leaves your computer, and nothing else, is listed on one page:
[`NETWORK.md`](NETWORK.md).

## Platforms

battlehoned is developed on macOS. **Windows is supported, and not yet run by a
person on a real PC**: CI runs the test suite on Windows every night, but
nobody has run the first run below on a real Windows install. The first
Windows player is the first check, so if something here does not match what
you see, say so. Linux is **untested**: a
platform is called supported with no caution only when CI runs the test suite
on it and a person has run the first run below on a real install of it
(ADR-0031); Windows has the first and not yet the second.
There is no native Linux client, so a Linux install means Wine, Lutris or
Proton; battlehoned finds those only when you point it at them.

## Getting battlehoned

You need [uv](https://docs.astral.sh/uv/). It brings Python 3.12 with it.

**On Windows**, open PowerShell (Start menu, type `powershell`) and, if `uv` is
not installed yet, run uv's own installer line from
[its page](https://docs.astral.sh/uv/getting-started/installation/), then close
the window and open a new one so the new command is found. Then
`uv tool install --python 3.12 battlehoned` below works as written, and `battlehoned doctor`
shows what battlehoned found. For the icon in the system tray, and to start it when
you log in to Windows, install `uv tool install --python 3.12 "battlehoned[tray]"`
instead; `battlehoned companion login on` then starts it at each login with no console window, and
what it would print goes to `companion.log` in `%LOCALAPPDATA%\battlehoned\battlehoned\` (`battlehoned companion
login show` says why it last stopped). To upgrade, first right-click the companion's tray icon, choose Quit and wait until the icon is gone (Windows
does not replace a program while it runs, so the upgrade would stop with
"Access is denied"), then run `uv tool install --python 3.12 --upgrade "battlehoned[tray]"`,
then `battlehoned setup` to start it again. battlehoned reads only; it changes your game folder only through the
steps it asks you to confirm, and never while the game is running.

battlehoned is installed from PyPI (or from a release's wheel), on every
platform. There is no Mac app and no Windows app.

Up to v0.7.0 this project was called wowlab, and so was its command. The first release under the name battlehoned is v0.8.0. What the addon saved before the rename stays on disk, and battlehoned still reads it.

**If you used v0.7.0**, first install v0.8.0 or later:
`battlehoned move` exists only once that is installed. Then bring your
data over once, before you use battlehoned for
anything else and before you start the game with the new addon: quit the old
companion, close the game, and run `battlehoned move`.
It copies your site login, crew book, snapshots and settings to battlehoned's own
folder, moves the addon and its records to the new name, and replaces the entry
that starts the companion at login. Until you run it, the new addon starts with no
records. It shows the plan and asks once. The old
folder and the old saved files stay where they are, and `battlehoned undo` puts the
game folder back. Running it again does nothing more. When all is well,
`uv tool uninstall wowlab` removes the old command.

**From PyPI.** battlehoned is on PyPI, the Python package index, under the
name `battlehoned`. For a quick check of what battlehoned sees, in the
terminal and without installing it, run `uvx --python 3.12 battlehoned doctor`.
To install it, run
`uv tool install --python 3.12 battlehoned`; later, `uv tool upgrade battlehoned`
updates it to the newest release. `--python 3.12` keeps battlehoned on the Python
it is developed on. Without it, uv uses a Python 3.12 or later that it
finds on your computer, and downloads one when it finds none.

With [pipx](https://pipx.pypa.io/) instead of uv, run
`pipx install --python python3.12 battlehoned`, and `pipx upgrade battlehoned` later.
pipx does not download Python: battlehoned needs Python 3.12, so
`python3.12` has to be installed already.

PyPI's files are the release's files. The release workflow
uploads to PyPI the very wheel and sdist it built for the GitHub release,
after checking their SHA-256 against the values it recorded when it built
them. To compare for yourself, open `https://pypi.org/pypi/battlehoned/<version>/json` (for
example `https://pypi.org/pypi/battlehoned/0.8.3/json`): under `urls`, each file
has its `filename` and, under `digests`, its `sha256`. Each must equal
that file's line in the release's `SHA256SUMS`. For
v0.8.3 they do: the wheel's is `37d43a7b…`, the sdist's `0ffc018d…`. Because
the bytes are the same, the `gh attestation verify` check below works on a
wheel downloaded from PyPI too.

PyPI also keeps its own signed attestation for each file, made when the
release workflow uploaded it. It names the workflow `release.yml` and the repository, `sandgraal/battlehoned` from v0.8.0 on, and is at
`https://pypi.org/integrity/battlehoned/<version>/<file name>/provenance`.
For v0.7.0 it names the repository `sandgraal/wowlab`, as the repository was then called, and is at the
same kind of address under the project's old name.

**From a release.** The current release is v0.8.3. This line installs its
wheel, named by its fingerprint:

<!-- not-run: an install, from the network -->
```bash
uv tool install --python 3.12 https://github.com/sandgraal/battlehoned/releases/download/v0.8.3/battlehoned-0.8.3-py3-none-any.whl#sha256=37d43a7bf68637a7e7ec8d7d62c5975e4a50f8f9c3eafe4c11aa9c51de0cfea0
```

Its release page
(https://github.com/sandgraal/battlehoned/releases/tag/v0.8.3) carries the wheel,
the sdist and `SHA256SUMS`. To check a download,
put the wheel, the sdist and `SHA256SUMS` in one folder and run `sha256sum -c SHA256SUMS --ignore-missing` (on macOS
`shasum -a 256 -c SHA256SUMS --ignore-missing`); each file has to print
`OK`. (`--ignore-missing` skips the lines of files you did not
download.) On Windows run
`Get-FileHash -Algorithm SHA256 <file>` in PowerShell for each file and
compare the hash with its line in `SHA256SUMS`. The release workflow builds
every file from the tagged commit, and the repository's tag rules let only
the owner create a `v*` tag (`docs/handoffs/M13-03.md`).

The install line ends in `#sha256=` and the wheel's SHA-256. Nobody types
that hash. The release workflow hashes the
wheel it has just built (the same file that goes into `SHA256SUMS` and onto
the release page) and writes the install line, hash included, into the
release notes, and the line above is copied from there. `uv tool install`
does not check the hash itself (uv 0.12 and 0.13 install the wheel even when
it is wrong), and checking a file you downloaded says nothing about the copy
`uv tool install <address>` downloads again. So the line tells you which
file it means; it does not prove you got that file.

**The checked install, in three steps.** To install exactly the file you
checked:

1. Download the wheel, the sdist and `SHA256SUMS` from the release page into
   one empty folder, and open a terminal there.
2. Check them. Run `sha256sum -c SHA256SUMS --ignore-missing` (macOS:
   `shasum -a 256 -c SHA256SUMS --ignore-missing`; Windows: `Get-FileHash`
   as above); each file has to print `OK`. (`--ignore-missing` skips the
   lines of files you did not download.) Then check where the wheel was
   built (next paragraph):

   <!-- not-run: needs the network -->
   ```bash
   gh attestation verify battlehoned-<version>-py3-none-any.whl \
     --repo sandgraal/battlehoned \
     --signer-workflow sandgraal/battlehoned/.github/workflows/release.yml \
     --source-ref refs/tags/v<version>
   ```

   v0.7.0 was signed when the repository was still called `sandgraal/wowlab`,
   and its wheel is named `wowlab-0.7.0-py3-none-any.whl`. Check that file by
   that name, and if the check refuses it under the new repository name, put
   the old name in both `--repo` and `--signer-workflow`.

3. Install the file you checked, not the address:

   <!-- not-run: an install, from the network -->
   ```bash
   uv tool install --python 3.12 ./battlehoned-<version>-py3-none-any.whl
   ```

Replace `<version>` with the release's version, for example `0.8.3`.

**Check where a release was built.** The wheel and the sdist each carry a signed build-provenance attestation:
a record, signed through Sigstore and kept on GitHub, that names the
repository, the workflow, the tag and the commit that built the file. The
command in step 2 needs the [GitHub CLI](https://cli.github.com/),
installed and signed in. `--signer-workflow` requires the signature to come
from battlehoned's release workflow and `--source-ref` requires the build to be
of that release's tag; with them the command prints
`Verification succeeded!`, or fails if the file was changed or was built
anywhere else. (With `--repo` alone it would accept a file signed by any
workflow in the repository.)

**From source**, if you want the development version:

<!-- not-run: a source checkout, from the network -->
```bash
git clone https://github.com/sandgraal/battlehoned
cd battlehoned
uv sync --frozen
uv run battlehoned doctor
```

From a source checkout every command is `uv run battlehoned …`. The examples
below write `battlehoned …`.

**If `battlehoned` is not found** after `uv tool install` reported success, the
folder uv puts its commands in is not on your `PATH` yet (uv warns about
this as it installs). Run `uv tool update-shell`, then open a new terminal.

## Pointing battlehoned at your install

The install folder is the one that holds `.build.info`, with the flavor
folders inside it: one per game product you have installed (retail, a
Classic, a PTR or a beta…), named like `_name_`. The names are not fixed:
a beta's folder is renamed when it launches, which is why battlehoned reads
them from the install instead of assuming them.

To find the folder, open the Battle.net launcher, choose the game, open
its settings menu and pick "Show in Finder" (macOS) or "Show in Explorer"
(Windows). On a Mac `.build.info` is a hidden file: press Cmd-Shift-. in
Finder to show hidden files.

Without help, battlehoned looks in these folders:

- macOS: `World of Warcraft` in `/Applications`, `/Applications/Games`,
  `/Games`, `~/Applications`, `~/Games` and `/Users/Shared`, then on each
  volume under `/Volumes` (by name, and only when none of those holds it):
  at its top, in its `Applications` and in its `Games`
- Windows: `World of Warcraft` at the top of each drive, then under
  `Program Files (x86)`, `Program Files` and `Games`, the system drive first

The first install found is used, and battlehoned says which folder it took.
When it finds none, it lists every folder it looked in.

On Linux there is no default: the game runs under Wine, Lutris or
Proton, inside a Windows-style folder tree called a prefix, and battlehoned
does not search prefixes. These are the places such installs usually are;
yours may differ, and the folder you want is the `World of Warcraft`
folder that holds `.build.info`:

- Wine: `~/.wine/drive_c/Program Files (x86)/World of Warcraft`
- Lutris (its Battle.net installer): `~/Games/battlenet/drive_c/Program Files (x86)/World of Warcraft`
- Steam with Proton (Battle.net added as a non-Steam game):
  `~/.local/share/Steam/steamapps/compatdata/<number>/pfx/drive_c/Program Files (x86)/World of Warcraft`,
  where `<number>` is the id Steam gave the shortcut; with Steam from
  Flatpak, the same path under `~/.var/app/com.valvesoftware.Steam/.local/share/Steam/`

To search your home folder for it:

<!-- not-run: searches your own folders, not a battlehoned command -->
```bash
find ~ -name .build.info -path '*World of Warcraft*' 2>/dev/null
```

The folder that line prints, without `/.build.info`, is the install folder.

If yours is somewhere else, name it for one command with `--root`:

```bash
battlehoned doctor --root "/path/to/World of Warcraft"
```

or for every command with `BATTLEHONED_WOW_ROOT`:

<!-- not-run: sets a variable on your own machine -->
```bash
# macOS or Linux (add it to your shell's profile to keep it)
export BATTLEHONED_WOW_ROOT="/path/to/World of Warcraft"
```

<!-- not-run: sets a variable on your own machine -->
```powershell
# Windows PowerShell, this window only
$env:BATTLEHONED_WOW_ROOT = "D:\Games\World of Warcraft"
# or kept for new windows
setx BATTLEHONED_WOW_ROOT "D:\Games\World of Warcraft"
```

`--root` wins over `BATTLEHONED_WOW_ROOT`. When battlehoned finds no install,
`battlehoned doctor` lists where it looked and prints these same instructions.

## Your first run

Run `battlehoned doctor`. A run is a first run while battlehoned's store holds no
snapshot of this install. It goes like this:

1. **What battlehoned will and will not do**, as above, before anything else.
2. **The usual report**: the install, each flavor and its version, your
   server-sync settings, whether the game is running, and the state of the
   snapshot store. Whether wago.tools lists each version is checked only
   with `--check-builds`.
3. **What a first snapshot would hold**, for each flavor: the `WTF`,
   `Interface` and `Fonts` folders (the same ones `battlehoned snap create`
   takes), how many files, how big, and an estimated time. The estimate is
   on the slow side on purpose. Anything unusual is said here, before any
   snapshot is taken (see below).
4. **The offer.** In a terminal, battlehoned asks whether to take the snapshot
   (the default answer is no). With several flavors installed, if the
   game is running, or battlehoned cannot tell, it says so first; then it lists
   the flavors with their product code and version and asks which one;
   pressing Enter takes none. If the game is running, or battlehoned cannot
   tell, it asks yes or no after that too.
5. **The snapshot**, into battlehoned's own store, of one flavor. Nothing is
   written into your install. If other flavors are installed, battlehoned names
   each with the command that snapshots it
   (`battlehoned snap create --flavor <folder>`).
6. **The check**: `battlehoned snap verify` runs on the store and re-hashes
   every stored file.
7. **How to undo**, as the last line. The first run changes nothing in your
   install, so there is nothing to undo yet. The line names the snapshot
   and what it holds: only those of `WTF`, `Interface` and `Fonts` that
   were there as folders, as they were on disk, with SavedVariables (as of
   your last logout or `/reload`) when `WTF` is one of them. If `WTF` is a
   link, the line says so: the link is recorded, not followed, and its
   settings and SavedVariables are not in the snapshot.
   `battlehoned snap restore <id> --dry-run` shows what restoring it would
   change. A restore writes back the files it holds that changed since
   (client-written backups such as `.lua.bak` are skipped unless named
   with `--paths`); it does not remove files added since. It asks first
   (unless you pass `--yes`). `battlehoned undo` reverses any later change
   battlehoned makes. With server sync on (`battlehoned doctor` shows the settings),
   the server may replace bindings, macros and settings at your next login
   whatever a restore put back.

The offer is made on every run until the store holds a snapshot of this
install; from then on, `battlehoned doctor` is the plain report again. Use
`battlehoned snap create` for later snapshots.

Options for the first run:

| Option | What it does |
|---|---|
| `--yes` | Take the snapshot without asking. With several flavors, add `--flavor`. |
| `--flavor <folder>` | The flavor to snapshot, as `battlehoned doctor` lists it. |
| `--check-builds` | Ask wago.tools whether it lists each installed version. Without it, `doctor` makes no network request. (`--offline` is still accepted, does nothing, and says so.) |
| `--json` | Print the report as JSON (the `DoctorReport` model; its `first_run` field holds the first-run part). Never asks: without `--yes` no snapshot is taken. |

When input is not a terminal (a script, a pipe) and `--yes` is not given,
battlehoned does not ask and takes no snapshot; it prints the command that
would.

### Things the first run tells you about

- **A synced WTF folder.** If WTF sits inside OneDrive or Dropbox, or in a
  folder Syncthing syncs, battlehoned says so and carries on; it never refuses.
  This is a guess from heuristics, not a certainty: it goes by folder
  names (`OneDrive…`, `Dropbox…`) and by the marker files the services
  leave (`.stfolder`, a `.dropbox` file). iCloud Drive and Google Drive are
  not recognised. A sync service can leave online-only placeholders and
  conflict copies, and it copies whatever a later restore puts back to
  your other computers.
  - *Online-only files* are counted. Reading them for a snapshot makes the
    service download them; the estimate does not include that download,
    and the snapshot fails for any file the service cannot fetch.
    Online-only *folders* are named and not listed, since listing one
    would download it.
  - *Conflict copies* by Dropbox and Syncthing are listed by name and
    snapshotted like any other file; battlehoned does not merge them. OneDrive's
    conflict copies cannot be told apart from ordinary files.
- **Links.** A symlink, or on Windows a junction, in WTF, Interface or Fonts
  is listed with where it points. Snapshots record the link and never
  follow it, so the files behind it are not in the snapshot. If WTF itself
  is a link (a common way to sync settings), the first run says that your
  settings and SavedVariables are not in the snapshot, and to back up the
  folder it points to yourself. The same holds for a flavor folder: a
  `_retail_` (or any `_..._` folder) that is a symlink or a junction is not
  followed and not taken as a flavor, even though the game reads through it
  like a folder.
  `battlehoned doctor` and `battlehoned install show` name it with where it points;
  nothing in it is read or snapshotted, so back up the folder it points to
  yourself. An install folder you reach through a link (the path you pass
  to `--root`, or one of its parent folders) is fine: only links inside the
  install are not followed.
- **A large snapshot.** The size and estimated time are always printed
  before the snapshot; a large one (a gigabyte, or a minute or more) is
  called out.
- **Several flavors.** Each is listed with its product code, version,
  size and estimate, and you choose which to snapshot (`--flavor` with
  `--yes`).
- **The game running.** battlehoned says so plainly and names the client it
  found. A snapshot only reads, so it can still be taken, exactly as
  `battlehoned snap create` takes one, but your SavedVariables on disk are from
  your last logout or `/reload`, and the game writes over them when you
  next log out, `/reload` or exit. On Windows, a file the game holds open
  may not be readable; if the snapshot fails, close the game and run it
  again. battlehoned checks again right before the snapshot, so a game started
  while it waited for your answer is still recorded. Commands that change
  files refuse until the game is closed.

## Where battlehoned keeps its files

In the platform's user data folder, never in your install:

- macOS: `~/Library/Application Support/battlehoned/`
- Windows: `%LOCALAPPDATA%\battlehoned\battlehoned\`
- Linux: `~/.local/share/battlehoned/`

Snapshots, and the journal of every change made through the write gate,
are under `store/` in that folder; `battlehoned doctor` prints the exact path.
`battlehoned snap rm <id>` removes a snapshot, after showing the plan and
asking. A snapshot taken just before one of your changes is refused
unless you add `--break-undo`; for your most recent change, `battlehoned undo`
then can no longer reverse it. `battlehoned snap gc` then removes the stored files that no
snapshot needs, after asking; files stored in the last hour stay until a
later run.

## Undo, in one place

- `battlehoned undo` reverses the most recent change battlehoned made to your install
  (a restore, a profile apply, a merge, an addon install or remove).
- `battlehoned snap restore <id>` puts files back from a snapshot (`--dry-run`
  shows the plan first); `battlehoned snap list` shows your snapshots. A
  whole restore also leaves out the screenshots in a snapshot taken with
  `snap create --screenshots`. battlehoned never writes `Screenshots/`, not even
  with `--paths`. They stay in the snapshot, and the plan counts them and
  names the first ten that differ from the disk, are missing, or could not
  be read (`Screenshots/` now a link).
- **After the launch rename.** A snapshot goes back only into the folder it
  was taken of, unless you name another. When a beta launches, the game's
  folder gets a new name; you do not rename it yourself. Start the launched
  game and log in once with each character you want settings for, so its
  account, realm and character folders exist, and quit it. Then
  `battlehoned snap restore <id> --into-flavor <new folder>` puts the snapshot
  into the new folder, and `battlehoned profile apply <name> --into-flavor <new folder>`
  does the same for a profile. `--into-root <path>` restores into another
  install folder on this machine (a reinstall somewhere else, or a second
  install). To carry a snapshot to another computer,
  `battlehoned snap export <id> <file>` writes it into one file (outside any
  install), and `battlehoned snap import <file>` on the other computer adds it to
  that computer's snapshots once every file in it has passed its check;
  then restore it there with `--into-root`. The plan
  names both folders and which account folder under `WTF/Account/` goes
  where. When the snapshot and the target each have one account folder they
  are paired for you; otherwise say which goes where with
  `--map-account <snapshot's folder>=<target's folder>`, once for each
  account folder the snapshot holds (the target's may be a new one). A
  folder there that is no account folder (no character folder in it) goes
  back under its own name, and the plan says so. Per-character settings go
  only to the character folder of the same realm and character name: a
  character that has another realm or name in the new folder gets nothing
  from them. Applied to another folder, a profile deletes the files under
  its folders that are in the target but not in the profile; the plan
  lists them as "in the target folder, not in the profile". `--paths`
  names files as `battlehoned snap show <id>` lists them.
- Both go through the same write gate: the game must be closed, a snapshot
  is taken first, and you are asked before anything is written.

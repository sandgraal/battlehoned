# wowlab

wowlab is a toolkit for your own World of Warcraft install. It runs on your
computer and reads the game folder there: what every file is, your
characters as of their last logout, your keybinds, macros and addons. It
backs up your settings and can put them back.

- **Read-only unless you ask.** Any command that changes a file shows you
  the change and asks first. It takes a backup before it writes anything,
  and `wowlab undo` reverses the change.
- **Nothing is uploaded.** wowlab goes online only to download public game
  tables, to ask Blizzard for a character's public profile with your own
  API client: each on a command. The project README lists every request.
- **The game itself is never touched.** wowlab never reads the game's
  memory and never edits the game program or its data files.

## Install

You need [uv](https://docs.astral.sh/uv/). Then run:

```
uv tool install --python 3.12 wowlab
wowlab doctor
```

`wowlab doctor` finds your install and tells you what wowlab can do with it.
`wowlab snap create` saves a backup of your setup.

With [pipx](https://pipx.pypa.io/) instead of uv, run `pipx install --python python3.12 wowlab`.
Install from PyPI as above, or
install a release's own wheel from the
[releases page](https://github.com/sandgraal/wowlab/releases), which also
shows how to check that a download is the one wowlab's release workflow
built. Windows is supported, with the caution in the platform table of the
main README: nobody has yet run it on a real Windows PC.

## More

The full guide, the list of commands and the platform notes are in the
[project README](https://github.com/sandgraal/wowlab#readme). Licensed under
Apache-2.0.

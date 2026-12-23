# battlehoned

battlehoned is a toolkit for your own World of Warcraft install. It runs on your
computer and reads the game folder there: what every file is, your
characters as of their last logout, your keybinds, macros and addons. It
backs up your settings and can put them back.

- **Read-only unless you say so.** A command that changes a file shows you
  the change and asks first. If you connect this computer to the site,
  pressing a button there, such as Update or Restore, is your yes. Either
  way it takes a backup before it writes to the game folder, and
  `battlehoned undo` reverses the change.
- **Nothing about you is uploaded until you say yes.** If you connect it to
  [battlehoned.com](https://battlehoned.com), it sends what you opted into.
  A few commands also fetch public data when you run them.
  [The full list of every request](https://github.com/sandgraal/battlehoned/blob/main/docs/NETWORK.md)
  says what each one carries.
- **The game itself is never touched.** battlehoned never reads the game's
  memory and never edits the game program or its data files.

## Install

You need [uv](https://docs.astral.sh/uv/). Then run:

```
uv tool install --python 3.12 "battlehoned[tray]"
battlehoned setup
```

`battlehoned setup` finds your game, adds the addon and connects this computer
to the site, one question at a time. To use battlehoned without the site, run
`battlehoned doctor` instead: it finds your install and says what it can do.
`battlehoned snap create` saves a backup of your setup.

With [pipx](https://pipx.pypa.io/) instead of uv, run `pipx install --python python3.12 battlehoned`.
Install from PyPI as above, or
install a release's own wheel from the
[releases page](https://github.com/sandgraal/battlehoned/releases), which also
shows how to check that a download is the one battlehoned's release workflow
built. Windows is supported, with the caution in the Platforms part of
[`docs/INSTALL.md`](https://github.com/sandgraal/battlehoned/blob/main/docs/INSTALL.md): nobody has yet run it on a real Windows PC.

## More

The full guide, the list of commands and the platform notes are in the
[project README](https://github.com/sandgraal/battlehoned#readme). Licensed under
Apache-2.0.

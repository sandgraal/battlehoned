"""names: what this project is called where the name decides something, and
what it was called before 2026-12-22 (M30-14, ADR-0050).

The project was named `wowlab` and its addon `WowLab`. This is the one place
that spells the old names. Two kinds of code need them: readers of what was
written before the rename (the addon's saved data in the game folder, in
snapshots and in real captures), and whatever refuses, warns about or leaves
out a file or a value by its name. That second kind takes both names always:
with one, the other passes unseen.

Nothing old is written, and no old command, environment variable or folder is
looked for here; the one-time move is what looks for them.

Imports nothing of the package, so every module may import it.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Final

__all__ = [
    "ADDONS",
    "CREW_VARIABLES",
    "LAB",
    "OLD_COMMAND",
    "OLD_DISTRIBUTIONS",
    "OLD_ENV_PREFIX",
    "OLD_LAB",
    "OLD_LOGIN_LABEL",
    "OLD_LOGIN_VALUE",
    "OLD_MCP_SERVER",
    "OLD_PACKAGE",
    "OLD_STATE_FORMAT",
    "OLD_UPGRADES_FILE",
    "OLD_USER_FOLDER",
    "USER_FOLDER",
    "AddonNames",
    "is_addon",
    "is_saved_file",
    "newest_saved",
    "saved_names",
    "saved_paths",
    "value_of",
]

USER_FOLDER: Final = "battlehoned"
"""The one folder name under the user's data and config folders."""


@dataclass(frozen=True)
class AddonNames:
    """The lab-addon's names: its folder, and its saved data's file and variables."""

    addon: str

    @property
    def file(self) -> str:
        return f"{self.addon}.lua"

    @property
    def account(self) -> str:
        return f"{self.addon}DB"

    @property
    def character(self) -> str:
        return f"{self.addon}CharDB"

    @property
    def crew(self) -> str:
        """The crew book: other players' names."""
        return f"{self.addon}CrewDB"

    @property
    def desk(self) -> str:
        """The records for the in-game tooltip: other players' names."""
        return f"{self.addon}DeskDB"

    @property
    def variables(self) -> tuple[str, ...]:
        return (self.account, self.character, self.crew, self.desk)


LAB: Final = AddonNames("Battlehoned")
OLD_LAB: Final = AddonNames("WowLab")
ADDONS: Final = (LAB, OLD_LAB)
"""Newest first: where both are found, the first is the one to read."""

CREW_VARIABLES: Final = (LAB.crew, LAB.desk, OLD_LAB.crew, OLD_LAB.desk)
"""Every variable of the lab-addon that holds other players."""

# What the one-time move looks for and replaces.
OLD_USER_FOLDER: Final = "wowlab"
OLD_LOGIN_LABEL: Final = "io.github.sandgraal.wowlab.companion"
OLD_LOGIN_VALUE: Final = "wowlab companion"
OLD_MCP_SERVER: Final = "wowlab"
OLD_COMMAND: Final = "wowlab"
OLD_PACKAGE: Final = "wowlab_core"
OLD_ENV_PREFIX: Final = "WOWLAB_"

# Read beside the new word, never written.
OLD_DISTRIBUTIONS: Final = ("wowlab", "wowlab-core")
OLD_STATE_FORMAT: Final = "wowlab-desired-state"
OLD_UPGRADES_FILE: Final = "twink.toml"


def is_addon(folder: str) -> bool:
    """Whether an addon folder is the lab-addon's, by either name in any case."""
    return folder.casefold() in {n.addon.casefold() for n in ADDONS}


def is_saved_file(name: str) -> bool:
    """Whether a file name is the lab-addon's saved data, by either name in
    any case (never the game's `.bak` of it)."""
    return name.casefold() in {n.file.casefold() for n in ADDONS}


def newest_saved(names: Iterable[str]) -> AddonNames:
    """Which of the addon's names the files in one folder are read by: the
    new one when any file has it, else the old one."""
    found = {n.casefold() for n in names}
    return LAB if LAB.file.casefold() in found else OLD_LAB


def saved_names(assigned: Iterable[str]) -> AddonNames:
    """The names a saved data file uses, from the variables it assigns: the
    old ones only when it assigns one of them and none of the new ones."""
    found = set(assigned)
    if found.isdisjoint(LAB.variables) and not found.isdisjoint(OLD_LAB.variables):
        return OLD_LAB
    return LAB


def saved_paths(path: str) -> tuple[str, ...]:
    """Where the file at `path` (`/`-separated) can be held in a record of the
    game folder made before or after the rename, newest name first: `path`
    itself and, for the lab-addon's saved data, the same place under its
    other name."""
    folder, slash, name = path.rpartition("/")
    if not is_saved_file(name):
        return (path,)
    return tuple(
        path if n.file.casefold() == name.casefold() else f"{folder}{slash}{n.file}" for n in ADDONS
    )


def value_of(values: Mapping[str, object], variable: str) -> object:
    """The value of one of `LAB`'s variables in a file read as data, under
    the name that file uses; None when it holds none."""
    names = saved_names(values)
    return values.get(names.addon + variable.removeprefix(LAB.addon))

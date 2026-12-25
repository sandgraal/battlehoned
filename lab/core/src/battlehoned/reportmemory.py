"""What each report the companion sent was made from (M31-29), so that a start
with nothing changed builds no report again.

A report is one command run for one opted-in character. Skipping one wrongly
would leave the site showing old data with nobody told, so the rule is that any
doubt builds. A report is skipped only when all of this holds: it was built and
the site accepted exactly that item (`SyncState.sent` still holds its digest),
nothing it is made from differs, and that was less than `MAX_AGE_S` ago.

The inputs, all folded into one digest per report:

- the whole game folder: the name, size, modification and change time and file
  number of every file (saved data of the account and the character, settings,
  bindings, macros, config, addons, combat logs, crash reports, caches,
  `.build.info` and so the installed game version);
- battlehoned's data and settings folders the same way (downloaded game, item
  and talent data, kept Blizzard data, notes, links, profiles, snapshots and
  their journal, stores, the crew database, the player's own settings files,
  the site, the login), but for the files battlehoned rewrites as it runs
  (`_SKIPPED`);
- the addon managers' own files (`addonsource.manager_files`, there or not) and
  where each game folder they record leads;
- the folders of before the rename, whether they are there;
- battlehoned's own version and files, the Python version, every installed
  package's version, the environment variables it reads, the time zone, the
  home folders, and the login and computer names that are taken out of reports;
- the site and the login, the character's ref (name, realm, region: from the
  log, a kept realm or the record), the command line (flavor, account,
  character, game folder), and which characters are opted into reports.

A link is compared by its own facts and its target's text, and never followed:
what it leads to must be inside a folder compared here. A link that leads
anywhere else makes every report be built, as does a look that takes longer
than `LOOK_BUDGET_S`.

`ALWAYS` names the reports that are built every time: `doctor` also reads what
is above the game folder (sync services), the current folder and its checkouts.

Scopes and consent decide which reports are asked for at all, and the sent
record is compared by itself. No report depends on the date; `MAX_AGE_S` bounds
what an input missing from this list could cost.

For a report whose command line names a character, the files inside another
character's folder count by name only (not by size or time), so one changed
character builds only its own. A folder with the same first name counts in full:
it may be the same character's other folder.

The file is `reports.json` beside the sync state, written as that one is. It
holds hashes and times only. It is read and written by the companion alone, and
a file that cannot be read is an empty one. Reads only, apart from it (L1).
"""

from __future__ import annotations

import hashlib
import json
import os
import stat
import sys
import time
import unicodedata
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from importlib import metadata
from pathlib import Path
from typing import Literal

import platformdirs
from pydantic import BaseModel, ConfigDict

import battlehoned
from battlehoned import (
    addonsource,
    doctorredact,
    longpath,
    move,
    names,
    sync,
    syncpacket,
)

__all__ = ["ALWAYS", "LOOK_BUDGET_S", "MAX_AGE_S", "ReportMemory", "forget", "memory_path"]

MAX_AGE_S = 7 * 86_400.0
# Past this many entries the folders are not compared, and everything is built.
MAX_ENTRIES = 1_000_000
# The same after this many seconds of looking.
LOOK_BUDGET_S = 5.0
# Reports built every time: what they read is not all compared here.
ALWAYS = frozenset({"doctor"})
_monotonic = time.monotonic
_FILE = "reports.json"
# Under battlehoned's own folders: files rewritten as battlehoned runs, none of
# which a report reads. The sync state's parts that matter are in the digest.
_SKIPPED = frozenset(
    {
        "companion.log",
        "companion.log.old",
        "companion-stopped.txt",
        f"sync/{_FILE}",
        "sync/state.json",
    }
)
_SKIPPED_SUFFIXES = (".lock", ".tmp", "-shm")
_ENV_PREFIXES = ("BATTLEHONED_", names.OLD_ENV_PREFIX)
_ENV_NAMES = ("TZ", "LANG", "LC_ALL", "LC_CTYPE")


class _LinkOutError(OSError):
    pass


class _Entry(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    inputs: str
    item: str
    sha: str
    at: float


class _Memory(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    version: Literal[1] = 1
    entries: dict[str, _Entry] = {}


def memory_path() -> Path:
    return sync.state_path().with_name(_FILE)


def _read() -> dict[str, _Entry]:
    try:
        data = sync._read_private(memory_path(), owner_only=True)
        return {} if data is None else dict(_Memory.model_validate_json(data).entries)
    except Exception:  # unreadable or of another version: nothing is remembered
        return {}


def _write(entries: dict[str, _Entry]) -> bool:
    try:
        data = _Memory(entries=entries).model_dump_json().encode("utf-8")
        sync._write_private(memory_path(), data)
    except Exception:  # never worth a failed sync
        return False
    return True


def forget() -> bool:
    """Remove the memory; whether there is none left."""
    try:
        sync._remove_private(memory_path())
    except Exception:  # it is of no use to another login in any case
        return False
    return True


def _digest(value: object) -> str:
    text = json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(text.encode("ascii")).hexdigest()


# ─── the folders ─────────────────────────────────────────────────────────────


@dataclass(frozen=True)
class _Seen:
    parts: tuple[str, ...]  # below the walked folder
    facts: str  # what a change shows in; "d" for a folder


def _facts(st: os.stat_result) -> str:
    return f"{st.st_size} {st.st_mtime_ns} {st.st_ctime_ns} {st.st_ino}"


def _inside(path: str, roots: Sequence[Path]) -> bool:
    where = Path(path)
    return any(where == root or root in where.parents for root in roots)


def _walk(
    top: Path,
    skip: Callable[[str], bool] = lambda _name: False,
    *,
    roots: Sequence[Path] = (),
    deadline: float = float("inf"),
) -> list[_Seen]:
    """Every entry under `top`. No link is followed: one whose target is inside
    `roots` (resolved folders, each walked) counts by its own facts and target
    text. OSError when a link leads elsewhere, a folder or entry cannot be
    looked at, or there is too much or too little time to look."""
    found: list[_Seen] = []
    todo: list[tuple[Path, tuple[str, ...]]] = [(top, ())]
    while todo:
        folder, parts = todo.pop()
        for entry in longpath.entries(folder):
            if _monotonic() > deadline:
                raise TimeoutError("looking took too long")
            below = (*parts, entry.name)
            path = folder / entry.name
            if skip("/".join(below)):
                continue
            if len(found) >= MAX_ENTRIES:
                raise OSError("more files than are compared")
            if entry.is_symlink() or longpath.is_junction(path):
                if not _inside(longpath.realpath(path), roots):
                    raise _LinkOutError("a link leads outside the compared folders")
                st = longpath.lstat(path)
                found.append(_Seen(below, f"link {_facts(st)} -> {longpath.readlink(path)}"))
                continue
            st = longpath.stat(path)
            if stat.S_ISDIR(st.st_mode):
                found.append(_Seen(below, "d"))
                todo.append((path, below))
                continue
            found.append(_Seen(below, _facts(st)))
    return found


def _user_skip(name: str) -> bool:
    return name in _SKIPPED or name.endswith(_SKIPPED_SUFFIXES)


def _first_name(folder: str) -> str:
    return unicodedata.normalize("NFC", folder.split("-", 1)[0]).casefold()


Mine = tuple[str, str, str, str]  # flavor, account, realm folder, character folder


def _others(parts: tuple[str, ...], mine: Mine) -> bool:
    """Whether `parts`, below the game folder, lie inside the folder of a
    character that cannot be `mine`."""
    if len(parts) < 7:
        return False
    flavor, wtf, account_word, account, realm, character = parts[:6]
    if (wtf.casefold(), account_word.casefold()) != ("wtf", "account"):
        return False
    if realm.casefold() == "savedvariables":
        return False
    if (flavor, account, realm, character) == mine:
        return False
    return _first_name(character) != _first_name(mine[3])


class _Listing:
    """One look at everything a report reads."""

    def __init__(self, install_root: Path) -> None:
        deadline = _monotonic() + LOOK_BUDGET_S
        data = platformdirs.user_data_path(names.USER_FOLDER)
        config = platformdirs.user_config_path(names.USER_FOLDER)
        roots = [Path(longpath.realpath(f)) for f in (install_root, data, config)]
        self.game = sorted(
            _walk(install_root, roots=roots, deadline=deadline), key=lambda s: s.parts
        )
        rest: list[tuple[str, str, str]] = []
        for label, folder in (("data", data), ("config", config)):
            if label == "config" and config == data:
                continue
            try:
                seen = _walk(folder, _user_skip, roots=roots, deadline=deadline)
            except FileNotFoundError:
                if folder.exists():
                    raise
                continue
            rest += [(label, "/".join(s.parts), s.facts) for s in seen]
        for label, old in (
            ("old data", move.old_data_dir()),
            ("old config", move.old_settings_dir()),
        ):
            rest.append((label, "there", str(old.exists())))
        self._rest = _digest([sorted(rest), _managers(), _program(deadline)])
        self._digests: dict[Mine | None, str] = {}

    def digest(self, mine: Mine | None) -> str:
        if mine not in self._digests:
            game = [
                (s.parts, "there" if mine is not None and _others(s.parts, mine) else s.facts)
                for s in self.game
            ]
            self._digests[mine] = _digest([game, self._rest])
        return self._digests[mine]


def _managers() -> list[object]:
    """The addon managers' own files, and where the game folders they record
    lead (`addons list` compares those with this one)."""
    seen: list[object] = []
    for base, below in addonsource.manager_files():
        path = base
        for name in below:
            path = path / name
            try:
                st = longpath.lstat(path)
            except FileNotFoundError:
                seen.append((str(path), "missing"))
                break
            kind = stat.S_IFMT(st.st_mode)
            # A folder on the way counts by being one: the apps write beside.
            facts = "d" if stat.S_ISDIR(st.st_mode) else f"{kind} {_facts(st)}"
            seen.append((str(path), facts))
    for held in addonsource.read_managers():
        seen += [(i.location, os.path.realpath(i.location)) for i in held.installations]
    return seen


def _program(deadline: float) -> list[object]:
    """What battlehoned itself is (a new version, or a changed file of it, or
    of a package it runs on) and what of this machine goes into every report."""
    package = Path(battlehoned.__file__).parent
    files = sorted(
        ("/".join(s.parts), s.facts)
        for s in _walk(
            package,
            lambda name: name.rsplit("/", 1)[-1] == "__pycache__",
            roots=[Path(longpath.realpath(package))],
            deadline=deadline,
        )
        if s.facts != "d"
    )
    return [
        battlehoned.__version__,
        sys.version,
        sorted((str(d.metadata["Name"]), d.version) for d in metadata.distributions()),
        files,
        sorted(
            (k, v) for k, v in os.environ.items() if k.startswith(_ENV_PREFIXES) or k in _ENV_NAMES
        ),
        list(time.tzname),
        time.localtime().tm_gmtoff,
        doctorredact.home_folders(),
        doctorredact.machine_names(),
    ]


# ─── one pass ────────────────────────────────────────────────────────────────


@dataclass
class _Started:
    install_root: Path
    mine: Mine | None
    fixed: str  # the job's own inputs, apart from the folders
    before: str
    item: str | None = None
    sha: str | None = None


class ReportMemory:
    """One pass of the companion's over the reports: `due` says which to build,
    `built` what each gave, `remember` keeps what the site now holds."""

    def __init__(
        self,
        *,
        dest: str,
        login_sha256: str,
        opted_in: Sequence[tuple[str, str, str]],
        sent: Callable[[], dict[str, str]],
        skip: bool,
        clock: Callable[[], float] = time.time,
    ) -> None:
        """`sent` gives the digest of each item the site at `dest` accepted, by
        its key, as the sync state holds it now. With no `skip` everything is
        built, and remembered all the same."""
        self.dest, self.login, self.sent = dest, login_sha256, sent
        self.opted = sorted(opted_in)
        self.skip, self.clock = skip, clock
        self.skipped = 0
        self.link_out = False
        """A link leads outside the compared folders, so all is built."""
        self._entries = _read()
        self._looks: dict[Path, _Listing | None] = {}
        self._started: dict[str, _Started] = {}

    def _look(self, install_root: Path) -> _Listing | None:
        try:
            return _Listing(install_root)
        except _LinkOutError:
            self.link_out = True
            return None
        except Exception:  # anything that cannot be looked at: build
            return None

    def _sent_hashes(self) -> dict[str, str]:
        return {_digest(key): sha for key, sha in self.sent().items()}

    def due(
        self,
        install_root: Path,
        row: sync.CharacterScopes,
        ref: syncpacket.CharacterRef,
        jobs: Sequence[tuple[str, list[str]]],
    ) -> list[tuple[str, list[str]]]:
        """The jobs of `row` to build. What is about to be built is forgotten
        first, so a pass that does not end well builds it again."""
        if install_root not in self._looks:
            self._looks[install_root] = self._look(install_root)
        look = self._looks[install_root]
        if look is None:
            forget()
            self._entries = {}
            return list(jobs)
        realm, _, character = row.character.partition("/")
        held = self._sent_hashes()
        now = self.clock()
        out: list[tuple[str, list[str]]] = []
        for kind, argv in jobs:
            if kind in ALWAYS:
                out.append((kind, argv))
                continue
            key = _digest([row.flavor, row.account, row.character, kind])
            named = any(a.startswith("--character=") for a in argv)
            mine = (row.flavor, row.account, realm, character) if named else None
            fixed = _digest(
                [self.dest, self.login, ref.model_dump(mode="json"), kind, argv, self.opted]
            )
            inputs = _digest([fixed, look.digest(mine)])
            entry = self._entries.get(key)
            if (
                self.skip
                and entry is not None
                and entry.inputs == inputs
                and 0 <= now - entry.at < MAX_AGE_S
                and held.get(entry.item) == entry.sha
            ):
                self.skipped += 1
                continue
            self._started[key] = _Started(install_root, mine, fixed, inputs)
            out.append((kind, argv))
        dropped = [k for k in self._started if self._entries.pop(k, None) is not None]
        if dropped and not _write(self._entries):
            forget()
        return out

    def built(self, row: sync.CharacterScopes, kind: str, item: syncpacket.ReportItem) -> None:
        started = self._started.get(_digest([row.flavor, row.account, row.character, kind]))
        if started is not None:
            started.item = _digest(sync.item_key(item))
            started.sha = sync.item_sha256(item)

    def remember(self) -> None:
        """Keep each report built whose inputs did not change while it was
        built and whose item the site holds."""
        done = {k: s for k, s in self._started.items() if s.item is not None}
        if not done:
            return
        after = {root: self._look(root) for root in {s.install_root for s in done.values()}}
        held = self._sent_hashes()
        now = self.clock()
        for key, started in done.items():
            look = after[started.install_root]
            if (
                look is None
                or started.item is None
                or started.sha is None
                or held.get(started.item) != started.sha
                or _digest([started.fixed, look.digest(started.mine)]) != started.before
            ):
                continue
            self._entries[key] = _Entry(
                inputs=started.before, item=started.item, sha=started.sha, at=now
            )
        _write(self._entries)

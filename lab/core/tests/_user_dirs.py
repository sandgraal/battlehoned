"""Point every per-user folder a test touches at a stand-in (M18-14).

Tests that must not reach the real user data directory (the snapshot store,
the looks store, the game-data cache) redirect it through environment
variables. Which variable counts depends on the platform: macOS follows
`HOME`, Linux `XDG_DATA_HOME` then `HOME`, but on Windows `platformdirs` asks
the system for the known folder and ignores `HOME`, `USERPROFILE`, `APPDATA`
and `LOCALAPPDATA` alike. Only its own override variables,
`WIN_PD_OVERRIDE_APPDATA` and `WIN_PD_OVERRIDE_LOCAL_APPDATA`, move it. A
fixture that set only the plain variables sent every snapshot into the
runner's real `%LOCALAPPDATA%\\battlehoned`, where parallel tests taking
different snapshots at the same fixed `now` collided
(`SnapshotExistsError`, `lab (windows)` on #583).

`redirect_user_dirs` sets the plain variables and the overrides together, so
a fixture cannot set one without the other. The root `conftest.py` checks, for
every test, that a plain variable pointing into the test's temporary folder
has its override pointing there too, and that the user data directory then
resolves inside it.
"""

from __future__ import annotations

import contextlib
import functools
import inspect
import os
import tempfile
from collections.abc import Callable, Sequence
from pathlib import Path

import pytest

# platformdirs' own override variable for each Windows folder variable.
WINDOWS_OVERRIDES: dict[str, str] = {
    "APPDATA": "WIN_PD_OVERRIDE_APPDATA",
    "LOCALAPPDATA": "WIN_PD_OVERRIDE_LOCAL_APPDATA",
}

_FOLDER_VARIABLES = (
    "APPDATA",
    "LOCALAPPDATA",
    "XDG_DATA_HOME",
    "XDG_CONFIG_HOME",
    "XDG_CACHE_HOME",
)


def redirect_user_dirs(
    monkeypatch: pytest.MonkeyPatch, home: Path, *, separate: bool = True
) -> None:
    """Make `home` the user's home and keep every per-user folder inside it.

    With `separate` (the default) each folder variable gets its own
    subfolder named after it in lower case (`home / "localappdata"`); without
    it, every variable points at `home` itself.
    """
    for name in ("HOME", "USERPROFILE"):
        monkeypatch.setenv(name, str(home))
    for name in _FOLDER_VARIABLES:
        monkeypatch.setenv(name, str(home / name.lower() if separate else home))
    for plain, override in WINDOWS_OVERRIDES.items():
        monkeypatch.setenv(override, str(home / plain.lower() if separate else home))


def no_wowup_list(monkeypatch: pytest.MonkeyPatch, folder: Path) -> None:
    """Make `folder` (inside the test's `tmp_path`, and empty) WowUp's
    user-data folder, and `folder / "CurseForge"` the CurseForge app's, so
    `battlehoned addons list` never reads the machine's own WowUp or CurseForge
    list (M22-16, M22-25). A test that moves the home folder with
    `redirect_user_dirs` needs no more; one that leaves the home as it is
    calls this."""
    from battlehoned import addonsource

    monkeypatch.setattr(addonsource, "wowup_folder", lambda platform=None: folder)
    monkeypatch.setattr(
        addonsource, "curseforge_folder", lambda platform=None: folder / "CurseForge"
    )


# ─── the audit hooks' shared check (M22-25, M23-13, M24-08) ──────────────────

# The audit events, besides `open`, that change something at a path, and the
# positions of their path arguments (Python's audit events table). `os.rename`
# is also raised by `os.replace` and `os.renames`, `os.remove` by `os.unlink`.
# A relative path is placed against the working folder; one relative to a
# `dir_fd` cannot be placed, so it is checked only as written.
WATCHED_EVENTS: dict[str, tuple[int, ...]] = {
    "os.rename": (0, 1),
    "os.remove": (0,),
    "os.rmdir": (0,),
    "os.mkdir": (0,),
    "os.chmod": (0,),
    "os.link": (0, 1),
    "os.symlink": (0, 1),
    "shutil.rmtree": (0,),
    "os.truncate": (0,),
    "os.utime": (0,),
    "os.chown": (0,),
    "os.chflags": (0,),
    "os.setxattr": (0,),
    "os.removexattr": (0,),
}

# The path arguments that also count when they name a folder a real one
# lies in: renaming, removing or changing the mode of a parent moves or
# loses the folder inside it, and opening a parent is how a `dir_fd` route
# (`shutil.rmtree`'s own walk, `os.unlink(name, dir_fd=...)`) starts. For an
# open only the parent folders themselves count, which ordinary opens of
# other files never name.
PARENT_EVENTS: dict[str, tuple[int, ...]] = {
    "open": (0,),
    "os.rename": (0,),
    "os.rmdir": (0,),
    "shutil.rmtree": (0,),
    "os.chmod": (0,),
}


def _under(child: str, parent: str) -> bool:
    """`child` is `parent` or a path inside it."""
    return child == parent or child.startswith(parent.rstrip(os.sep) + os.sep)


def _inside(path: object, folders: list[str], *, parents: bool = False) -> str | None:
    """`path` as text when it names one of `folders` or a path inside one,
    or, with `parents`, a folder one of them lies in."""
    if not isinstance(path, (str, bytes, os.PathLike)):
        return None  # a descriptor, or nothing
    text = os.fsdecode(path)
    candidates = [text]
    # Not `Path.resolve`: inside an audit hook, only string work and
    # `os.getcwd`. An exception here would fail the audited call, so a working
    # folder that is gone leaves the path as written.
    with contextlib.suppress(OSError):
        candidates.append(os.path.abspath(text))  # noqa: PTH100
    for candidate in candidates:
        if not candidate:
            continue
        for real in folders:
            if _under(candidate, real) or (parents and _under(real, candidate)):
                return text
    return None


# Where the run was when a hook first recorded each entry (M25-29), set by
# the root `conftest.py` around every test's setup, call and teardown: a
# report names it, so an open made outside any test's own check is
# attributed to the test (or the collection) that made it.
_PHASE = ["while the test modules were collected"]
WHERE: dict[str, str] = {}


def set_phase(text: str) -> None:
    """Name where the run is now, for what the hooks record from here on."""
    _PHASE[0] = text


def describe(found: list[str]) -> str:
    """`found` (sorted, once each) joined for a failure message, each entry
    with where it was first recorded when that is known; the entries are
    forgotten once described."""
    return "; ".join(f"{p} ({WHERE.pop(p)})" if p in WHERE else p for p in found)


def take(seen: list[str]) -> list[str]:
    """What `seen` holds, sorted and once each; `seen` is emptied."""
    found = sorted(set(seen))
    del seen[:]
    return found


def _record(event: str, args: tuple[object, ...], folders: list[str], seen: list[str]) -> None:
    """Add to `seen` each path argument of `event` that reaches one of
    `folders`: an open as its bare path, a change as `<event> <path>`; and
    to `WHERE` where the run was the first time it was seen."""
    watched = (0,) if event == "open" else WATCHED_EVENTS.get(event, ())
    if not watched:
        return
    parents = PARENT_EVENTS.get(event, ())
    for index in watched:
        if index >= len(args):
            continue
        text = _inside(args[index], folders, parents=index in parents)
        if text is not None:
            entry = text if event == "open" else f"{event} {text}"
            if entry not in seen:  # a stale place from an emptied record is replaced
                WHERE[entry] = _PHASE[0]
            seen.append(entry)


def leftover() -> list[str]:
    """What the hook still holds (after the last test: nothing should),
    emptied once read."""
    found = sorted(set(take(MANAGER_OPENS)))
    return [describe([entry]) for entry in found]


# ─── the addon managers' own folders (M22-25) ────────────────────────────────

# `battlehoned addons list` reads WowUp's and the CurseForge app's records from
# their user-data folders. The root `conftest.py` keeps every test out of the
# real ones, whatever the test itself does: `keep_manager_folders_out`
# (autouse) answers each folder rule with a folder that does not exist
# whenever the rule would name the real folder of the user running the tests,
# and `audit_manager_opens` (an audit hook) records any open of a path inside
# one, or a change there (`WATCHED_EVENTS`), which fails the test. Only an `@live` test, run by hand, is exempt.

_REAL_MANAGER_FOLDERS: list[str] = []
MANAGER_OPENS: list[str] = []
_MANAGER_RULES = ("wowup_folder", "curseforge_folder")


def note_real_manager_folders() -> tuple[str, ...]:
    """The real WowUp and CurseForge folders, as this process found them
    before any test ran (the root `conftest.py` calls this at start). Empty
    where `battlehoned` is not installed (the hook tests' Python 3.9)."""
    if not _REAL_MANAGER_FOLDERS:
        try:
            from battlehoned import addonsource
        except ImportError:
            return ()
        for name in _MANAGER_RULES:
            found = getattr(addonsource, name)()
            for text in (str(found), os.path.realpath(found)):
                if text not in _REAL_MANAGER_FOLDERS:
                    _REAL_MANAGER_FOLDERS.append(text)
    return tuple(_REAL_MANAGER_FOLDERS)


def audit_manager_opens(event: str, args: tuple[object, ...]) -> None:
    """An audit hook: record an open, or a change listed in `WATCHED_EVENTS`,
    of any path inside a real manager folder."""
    if _REAL_MANAGER_FOLDERS:
        _record(event, args, _REAL_MANAGER_FOLDERS, MANAGER_OPENS)


def keep_manager_folders_out(monkeypatch: pytest.MonkeyPatch, blocked: Path) -> None:
    """Wrap each manager folder rule so that where it would name the real
    folder it names `blocked / <rule>` instead (a folder that does not
    exist: the list is "missing"). A test that moved the home folder still
    gets its own folder, as the rule gives it."""
    try:
        from battlehoned import addonsource
    except ImportError:
        return
    real = set(_REAL_MANAGER_FOLDERS)
    for name in _MANAGER_RULES:
        rule = getattr(addonsource, name)

        def folder(platform: str | None = None, _rule: object = rule, _name: str = name) -> Path:
            found: Path = _rule(platform)  # type: ignore[operator]
            if str(found) in real or os.path.realpath(found) in real:
                return blocked / _name
            return found

        folder.__wrapped__ = rule  # type: ignore[attr-defined]
        monkeypatch.setattr(addonsource, name, folder)


def early_opens(seen: list[str]) -> str | None:
    """What an audit hook recorded before a test's own fixture began (at
    import, at collection, in another test's teardown or between tests), as
    a failure message for the test about to run, or None. The record is
    emptied once reported, so one stray open fails one test, not every test
    after it. Before M24-08 the fixtures emptied it without a word."""
    if not seen:
        return None
    return (
        "before this test began, this test process opened or changed a path in "
        "a real user folder that no test may touch: " + describe(take(seen))
    )


# ─── battlehoned's own folders: never the real ones (M30-12) ──────────────────────

# On 2026-12-21 a test whose login fixture was set up before the fixture that
# redirects the user folders replaced the owner's real site login. So the
# stand-in no longer depends on a test asking for it: the functions below are
# wrapped once, and an answer that lies in the machine's real folder is moved
# into the current stand-in. An answer the test itself moved (through an
# environment variable, or by patching the function) is left alone. Only this
# process is covered: a child process needs `redirect_user_dirs`.
_USER_FOLDERS = ("data", "config", "cache", "state", "log")

_stand_in: Path | None = None


def set_stand_in(folder: Path | None) -> None:
    """Where the real user folders are moved to from now on; None moves
    nothing, which only `@live` tests may ask for."""
    global _stand_in
    _stand_in = folder


def _in_temp(path: Path) -> bool:
    """`path` is in the machine's temporary folder, or in pytest's base
    folder: a folder a test made, never a real user folder. On Windows the
    temporary folder is inside the base of the local data folder
    (`%LOCALAPPDATA%\\Temp`), so a test's own redirected answer would otherwise
    count as a real one and be moved (M30-11). Both sides are resolved: the
    runner's temporary folder is spelled with a short name
    (`C:\\Users\\RUNNER~1`) where its tests' paths use the long one."""
    roots = [Path(tempfile.gettempdir())]
    if _stand_in is not None:
        roots.append(_stand_in.parent.parent)  # pytest's base folder
    try:
        here = path.resolve()
        return any(here == r.resolve() or r.resolve() in here.parents for r in roots)
    except (OSError, RuntimeError):
        return False


def _moved(
    kind: str, bases: Sequence[Path], answer: Callable[..., str | Path]
) -> Callable[..., str | Path]:
    """`answer`, moved into the stand-in when it lies in one of `bases`: every
    kind's base, not only its own, because an app's folder need not lie under
    its own kind's (on Linux battlehoned's logs are in `state/battlehoned/log`, and the
    logs' base is `state/log`)."""
    signature = inspect.signature(answer)

    @functools.wraps(answer)
    def inner(*args: object, **kwargs: object) -> str | Path:
        # Asked first without `ensure_exists`: platformdirs itself would make
        # the real folder before this could move the answer.
        asked = signature.bind(*args, **kwargs)
        make = bool(asked.arguments.pop("ensure_exists", False))
        found = answer(**asked.arguments)
        path = Path(found)
        inside = [base for base in bases if path == base or base in path.parents]
        if _stand_in is None or not inside or _in_temp(path):
            return answer(*args, **kwargs) if make else found
        nearest = max(inside, key=lambda base: len(base.parts))
        moved = _stand_in / kind / path.relative_to(nearest)
        if make:
            moved.mkdir(parents=True, exist_ok=True)
        return moved if isinstance(found, Path) else str(moved)

    return inner


def wrap_user_folders() -> None:
    """Wrap `platformdirs`' user folder functions; a second call does nothing."""
    try:
        import platformdirs
    except ImportError:  # the hook tests' Python 3.9 has no workspace packages
        return
    if getattr(platformdirs, "_battlehoned_wrapped", False):
        return
    bases = [Path(getattr(platformdirs, f"user_{kind}_path")()) for kind in _USER_FOLDERS]
    for kind in _USER_FOLDERS:
        for name in (f"user_{kind}_path", f"user_{kind}_dir"):
            setattr(platformdirs, name, _moved(kind, bases, getattr(platformdirs, name)))
    platformdirs._battlehoned_wrapped = True  # type: ignore[attr-defined]

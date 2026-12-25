# ruff: noqa: F811
"""The guard on the next missed input of `reportmemory` (M31-29): every report
command is run here with each file it opens and folder it lists recorded, and
each of those must be one the memory compares, or be named below.

It sees audit events: `open` and `os.open`, `os.scandir` (so `os.walk`),
`os.listdir`, `sqlite3.connect`, programs started and network use. It does not
see `stat`, `lstat`, `exists` or `realpath`, what a C extension opens by
itself, the registry or the process list; those are for review. It runs the
commands on the constructed install of `test_cli_sync`, so a branch that data
does not reach is not seen either."""

from __future__ import annotations

import os
import sys
import sysconfig
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import platformdirs
import psutil
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CHARACTER,
    FOREVER,
    Site,
    opt_in,
    root,
    runner,
    site,
    user_data,
)

import battlehoned
from battlehoned import addonsource, cli, reportmemory, snapshot, sync
from battlehoned.cli import _cmd_sync

_WATCHED = {"open", "os.scandir", "os.listdir", "sqlite3.connect"}
_NEVER = {
    "subprocess.Popen",
    "os.system",
    "os.posix_spawn",
    "os.exec",
    "os.spawn",
    "socket.connect",
    "socket.getaddrinfo",
}
# Where the record goes while one is taken; an audit hook cannot be removed.
_record: list[tuple[str, str]] | None = None
_hooked = False


def _hook(event: str, args: tuple[Any, ...]) -> None:
    if _record is None or event not in _WATCHED | _NEVER:
        return
    first = args[0] if args else None
    if event in _NEVER:
        _record.append((event, repr(first)))
    elif isinstance(first, str | bytes | os.PathLike):
        _record.append((event, os.fsdecode(first)))


@pytest.fixture
def recorded() -> Iterator[list[tuple[str, str]]]:
    global _record, _hooked
    if not _hooked:
        sys.addaudithook(_hook)
        _hooked = True
    found: list[tuple[str, str]] = []
    _record = found
    yield found
    _record = None


def _real(path: str | Path) -> Path:
    return Path(os.path.realpath(path))


def _within(path: Path, folders: list[Path]) -> bool:
    return any(path == f or f in path.parents for f in folders)


def test_every_report_reads_only_what_the_memory_compares_constructed(
    root: Path,
    site: Site,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    recorded: list[tuple[str, str]],
) -> None:
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    # Open by whole path, as on Windows: by folder descriptor the event names
    # the last part alone.
    monkeypatch.setattr(snapshot, "_O_NOFOLLOW", 0)
    monkeypatch.setenv("HOME", str(tmp_path / "home"))
    managers = tmp_path / "managers"
    monkeypatch.setattr(addonsource, "wowup_folder", lambda *a: managers / "WowUp")
    monkeypatch.setattr(addonsource, "curseforge_folder", lambda *a: managers / "CurseForge")
    for base, below in addonsource.manager_files():
        held = base.joinpath(*below)
        held.parent.mkdir(parents=True, exist_ok=True)
        held.write_text("{}" if below[-1] == "addons.json" else "[]", encoding="utf-8")
    addon = root / FOREVER / "Interface" / "AddOns" / "Constructed"
    addon.mkdir(parents=True)
    (addon / "Constructed.toc").write_text("## Title: c\n", encoding="utf-8")
    (root / FOREVER / "Errors").mkdir(exist_ok=True)
    opt_in("--on", "reports")
    (row,) = sync.read_state().characters
    name = CHARACTER.split("/", 1)[1]

    compared = [
        _real(p)
        for p in (
            root,
            platformdirs.user_data_path("battlehoned"),
            platformdirs.user_config_path("battlehoned"),
            Path(battlehoned.__file__).parent,
        )
    ]
    files = [_real(base.joinpath(*below)) for base, below in addonsource.manager_files()]
    # Named: the Python that runs battlehoned and its packages (their versions
    # are compared), and the null device.
    runtime = [
        _real(p)
        for p in (sys.prefix, sys.base_prefix, sysconfig.get_paths()["purelib"], os.devnull)
    ]

    missed: dict[str, set[str]] = {}
    ran = 0
    opened: set[Path] = set()
    for kind in _cmd_sync._REPORT_RUN:
        if kind in reportmemory.ALWAYS:
            continue
        argv = _cmd_sync._report_argv(kind, row, name, root)
        recorded.clear()
        done = runner.invoke(cli.app, argv)
        seen = list(recorded)
        ran += done.exit_code == 0
        for event, what in seen:
            if event in _NEVER:
                missed.setdefault(kind, set()).add(f"{event} {what}")
                continue
            if what == ":memory:" or what.startswith("file::memory:"):
                continue
            path = _real(what.removeprefix("file:").split("?", 1)[0])
            opened.add(path)
            if not (_within(path, compared + runtime) or path in files):
                missed.setdefault(kind, set()).add(f"{event} {path}")
    assert missed == {}, "\n".join(sorted({f for v in missed.values() for f in v}))
    assert ran > len(_cmd_sync._REPORT_RUN) // 2  # the commands really ran
    assert set(files) <= opened  # the managers' files are read, and were seen


def test_the_recorder_sees_a_read_outside_constructed(
    tmp_path: Path, recorded: list[tuple[str, str]]
) -> None:
    outside = tmp_path / "outside.txt"
    outside.write_text("constructed", encoding="utf-8")
    recorded.clear()
    outside.read_text(encoding="utf-8")
    os.listdir(tmp_path)  # noqa: PTH208  (the event under test)
    assert {event for event, _ in recorded} == {"open", "os.listdir"}

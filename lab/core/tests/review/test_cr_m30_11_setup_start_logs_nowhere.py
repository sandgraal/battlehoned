# Probe from review of m30/11-windows; reproduces: the companion `battlehoned setup` starts writes nothing to companion.log
"""`battlehoned setup` starts the companion with stdin, stdout and stderr all
`DEVNULL` (`_cmd_setup._start_companion`). A child started that way has real
(null) streams, so `loginitem.use_log_when_no_console()` returns None and
nothing the companion prints reaches `companion.log`. On Windows that run is
`pythonw.exe` detached, with no console: the first run a new player gets, and
the one docs/INSTALL.md tells them to start again after an upgrade, says
"Started. Look for its icon." and leaves no line anywhere if it then fails.

Constructed: a stand-in child, not the real companion, in a redirected user
folder. The positive control shows the detector works: the same child with
its streams set to None (as `pythonw.exe` has them at login) does log.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

import _user_dirs
import pytest

from battlehoned import loginitem
from battlehoned.cli import _cmd_setup

_MARK = "probe-m30-11-line"


def _child(none_streams: bool) -> list[str]:
    prelude = "import sys\nsys.stdout = sys.stderr = None\n" if none_streams else ""
    code = (
        prelude
        + "from battlehoned import loginitem\n"
        + "loginitem.use_log_when_no_console()\n"
        + f"print({_MARK!r}, flush=True)\n"
    )
    return [sys.executable, "-P", "-c", code]


def _wait(path: Path, seconds: float = 30.0) -> str:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if path.is_file():
            text = path.read_text(encoding="utf-8", errors="replace")
            if _MARK in text:
                return text
        time.sleep(0.2)
    return path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""


def test_control_a_child_with_no_streams_logs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import subprocess

    _user_dirs.redirect_user_dirs(monkeypatch, tmp_path / "home")
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
    subprocess.run(_child(True), check=True, timeout=60)
    assert _MARK in _wait(loginitem.log_path())


def test_the_companion_setup_starts_leaves_its_lines_in_the_log(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _user_dirs.redirect_user_dirs(monkeypatch, tmp_path / "home")
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
    game = tmp_path / "game"
    game.mkdir()
    _cmd_setup._start_companion(_child(False), game)
    text = _wait(loginitem.log_path())
    assert _MARK in text, (
        "the run `battlehoned setup` starts printed a line that reached no log: "
        f"{loginitem.log_path()} holds {text!r}"
    )

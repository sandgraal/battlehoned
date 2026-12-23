# Probe from review of m30/09-kept-folder-one-companion; reproduces the companion repeating the gone-kept-folder note on every look
# ruff: noqa: F811
"""Constructed: the install is `test_cli_sync`'s capture-based copy, found as a
usual place; the kept folder is a missing folder under `tmp_path`.

M30-09: `_discover` says a kept folder that cannot be used "once per run". The
companion runs for hours and looks at the game every 2 seconds
(`Companion.poll`): `_watch` opens the install through `_discover` once for
every character opted into matches. Each look prints the note again, so its
stderr (the console window on Windows) fills with the same line.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    Site,
    login,
    opt_in,
    root,
    run,
    site,
    user_data,
)
from typer.testing import CliRunner

from battlehoned import cli, install, keptroot
from battlehoned.cli import _cmd_companion

NOTE = "not there any more"


@pytest.fixture
def gone(root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(install.ENV_ROOT, raising=False)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [root])
    keptroot.save(tmp_path / "gone")


def test_positive_control_one_command_says_it_constructed(
    site: Site, gone: None, capsys: pytest.CaptureFixture[str]
) -> None:
    done = CliRunner().invoke(cli.app, ["install", "show"])
    said = " ".join((done.output + capsys.readouterr().err).split())
    assert NOTE in said


def test_the_companion_says_it_once_not_on_every_look_constructed(
    site: Site, gone: None, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    capsys.readouterr()
    for _ in range(5):  # ten seconds of a running companion
        _cmd_companion._watch(None, None)
    err: Any = capsys.readouterr().err
    assert " ".join(err.split()).count(NOTE) <= 1, err

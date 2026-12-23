# Probe from review of m30/09-kept-folder-one-companion; reproduces a gone kept folder going unmentioned when no game is found anywhere
"""Constructed: folders under `tmp_path`, no game anywhere.

M30-09: a kept folder that is gone falls through to the usual places and is
"said in plain words (`keptroot.problem`, printed by the commands)". When the
usual places hold a game it is said (`test_keptroot.py`, and the positive
control here). When they hold none, which is what a player who moved the game
sees, the error says only that no install was found and how to name one with
`--root` or `BATTLEHONED_WOW_ROOT`: nothing about the folder battlehoned kept, nor that
`battlehoned setup --root FOLDER` keeps a new one.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from typer.testing import CliRunner

from battlehoned import cli, install, keptroot


def _game(base: Path) -> Path:
    root = base / "World of Warcraft"
    (root / "_flavor_").mkdir(parents=True)
    (root / ".build.info").write_bytes(b"Branch!STRING:0|Active!DEC:1\n")
    (root / "_flavor_" / ".flavor.info").write_bytes(b"Product Flavor!STRING:0\nwow\n")
    return root


@pytest.fixture(autouse=True)
def _no_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv(install.ENV_ROOT, raising=False)


def test_positive_control_a_gone_kept_folder_is_said_when_a_usual_place_holds_the_game_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    usual = _game(tmp_path / "usual")
    keptroot.save(tmp_path / "gone")
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    done = CliRunner().invoke(cli.app, ["install", "show"])
    assert "not there any more" in " ".join(done.output.split())


def test_a_gone_kept_folder_is_said_when_nothing_is_found_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    keptroot.save(tmp_path / "gone")
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = CliRunner().invoke(cli.app, ["install", "show"])
    assert done.exit_code != 0
    said = " ".join(done.output.split())
    assert "not there any more" in said and "battlehoned setup --root" in said

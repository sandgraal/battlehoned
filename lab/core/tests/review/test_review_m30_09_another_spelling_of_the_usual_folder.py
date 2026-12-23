# Probe from review of m30/02-setup-command (M30-09); reproduces another spelling of the usual folder being kept and called "another game folder"
"""Constructed installs (a `.build.info` copied from a real capture) under
`tmp_path`; the settings folder is `test_keptroot`'s.

`_keep_folder` compares the folder setup used with what discovery finds by
itself through `_same`, which compares `absolute()` spellings only. When
`--root` names the usual folder in another spelling (another letter case on
a volume that folds case, as macOS and Windows do by default, or a link to
it), the two are taken for different folders: the other spelling is kept,
and setup says "battlehoned would find another game folder by itself (<the same
folder>)", which is false.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_keptroot import config, make  # noqa: F401  (autouse fixture)

from battlehoned import install, keptroot
from battlehoned.cli import _cmd_setup


def _keep(chosen: Path, usual: Path, monkeypatch: pytest.MonkeyPatch) -> bool:
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    return _cmd_setup._keep_folder(install.read_install(chosen))


def _said(capsys: pytest.CaptureFixture[str]) -> str:
    return " ".join(capsys.readouterr().out.split())


def test_positive_control_the_usual_folder_as_spelled_keeps_and_says_nothing_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    usual = make(tmp_path, "Usual")
    assert _keep(usual, usual, monkeypatch) is True
    assert keptroot.read() is None and _said(capsys) == ""


def test_the_usual_folder_in_another_letter_case_is_not_another_folder_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    usual = make(tmp_path, "Usual")
    other = tmp_path / "usual"
    if not other.exists() or other.samefile(usual) is False:
        pytest.skip("this volume does not fold case")
    assert _keep(other, usual, monkeypatch) is True
    said = _said(capsys)
    assert "another game folder" not in said, said
    assert keptroot.read() is None


def test_a_link_to_the_usual_folder_is_not_another_folder_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    usual = make(tmp_path, "Usual")
    link = tmp_path / "Link"
    try:
        link.symlink_to(usual, target_is_directory=True)
        inst = install.read_install(link)
    except (OSError, install.NotAnInstallError):
        pytest.skip("no link, or discovery refuses one")
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    assert _cmd_setup._keep_folder(inst) is True
    said = _said(capsys)
    assert "another game folder" not in said, said
    assert keptroot.read() is None

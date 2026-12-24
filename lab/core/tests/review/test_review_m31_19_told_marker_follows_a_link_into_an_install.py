# Probe from review of m31/19-talent-data (M31-19); reproduces the talent-data-told marker being created through a link inside a game install
"""Constructed: a scratch user data folder and a scratch "install" (a folder
holding an empty `.build.info`) under `tmp_path`.

Every other write of the game-data cache goes through `_refuse_install`,
which resolves every link and refuses a path inside an install (L1).
`note_talent_data_told` only checks the cache folder, then `touch()`es the
marker, which follows a link at the marker's own name: a dangling link
`gamedata/talent-data-told -> <install>/...` makes battlehoned create a file
inside the install.
"""

from __future__ import annotations

import contextlib
from pathlib import Path

import platformdirs
import pytest

from battlehoned import gamedata


@pytest.fixture
def cache(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    redirected = tmp_path / "userdata" / "battlehoned"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: redirected)
    base = gamedata.default_cache_dir()
    base.mkdir(parents=True)
    return base


@pytest.fixture
def install(tmp_path: Path) -> Path:
    inst = tmp_path / "game"
    (inst / "_constructed_").mkdir(parents=True)
    (inst / ".build.info").write_text("", encoding="utf-8")
    return inst


def test_positive_control_the_cache_refuses_an_install_constructed(install: Path) -> None:
    with pytest.raises(gamedata.CacheLocationError):
        gamedata._writable_dir(install / "_constructed_" / "cache")


def test_the_marker_is_not_written_through_a_link_into_an_install_constructed(
    cache: Path, install: Path
) -> None:
    planted = install / "_constructed_" / "planted"
    (cache / "talent-data-told").symlink_to(planted)
    assert not gamedata.talent_data_told()
    with contextlib.suppress(gamedata.CacheLocationError):
        gamedata.note_talent_data_told()
    assert not planted.exists(), "a file was created inside the install"

"""No test reaches the machine's real battlehoned folders, whatever order its
fixtures run in (M30-12). A login fixture that ran before the redirecting one
replaced the owner's real site login on 2026-12-21."""

from __future__ import annotations

import inspect
import os
import sys
from pathlib import Path
from typing import Any

import _user_dirs
import platformdirs
import pytest
from platformdirs.unix import Unix

from battlehoned import sync

FUNCTIONS = ("data", "config", "cache", "state", "log")

seen_by_a_module_fixture: list[Path] = []
seen_by_an_early_fixture: list[Path] = []


def _base(factory: pytest.TempPathFactory) -> Path:
    return factory.getbasetemp() / "user-folders"


@pytest.fixture(scope="module", autouse=True)
def a_wide_fixture() -> None:
    seen_by_a_module_fixture.append(sync.site_path())


@pytest.fixture(autouse=True)
def a_login_before_any_redirect() -> None:
    seen_by_an_early_fixture.append(sync.site_path())


def test_fixtures_that_redirect_nothing_get_a_stand_in(
    tmp_path_factory: pytest.TempPathFactory,
) -> None:
    base = _base(tmp_path_factory)
    assert seen_by_a_module_fixture and base in seen_by_a_module_fixture[-1].parents
    assert seen_by_an_early_fixture and base in seen_by_an_early_fixture[-1].parents


@pytest.mark.parametrize("kind", FUNCTIONS)
def test_every_user_folder_is_a_stand_in(
    kind: str, tmp_path_factory: pytest.TempPathFactory
) -> None:
    base = _base(tmp_path_factory)
    path = getattr(platformdirs, f"user_{kind}_path")("battlehoned")
    text = getattr(platformdirs, f"user_{kind}_dir")("battlehoned")
    assert isinstance(path, Path) and base in path.parents
    assert isinstance(text, str) and Path(text) == path


@pytest.mark.skipif(sys.platform == "win32", reason="the Linux rules need a POSIX system")
@pytest.mark.parametrize("kind", FUNCTIONS)
def test_every_folder_moves_under_the_linux_rules(
    kind: str, tmp_path_factory: pytest.TempPathFactory
) -> None:
    """On Linux battlehoned's log folder is not under the logs' base folder."""

    def under_linux(which: str, app: str | None = None) -> Path:
        return Path(getattr(Unix(app), f"user_{which}_path"))

    bases = [under_linux(which) for which in FUNCTIONS]
    moved = _user_dirs._moved(kind, bases, lambda app: under_linux(kind, app))
    answer = Path(moved("battlehoned"))
    assert _base(tmp_path_factory) in answer.parents
    assert "battlehoned" in answer.parts


@pytest.mark.parametrize("positional", (False, True))
def test_a_folder_asked_to_exist_is_made_in_the_stand_in_only(
    positional: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    made: list[str] = []
    real_mkdir = os.mkdir

    def mkdir(path: Any, *args: Any, **kwargs: Any) -> None:
        made.append(os.fspath(path))
        real_mkdir(path, *args, **kwargs)

    monkeypatch.setattr(os, "mkdir", mkdir)
    if positional:
        order = list(inspect.signature(platformdirs.user_data_path).parameters)
        values: list[Any] = ["battlehoned-made", None, None, False, False, False, False]
        values = [*values[: order.index("ensure_exists")], True]
        folder = platformdirs.user_data_path(*values)
    else:
        folder = platformdirs.user_data_path("battlehoned-made", ensure_exists=True)
    assert folder.is_dir()
    # On Windows platformdirs repeats the app's name as its author's folder
    # (`battlehoned-made\\battlehoned-made`), so two folders of that name are made: the
    # answer and the one above it, both in the stand-in (M30-11).
    named = {Path(p) for p in made if Path(p).name == "battlehoned-made"}
    assert folder in named
    assert all(p == folder or p in folder.parents for p in named)


@pytest.mark.skipif(sys.platform == "win32", reason="Windows ignores the variable")
def test_a_folder_the_test_moved_itself_is_left_alone(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("XDG_DATA_HOME", str(tmp_path / "mine"))
    assert platformdirs.user_data_path("battlehoned") == tmp_path / "mine" / "battlehoned"


@pytest.mark.parametrize("turn", (1, 2))
def test_two_tests_do_not_share_a_folder(turn: int) -> None:
    folder = platformdirs.user_data_path("battlehoned")
    assert not folder.exists()
    folder.mkdir(parents=True)

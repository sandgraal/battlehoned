"""keptroot (M30-09): the game folder wowlab keeps, and where discovery looks
for it. Constructed installs (a `.build.info` copied from a real capture)."""

from __future__ import annotations

import json
import shutil
from collections.abc import Iterator
from pathlib import Path

import platformdirs
import pytest

from wowlab_core import install, keptroot, sync

BUILD_INFO = Path(__file__).resolve().parent / "fixtures" / "macos-70888" / ".build.info"


@pytest.fixture(autouse=True)
def config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "userconfig" / "wowlab"
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: folder)
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: tmp_path / "data")
    monkeypatch.delenv(install.ENV_ROOT, raising=False)
    return folder


def make(tmp_path: Path, name: str) -> Path:
    folder = tmp_path / name
    folder.mkdir()
    shutil.copy2(BUILD_INFO, folder / ".build.info")
    return folder


def test_save_read_and_forget_hold_one_folder_and_nothing_else_constructed(
    tmp_path: Path,
) -> None:
    game = make(tmp_path, "game")
    assert keptroot.read() is None
    path = keptroot.save(game)
    assert path.parent == sync.site_path().parent  # beside the site setting
    assert keptroot.read() == game
    assert json.loads(path.read_text()) == {"root": str(game)}
    assert keptroot.forget() is True and keptroot.read() is None
    assert keptroot.forget() is False


def test_a_relative_or_odd_folder_is_refused_constructed() -> None:
    with pytest.raises(sync.SyncError):
        keptroot.save(Path("relative/game"))


def test_nothing_is_written_when_the_settings_folder_is_in_an_install_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    game = make(tmp_path, "game")
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: game / "cfg")
    with pytest.raises(sync.SyncError):
        keptroot.save(game)
    assert not (game / "cfg").exists()


def test_a_garbled_file_is_an_error_and_discovery_goes_on_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    usual = make(tmp_path, "usual")
    keptroot.kept_path().parent.mkdir(parents=True)
    keptroot.kept_path().write_text("{not json")
    with pytest.raises(sync.SyncError):
        keptroot.read()
    assert keptroot.problem() is not None
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    assert install.discover().root == usual


def test_discovery_order_is_root_then_environment_then_kept_then_usual_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    a, b, c, d = (make(tmp_path, n) for n in "abcd")
    monkeypatch.setattr(install, "default_roots", lambda *a_, **k: [d])
    assert install.discover().root == d
    keptroot.save(c)
    assert install.discover().root == c
    monkeypatch.setenv(install.ENV_ROOT, str(b))
    assert install.discover().root == b
    assert install.discover(a).root == a


def test_a_kept_folder_that_is_gone_falls_through_with_words_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    usual = make(tmp_path, "usual")
    keptroot.save(tmp_path / "gone")
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    assert install.discover().root == usual
    said = keptroot.problem()
    assert said is not None and "not there any more" in said and "wowlab setup --root" in said


def test_a_kept_folder_that_no_longer_holds_the_game_is_said_constructed(
    tmp_path: Path,
) -> None:
    empty = tmp_path / "empty"
    empty.mkdir()
    keptroot.save(empty)
    said = keptroot.problem()
    assert said is not None and "no longer holds the game" in said


def test_the_kept_folder_holds_no_flavor_constructed(tmp_path: Path) -> None:
    keptroot.save(make(tmp_path, "game"))
    assert set(keptroot.KeptRoot.model_fields) == {"root"}


def test_usual_places_are_told_from_others_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    usual = make(tmp_path, "usual")
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [usual])
    assert install.is_default_root(usual)
    assert not install.is_default_root(tmp_path / "elsewhere")


def test_a_usual_place_is_found_without_walking_the_places_after_it_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    usual = make(tmp_path, "usual")
    walked: list[Path] = []

    def places(*a: object, **k: object) -> Iterator[Path]:
        for place in (usual, tmp_path / "second", tmp_path / "third"):
            walked.append(place)
            yield place

    monkeypatch.setattr(install, "default_roots", places)
    assert install.is_default_root(usual)
    assert walked == [usual]  # the volumes listed after it were never touched

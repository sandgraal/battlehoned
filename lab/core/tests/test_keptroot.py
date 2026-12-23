"""keptroot (M30-09): the game folder battlehoned keeps, and where discovery looks
for it. Constructed installs (a `.build.info` copied from a real capture)."""

from __future__ import annotations

import json
import shutil
from collections.abc import Iterator
from pathlib import Path

import platformdirs
import pytest

from battlehoned import install, keptroot, sync

BUILD_INFO = Path(__file__).resolve().parent / "fixtures" / "macos-70888" / ".build.info"


@pytest.fixture(autouse=True)
def config(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "userconfig" / "battlehoned"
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
    assert said is not None and "not there any more" in said and "battlehoned setup --root" in said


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


# ─── `battlehoned setup`: after it, discovery finds the folder it used ────────────


def _setup_keeps(chosen: Path, monkeypatch: pytest.MonkeyPatch, usual: list[Path]) -> bool:
    from battlehoned.cli import _cmd_setup

    monkeypatch.setattr(install, "default_roots", lambda *a, **k: list(usual))
    return _cmd_setup._keep_folder(install.read_install(chosen))


def _said(capsys: pytest.CaptureFixture[str]) -> str:
    return " ".join(capsys.readouterr().out.split())


def test_a_kept_folder_is_forgotten_when_the_chosen_one_is_in_a_usual_place_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, b = make(tmp_path, "a"), make(tmp_path, "b")
    keptroot.save(a)
    assert _setup_keeps(b, monkeypatch, [b]) is True
    assert keptroot.read() is None
    assert install.discover().root == b  # no --root, no environment
    said = _said(capsys)
    assert f"battlehoned forgot the folder it kept before, {a}: {b} is in a usual place" in said


def test_with_two_usual_places_the_chosen_second_one_is_kept_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    first, second = make(tmp_path, "first"), make(tmp_path, "second")
    assert _setup_keeps(second, monkeypatch, [first, second]) is True
    assert keptroot.read() == second
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [first, second])
    assert install.discover().root == second
    said = _said(capsys)
    assert (
        f"battlehoned would find another game folder by itself ({first}), so battlehoned keeps its folder, {second}"
        in said
    )


def test_a_kept_folder_that_is_replaced_by_a_chosen_second_usual_place_says_so_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, first, second = (make(tmp_path, n) for n in ("a", "first", "second"))
    keptroot.save(a)
    assert _setup_keeps(second, monkeypatch, [first, second]) is True
    assert keptroot.read() == second
    assert f"It replaces {a}." in _said(capsys)


def test_a_kept_folder_that_is_gone_is_forgotten_when_the_chosen_one_is_usual_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    b = make(tmp_path, "b")
    keptroot.save(tmp_path / "gone")
    assert _setup_keeps(b, monkeypatch, [b]) is True
    assert keptroot.read() is None
    assert "forgot the folder it kept before" in _said(capsys)
    assert install.discover().root == b


def test_nothing_kept_and_a_usual_place_writes_no_file_and_says_nothing_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    b = make(tmp_path, "b")
    assert _setup_keeps(b, monkeypatch, [b]) is True
    assert not keptroot.kept_path().exists()
    assert _said(capsys) == ""


def test_a_folder_found_only_through_the_environment_is_kept_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, outside = make(tmp_path, "a"), make(tmp_path, "outside")
    keptroot.save(a)
    monkeypatch.setenv(install.ENV_ROOT, str(outside))
    assert _setup_keeps(outside, monkeypatch, []) is True
    assert keptroot.read() == outside  # not lost: the commands without the variable find it
    monkeypatch.delenv(install.ENV_ROOT)
    assert install.discover().root == outside
    assert f"It replaces {a}." in _said(capsys)


def test_the_kept_folder_alone_is_left_as_it_is_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a = make(tmp_path, "a")
    keptroot.save(a)
    assert _setup_keeps(a, monkeypatch, []) is True
    assert keptroot.read() == a and _said(capsys) == ""


def test_a_settings_file_that_cannot_be_read_or_written_ends_in_the_warning_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    outside = make(tmp_path, "outside")
    keptroot.kept_path().mkdir(parents=True)  # a folder where the file should be
    assert _setup_keeps(outside, monkeypatch, []) is False  # no crash
    said = _said(capsys)
    assert "battlehoned could not keep this folder for next time" in said
    assert "Next time run" in said and "--root" in said


def test_a_settings_file_that_cannot_be_removed_ends_in_a_warning_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, b = make(tmp_path, "a"), make(tmp_path, "b")
    keptroot.save(a)

    def refuse() -> bool:
        raise sync.SyncError("no permission")

    monkeypatch.setattr(keptroot, "forget", refuse)
    assert _setup_keeps(b, monkeypatch, [b]) is False
    said = _said(capsys)
    assert "battlehoned could not forget the folder it kept before (no permission)" in said
    assert f"still use {a}" in said


def test_a_settings_file_that_cannot_be_removed_for_a_vanished_folder_says_it_is_ignored_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, b = make(tmp_path, "a"), make(tmp_path, "b")
    keptroot.save(a)
    shutil.rmtree(a)  # the kept folder is gone from the disk

    def refuse() -> bool:
        raise sync.SyncError("no permission")

    monkeypatch.setattr(keptroot, "forget", refuse)
    assert _setup_keeps(b, monkeypatch, [b]) is True
    said = " ".join(_said(capsys).split())
    assert "could not forget the folder it kept before (no permission)" in said
    assert "no longer holds a game, so battlehoned ignores it" in said
    assert "still use" not in said


def test_a_save_that_fails_with_an_older_folder_kept_says_what_login_will_use_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    a, outside = make(tmp_path, "a"), make(tmp_path, "outside")
    keptroot.save(a)

    def refuse(root: Path) -> Path:
        raise sync.SyncError("no permission")

    monkeypatch.setattr(keptroot, "save", refuse)
    assert _setup_keeps(outside, monkeypatch, []) is False
    said = _said(capsys)
    assert "battlehoned could not keep this folder for next time (no permission)." in said
    assert f"At login the companion will use {a}." in said
    assert "Next time run" in said


def test_a_save_that_fails_with_nothing_kept_says_login_will_not_find_the_game_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    outside = make(tmp_path, "outside")

    def refuse(root: Path) -> Path:
        raise sync.SyncError("no permission")

    monkeypatch.setattr(keptroot, "save", refuse)
    assert _setup_keeps(outside, monkeypatch, []) is False
    assert "At login the companion will not find your game." in _said(capsys)


def test_same_falls_back_to_the_spelling_when_a_folder_cannot_be_looked_at_constructed(
    tmp_path: Path,
) -> None:
    from battlehoned.cli import _cmd_setup

    gone = tmp_path / "gone"
    assert _cmd_setup._same(gone, gone) is True
    assert _cmd_setup._same(gone, tmp_path / "other") is False
    assert _cmd_setup._same(None, gone) is False
    link = tmp_path / "link"
    real = make(tmp_path, "real")
    try:
        link.symlink_to(real, target_is_directory=True)
    except OSError:
        return  # no links here
    assert _cmd_setup._same(link, real) is True  # one folder, two spellings

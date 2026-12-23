"""companionlock (M30-09): one companion at a time. POSIX runs the real
`flock`, including a child that dies; the Windows branch runs against a fake
`msvcrt` (constructed)."""

from __future__ import annotations

import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from typer.testing import CliRunner

from battlehoned import cli, companionlock
from battlehoned.cli import _cmd_companion

posix = pytest.mark.skipif(sys.platform == "win32", reason="flock is POSIX")


@pytest.fixture(autouse=True)
def data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    folder = tmp_path / "data" / "battlehoned"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: folder)
    return folder


@posix
def test_a_second_holder_is_refused_and_the_first_lets_go_constructed(data: Path) -> None:
    assert companionlock.running() is False
    with companionlock.hold():
        assert companionlock.running() is True
        with pytest.raises(companionlock.AlreadyRunningError), companionlock.hold():
            pass
    assert companionlock.running() is False
    assert companionlock.lock_path().parent == data


@posix
def test_a_crashed_holder_leaves_no_stale_lock_constructed(data: Path, tmp_path: Path) -> None:
    script = textwrap.dedent(
        """
        import sys, platformdirs
        from pathlib import Path
        folder = Path(sys.argv[1])
        platformdirs.user_data_path = lambda *a, **k: folder
        from battlehoned import companionlock
        with companionlock.hold():
            print("held", flush=True)
            sys.stdin.read()
        """
    )
    child = subprocess.Popen(
        [sys.executable, "-I", "-c", script, str(data)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        assert child.stdout is not None and child.stdout.readline().strip() == "held"
        assert companionlock.running() is True
        child.kill()  # no cleanup runs: the system releases the lock
        child.wait(timeout=20)
        assert companionlock.running() is False
    finally:
        child.kill()
        child.wait(timeout=20)


class FakeMsvcrt:
    LK_NBLCK = 2
    LK_UNLCK = 0

    def __init__(self) -> None:
        self.held = False
        self.calls: list[int] = []

    def locking(self, fd: int, mode: int, nbytes: int) -> None:
        self.calls.append(mode)
        if mode == self.LK_NBLCK:
            if self.held:
                raise OSError(36, "locked")
            self.held = True
        else:
            self.held = False


def test_windows_takes_a_one_byte_lock_and_refuses_a_second_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeMsvcrt()
    monkeypatch.setattr(companionlock, "_platform", lambda: "win32")
    monkeypatch.setattr(companionlock, "_msvcrt", lambda: fake)
    with companionlock.hold():
        assert fake.held
        with pytest.raises(companionlock.AlreadyRunningError), companionlock.hold():
            pass
    assert not fake.held and fake.calls[-1] == FakeMsvcrt.LK_UNLCK


def test_the_lock_is_refused_in_a_game_install_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    game = tmp_path / "game"
    game.mkdir()
    (game / ".build.info").write_text("x")
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: game / "data")
    with pytest.raises(Exception, match="install"), companionlock.hold():
        pass
    assert not (game / "data").exists()


def run(*args: str) -> Any:
    return CliRunner().invoke(cli.app, ["companion", *args])


@posix
def test_a_second_companion_says_so_and_exits_zero_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ran: list[bool] = []
    monkeypatch.setattr(_cmd_companion, "_companion_loop", lambda *a: ran.append(True))
    with companionlock.hold():
        done = run()
    assert done.exit_code == 0, done.output
    assert "already running" in done.output and ran == []
    done = run()  # nothing holds it now: it runs, and lets go
    assert done.exit_code == 0 and ran == [True]
    assert companionlock.running() is False


def test_a_run_that_fails_keeps_its_reason_and_lets_go_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    noted: list[str] = []
    monkeypatch.setattr(_cmd_companion.loginitem, "note_stop", noted.append)

    def boom(*a: object) -> None:
        raise RuntimeError("stopped")

    monkeypatch.setattr(_cmd_companion, "_companion_loop", boom)
    done = run()
    assert done.exit_code != 0 and noted == ["stopped"]
    assert companionlock.running() is False


@posix
def test_a_hard_link_or_a_symlink_is_refused_and_nothing_is_written_constructed(
    data: Path, tmp_path: Path
) -> None:
    import os

    elsewhere = tmp_path / "players-file.txt"
    elsewhere.write_text("the player's own data\n")
    data.mkdir(parents=True)
    os.link(elsewhere, companionlock.lock_path())  # a hard link anywhere
    with pytest.raises(Exception, match="one name"), companionlock.hold():
        pass
    assert elsewhere.read_text() == "the player's own data\n"
    companionlock.lock_path().unlink()
    companionlock.lock_path().symlink_to(elsewhere)
    with pytest.raises(Exception, match="link"), companionlock.hold():
        pass
    assert elsewhere.read_text() == "the player's own data\n"


@posix
def test_the_lock_file_is_never_written_to_constructed(data: Path) -> None:
    with companionlock.hold():
        pass
    assert companionlock.lock_path().stat().st_size == 0
    companionlock.lock_path().write_text("kept\n")
    with companionlock.hold():
        pass
    assert companionlock.lock_path().read_text() == "kept\n"  # not truncated

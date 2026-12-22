"""What a Windows player meets and a POSIX run cannot show (M30-11).

Two things, both built in `tmp_path` and run on every platform, so a Mac run
proves the logic and the Windows run (`windows.yml`) proves the platform:

- the game holds `WoWCombatLog-*.txt` open for writing while the companion
  reads it, and keeps writing; a read must see what is there, never stop the
  game's writes and never be stopped by them (the lines are the real Forever
  capture's, `fixtures/macos/forever/Logs`);
- a report written to a pipe or a file carries a name in any script (Korean,
  Cyrillic, accented): Python writes such a stream in the legacy code page on
  Windows, which raises on those characters (`cli._utf8_streams`).
"""

from __future__ import annotations

import io
import sys
from pathlib import Path

import pytest

from wowlab_core import cli, combatlog

REAL = (
    Path(__file__).resolve().parent
    / "fixtures"
    / "macos"
    / "forever"
    / "Logs"
    / "WoWCombatLog-040126_021630.txt"
)
LINES = REAL.read_bytes().splitlines(keepends=True)


def test_a_log_the_game_holds_open_for_writing_is_read_and_still_written(tmp_path: Path) -> None:
    log = tmp_path / "Logs" / REAL.name
    log.parent.mkdir()
    with log.open("wb") as game:  # held open, as the client holds it all session
        game.write(b"".join(LINES[:40]))
        game.flush()
        first = list(combatlog.read_log(log))
        assert len(first) == 40
        game.write(b"".join(LINES[40:]))
        game.flush()
        again = list(combatlog.read_log(log))
        assert len(again) == len(LINES)
        entries, _ = combatlog.tail(log, 5)
        assert len(entries) == 5
        assert combatlog.newest_log(log.parent) == log
    assert log.read_bytes() == b"".join(LINES)


def test_the_game_may_write_a_half_line_while_the_log_is_read(tmp_path: Path) -> None:
    log = tmp_path / REAL.name
    with log.open("wb") as game:
        game.write(b"".join(LINES[:10]) + LINES[10][:20])
        game.flush()
        seen = list(combatlog.read_log(log))
        assert len(seen) == 11  # the unfinished line is read as it is, never dropped
        game.write(LINES[10][20:])
        game.flush()
    assert len(list(combatlog.read_log(log))) == 11


class _Stream(io.TextIOWrapper):
    def __init__(self, encoding: str, *, tty: bool = False) -> None:
        self.raw_bytes = io.BytesIO()
        super().__init__(self.raw_bytes, encoding=encoding, write_through=True)
        self._tty = tty

    def isatty(self) -> bool:
        return self._tty


NAMES = "Лев-Свежеватель 김치-Azshara Zoë-Sylvanas"


def _streams(monkeypatch: pytest.MonkeyPatch, **kw: bool) -> tuple[_Stream, _Stream]:
    out, err = _Stream("cp1252", **kw), _Stream("cp1252", **kw)
    monkeypatch.setattr(sys, "stdout", out)
    monkeypatch.setattr(sys, "stderr", err)
    monkeypatch.delenv("PYTHONIOENCODING", raising=False)
    monkeypatch.delenv("PYTHONUTF8", raising=False)
    return out, err


def test_on_windows_a_piped_report_holds_any_name_as_utf8(monkeypatch: pytest.MonkeyPatch) -> None:
    out, err = _streams(monkeypatch)
    with pytest.raises(UnicodeEncodeError):
        out.write(NAMES)  # what a Windows pipe does today
    cli._utf8_streams("win32")
    out.write(NAMES)
    err.write(NAMES)
    assert out.raw_bytes.getvalue().decode("utf-8").endswith(NAMES)
    assert err.raw_bytes.getvalue().decode("utf-8") == NAMES


def test_a_console_is_left_to_python_and_only_never_stops_on_a_character(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    out, _ = _streams(monkeypatch, tty=True)
    cli._utf8_streams("win32")
    assert out.encoding == "cp1252"  # a real console writes UTF-16 itself
    out.write(NAMES)  # replaced, not raised
    assert out.raw_bytes.getvalue().startswith(b"?")


def test_the_players_own_choice_of_encoding_is_kept(monkeypatch: pytest.MonkeyPatch) -> None:
    out, _ = _streams(monkeypatch)
    monkeypatch.setenv("PYTHONIOENCODING", "cp1252")
    cli._utf8_streams("win32")
    assert out.encoding == "cp1252"
    out.write(NAMES)


def test_off_windows_nothing_changes(monkeypatch: pytest.MonkeyPatch) -> None:
    out, _ = _streams(monkeypatch)
    for platform in ("darwin", "linux"):
        cli._utf8_streams(platform)
        assert out.encoding == "cp1252"
        with pytest.raises(UnicodeEncodeError):
            out.write(NAMES)


def test_a_stream_python_gave_no_text_wrapper_is_skipped(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(sys, "stdout", None)  # `pythonw` has none
    monkeypatch.setattr(sys, "stderr", object())
    cli._utf8_streams("win32")


def test_a_path_in_the_temporary_folder_is_never_moved_as_a_real_user_folder(
    tmp_path: Path,
) -> None:
    """On Windows `%LOCALAPPDATA%\\Temp` lies inside the local data base, and
    the run of 2026-12-22 moved every redirected answer out of tmp_path (66
    failures: "the user data directory escapes tmp_path")."""
    import tempfile

    import _user_dirs

    local = Path(tempfile.gettempdir()).parent  # stands for `...\\AppData\\Local`
    asked = Path(tempfile.gettempdir()) / "pytest-x" / "localappdata" / "wowlab"
    real = local / "wowlab"
    answers = {"redirected": asked, "real": real}

    def answer(which: str = "real") -> Path:
        return answers[which]

    moved = _user_dirs._moved("data", [local], answer)
    _user_dirs.set_stand_in(tmp_path / "stand-in")
    try:
        assert moved("redirected") == asked
        assert moved("real") == tmp_path / "stand-in" / "data" / "wowlab"
    finally:
        _user_dirs.set_stand_in(None)


# ─── start at login runs with no console (M30-11) ────────────────────────────


def test_with_no_stdout_or_stderr_what_a_run_prints_goes_to_a_log(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import typer

    from wowlab_core import loginitem

    monkeypatch.setattr(loginitem, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(sys, "stderr", None)
    path = loginitem.use_log_when_no_console()
    assert path == tmp_path / "data" / "companion.log"
    print("a print")
    typer.echo("an error line", err=True)
    sys.stdout.flush()
    text = path.read_text(encoding="utf-8")
    assert "the companion started with no console" in text
    assert "a print\n" in text and "an error line\n" in text
    # With both streams there, nothing changes and nothing is written.
    monkeypatch.setattr(sys, "stdout", io.StringIO())
    monkeypatch.setattr(sys, "stderr", io.StringIO())
    assert loginitem.use_log_when_no_console() is None


def test_the_log_is_kept_to_a_size(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from wowlab_core import loginitem

    monkeypatch.setattr(loginitem, "user_data_dir", lambda: tmp_path / "data")
    (tmp_path / "data").mkdir()
    (tmp_path / "data" / "companion.log").write_text("x" * (loginitem._LOG_LIMIT + 1))
    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(sys, "stderr", None)
    assert loginitem.use_log_when_no_console() is not None
    assert (tmp_path / "data" / "companion.log.old").stat().st_size == loginitem._LOG_LIMIT + 1
    assert (tmp_path / "data" / "companion.log").stat().st_size < 1000


def test_a_log_inside_an_install_is_refused_and_nothing_is_lost(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import loginitem

    (tmp_path / ".build.info").write_text("", encoding="utf-8")
    monkeypatch.setattr(loginitem, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(sys, "stderr", None)
    assert loginitem.use_log_when_no_console() is None
    assert not (tmp_path / "data").exists()


def _no_console_launcher() -> list[str]:
    """The interpreter a login runs: `pythonw.exe` on Windows, which has no
    console. Elsewhere `python`, whose streams the child code sets to None."""
    if sys.platform == "win32":
        pythonw = Path(sys.executable).with_name("pythonw.exe")
        assert pythonw.is_file(), "the tool environment has no pythonw.exe"
        return [str(pythonw), "-P"]
    return [sys.executable, "-P"]


_PRELUDE = "import sys\nif sys.platform != 'win32':\n    sys.stdout = sys.stderr = None\n"


def _child_env(monkeypatch: pytest.MonkeyPatch, home: Path) -> dict[str, str]:
    import os

    import _user_dirs

    _user_dirs.redirect_user_dirs(monkeypatch, home)
    monkeypatch.delenv("WOWLAB_WOW_ROOT", raising=False)
    return dict(os.environ)


def _wait_for(path: Path, text: str, seconds: float = 60.0) -> str:
    import time

    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if path.is_file() and text in path.read_text(encoding="utf-8", errors="replace"):
            return path.read_text(encoding="utf-8", errors="replace")
        time.sleep(0.25)
    return path.read_text(encoding="utf-8", errors="replace") if path.is_file() else ""


def test_a_process_with_no_console_is_alive_logging_and_stopped_by_its_handle(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Really starts it: on the Windows runner this is `pythonw.exe`, with no
    console and `sys.stdout` and `sys.stderr` None."""
    import subprocess

    from wowlab_core import loginitem

    env = _child_env(monkeypatch, tmp_path / "home")
    log = loginitem.log_path()
    code = (
        _PRELUDE
        + "import time\n"
        + "none = sys.stdout is None and sys.stderr is None\n"
        + "from wowlab_core import loginitem\n"
        + "loginitem.use_log_when_no_console()\n"
        + "print('child up, no console:', none)\n"
        + "n = 0\n"
        + "while True:\n"
        + "    n += 1\n"
        + "    print('beat', n)\n"
        + "    time.sleep(0.3)\n"
    )
    child = subprocess.Popen([*_no_console_launcher(), "-c", code], env=env)
    try:
        text = _wait_for(log, "beat 3")
        assert child.poll() is None, text
        assert "child up, no console: True" in text, text
        assert "beat 3" in text, text
    finally:
        child.terminate()
        try:
            child.wait(timeout=30)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait(timeout=30)
    assert child.poll() is not None


def test_the_real_companion_command_with_no_console_says_why_it_stopped(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`wowlab companion` as a login runs it, on a computer that has never sent
    a packet: it stops, and the reason is in `companion.log` and in the stop
    note `companion login show` prints, though nothing was there to read it."""
    import subprocess

    from wowlab_core import loginitem

    env = _child_env(monkeypatch, tmp_path / "home")
    code = (
        _PRELUDE
        + "import runpy\n"
        + "sys.argv = ['wowlab', 'companion']\n"
        + "runpy.run_module('wowlab_core', run_name='__main__')\n"
    )
    done = subprocess.run([*_no_console_launcher(), "-c", code], env=env, timeout=120, check=False)
    assert done.returncode != 0
    text = loginitem.log_path().read_text(encoding="utf-8")
    assert "the companion started with no console" in text
    assert "first packet has not been shown" in text or "no site" in text, text
    note = (loginitem.log_path().parent / "companion-stopped.txt").read_text(encoding="utf-8")
    assert "first packet has not been shown" in note or "no site" in note, note


@pytest.mark.skipif(sys.platform != "win32", reason="pythonw.exe and CREATE_NO_WINDOW are Windows")
def test_a_report_child_of_a_console_less_companion_runs_on_the_console_python(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from wowlab_core import cli

    pythonw = Path(sys.executable).with_name("pythonw.exe")
    monkeypatch.setattr(sys, "executable", str(pythonw))
    argv = cli._wowlab_argv()
    assert Path(argv[0]).name.lower() == "python.exe"
    assert cli._NO_WINDOW != 0
    code, out = cli._run_report(["--version"])
    assert code == 0 and "wowlab" in out.lower(), (code, out)


def test_command_is_the_login_command_and_has_no_console_on_windows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`wowlab setup` starts what a login starts (`loginitem.command`)."""
    from wowlab_core import loginitem

    tool = tmp_path / "tool"
    tool.mkdir()
    for name in ("python", "pythonw.exe", "wowlab", "wowlab.exe"):
        (tool / name).write_text("", encoding="utf-8")
    monkeypatch.setattr(sys, "executable", str(tool / "python"))
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    assert loginitem.command() == [
        str(tool / "pythonw.exe"),
        "-P",
        "-m",
        "wowlab_core",
        "companion",
        "--tray",
    ]
    monkeypatch.setattr(loginitem, "_platform", lambda: "darwin")
    assert loginitem.command() == [str(tool / "wowlab"), "companion", "--tray"]


@pytest.mark.skipif(sys.platform != "win32", reason="what Windows does with a running program")
def test_windows_will_not_replace_or_delete_a_program_while_it_runs(tmp_path: Path) -> None:
    """Why `uv tool install --upgrade wowlab` fails while the companion runs:
    its pythonw.exe is held. The instruction is to quit the companion first
    (the tray icon, Quit). This proves what Windows does, not what uv does."""
    import shutil
    import subprocess
    import time

    tool = tmp_path / "tool"
    tool.mkdir()
    held = tool / "pythonw.exe"
    shutil.copy2(Path(sys.executable).with_name("pythonw.exe"), held)
    child = subprocess.Popen([str(held), "-c", "import time; time.sleep(120)"])
    try:
        time.sleep(1.0)
        assert child.poll() is None
        replacement = tool / "new.exe"
        replacement.write_bytes(b"new")
        with pytest.raises(PermissionError):
            replacement.replace(held)
        with pytest.raises(PermissionError):
            held.unlink()
    finally:
        child.kill()
        child.wait(timeout=30)
    held.unlink()  # once it has quit, it goes


def test_setup_starts_the_companion_detached_with_no_window_on_windows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`wowlab setup`'s "start it now": no console of its own (the old
    CREATE_NEW_CONSOLE, 0x10, was a window a player could close, and closing
    it stopped the companion), not tied to this terminal, own process group."""
    from wowlab_core.cli import _cmd_setup

    seen: dict[str, object] = {}

    def popen(command: list[str], **kwargs: object) -> None:
        seen.update(kwargs)

    monkeypatch.setattr(_cmd_setup.subprocess, "Popen", popen)
    monkeypatch.setattr(_cmd_setup, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(sys, "platform", "win32")
    _cmd_setup._start_companion(["pythonw.exe"], tmp_path)
    flags = seen["creationflags"]
    assert isinstance(flags, int)
    assert flags & 0x8 and flags & 0x200  # DETACHED_PROCESS, CREATE_NEW_PROCESS_GROUP
    assert not flags & 0x10  # never CREATE_NEW_CONSOLE
    assert seen["stdin"] is not None and "start_new_session" not in seen

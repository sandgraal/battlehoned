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

from battlehoned import cli, combatlog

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
    asked = Path(tempfile.gettempdir()) / "pytest-x" / "localappdata" / "battlehoned"
    real = local / "battlehoned"
    answers = {"redirected": asked, "real": real}

    def answer(which: str = "real") -> Path:
        return answers[which]

    moved = _user_dirs._moved("data", [local], answer)
    _user_dirs.set_stand_in(tmp_path / "stand-in")
    try:
        assert moved("redirected") == asked
        assert moved("real") == tmp_path / "stand-in" / "data" / "battlehoned"
    finally:
        _user_dirs.set_stand_in(None)


# ─── start at login runs with no console (M30-11) ────────────────────────────


def test_with_no_stdout_or_stderr_what_a_run_prints_goes_to_a_log(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import typer

    from battlehoned import loginitem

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
    from battlehoned import loginitem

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
    from battlehoned import loginitem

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
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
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

    from battlehoned import loginitem

    env = _child_env(monkeypatch, tmp_path / "home")
    log = loginitem.log_path()
    code = (
        _PRELUDE
        + "import time\n"
        + "none = sys.stdout is None and sys.stderr is None\n"
        + "from battlehoned import loginitem\n"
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
    """`battlehoned companion` as a login runs it, on a computer that has never sent
    a packet: it stops, and the reason is in `companion.log` and in the stop
    note `companion login show` prints, though nothing was there to read it."""
    import subprocess

    from battlehoned import loginitem

    env = _child_env(monkeypatch, tmp_path / "home")
    code = (
        _PRELUDE
        + "import runpy\n"
        + "sys.argv = ['battlehoned', 'companion']\n"
        + "runpy.run_module('battlehoned', run_name='__main__')\n"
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
    from battlehoned import cli

    pythonw = Path(sys.executable).with_name("pythonw.exe")
    monkeypatch.setattr(sys, "executable", str(pythonw))
    argv = cli._battlehoned_argv()
    assert Path(argv[0]).name.lower() == "python.exe"
    assert cli._NO_WINDOW != 0
    code, out = cli._run_report(["--version"])
    assert code == 0 and "battlehoned" in out.lower(), (code, out)


def test_command_is_the_login_command_and_has_no_console_on_windows(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`battlehoned setup` starts what a login starts (`loginitem.command`)."""
    from battlehoned import loginitem

    tool = tmp_path / "tool"
    tool.mkdir()
    for name in ("python", "pythonw.exe", "battlehoned", "battlehoned.exe"):
        (tool / name).write_text("", encoding="utf-8")
    monkeypatch.setattr(sys, "executable", str(tool / "python"))
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    assert loginitem.command() == [
        str(tool / "pythonw.exe"),
        "-P",
        "-m",
        "battlehoned",
        "companion",
        "--tray",
    ]
    monkeypatch.setattr(loginitem, "_platform", lambda: "darwin")
    assert loginitem.command() == [str(tool / "battlehoned"), "companion", "--tray"]


@pytest.mark.skipif(sys.platform != "win32", reason="what Windows does with a running program")
def test_windows_will_not_replace_or_delete_a_program_while_it_runs(tmp_path: Path) -> None:
    """Why `uv tool install --upgrade battlehoned` fails while the companion runs:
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
    """`battlehoned setup`'s "start it now": no console of its own (the old
    CREATE_NEW_CONSOLE, 0x10, was a window a player could close, and closing
    it stopped the companion), not tied to this terminal, own process group."""
    from battlehoned.cli import _cmd_setup

    seen: dict[str, object] = {}

    def popen(command: list[str], **kwargs: object) -> None:
        seen.update(kwargs)

    monkeypatch.setattr(_cmd_setup.subprocess, "Popen", popen)
    monkeypatch.setattr(_cmd_setup, "user_data_dir", lambda: tmp_path / "data")
    monkeypatch.setattr(sys, "platform", "win32")
    _cmd_setup._start_companion(["pythonw.exe"], tmp_path)
    flags = seen["creationflags"]
    assert isinstance(flags, int)
    assert flags & 0x08000000 and flags & 0x200  # CREATE_NO_WINDOW, CREATE_NEW_PROCESS_GROUP
    assert not flags & 0x10  # never CREATE_NEW_CONSOLE
    assert seen["stdin"] is not None and "start_new_session" not in seen


# ─── the log never follows a link, and stays small (M30-11 review) ───────────


def _log_world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    from battlehoned import loginitem

    data = tmp_path / "data"
    data.mkdir()
    monkeypatch.setattr(loginitem, "user_data_dir", lambda: data)
    monkeypatch.setattr(sys, "stdout", None)
    monkeypatch.setattr(sys, "stderr", None)
    return data


def _install(tmp_path: Path) -> Path:
    """A constructed install: a `.build.info` and a SavedVariables-like file."""
    game = tmp_path / "game"
    game.mkdir()
    (game / ".build.info").write_text("Branch!STRING:0\n", encoding="utf-8")
    target = game / "important.lua"
    target.write_bytes(b"KEEP = 1\n")
    return target


def _link(make: object, *args: Path) -> None:
    try:
        make(*args)  # type: ignore[operator]
    except (OSError, NotImplementedError):
        pytest.skip("this account cannot make that kind of link here")


@pytest.mark.parametrize("into_install", (False, True))
def test_a_symbolic_link_as_the_log_is_not_written_through(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, into_install: bool
) -> None:
    import os

    from battlehoned import loginitem

    data = _log_world(tmp_path, monkeypatch)
    if into_install:
        target = _install(tmp_path)
    else:
        target = tmp_path / "elsewhere.txt"
        target.write_bytes(b"KEEP = 1\n")
    _link(os.symlink, target, data / "companion.log")
    assert loginitem.use_log_when_no_console() is None
    assert sys.stdout is None
    assert target.read_bytes() == b"KEEP = 1\n"


def test_a_hard_link_to_an_install_file_as_the_log_is_not_appended_to(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import os

    from battlehoned import loginitem

    data = _log_world(tmp_path, monkeypatch)
    target = _install(tmp_path)
    _link(os.link, target, data / "companion.log")
    assert loginitem.use_log_when_no_console() is None
    assert sys.stdout is None
    assert target.read_bytes() == b"KEEP = 1\n"


@pytest.mark.skipif(sys.platform == "win32", reason="Windows has no mode bits")
def test_the_log_is_private_to_the_player(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    import stat

    from battlehoned import loginitem

    _log_world(tmp_path, monkeypatch)
    path = loginitem.use_log_when_no_console()
    assert path is not None
    assert stat.S_IMODE(path.stat().st_mode) == 0o600


def test_a_long_run_keeps_the_log_to_its_size(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from battlehoned import loginitem

    data = _log_world(tmp_path, monkeypatch)
    monkeypatch.setattr(loginitem, "_LOG_LIMIT", 4000)
    assert loginitem.use_log_when_no_console() is not None
    for n in range(400):
        print(f"line {n:04d} " + "x" * 80)
    sys.stdout.flush()
    log, old = data / "companion.log", data / "companion.log.old"
    assert log.stat().st_size <= 4000
    assert old.stat().st_size <= 4000
    assert "line 0399" in log.read_text(encoding="utf-8")  # the newest is kept


def test_a_rotation_that_cannot_move_the_file_empties_it_and_never_raises(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows will not move a file another process has open; here the move is
    made to fail, and a second descriptor holds the file as a second process
    would."""
    import os

    from battlehoned import loginitem

    data = _log_world(tmp_path, monkeypatch)
    monkeypatch.setattr(loginitem, "_LOG_LIMIT", 2000)
    assert loginitem.use_log_when_no_console() is not None

    def refuse(self: Path, target: object) -> None:
        raise PermissionError("in use by another process")

    monkeypatch.setattr(Path, "replace", refuse)
    other = os.open(data / "companion.log", os.O_RDONLY | getattr(os, "O_BINARY", 0))
    try:
        for n in range(200):
            print(f"line {n:04d} " + "x" * 60)
        sys.stdout.flush()
    finally:
        os.close(other)
    assert (data / "companion.log").stat().st_size <= 2000
    assert not (data / "companion.log.old").exists()


def test_setup_gives_its_child_the_log_though_its_streams_are_the_null_device(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    import io

    from battlehoned import loginitem

    data = _log_world(tmp_path, monkeypatch)
    monkeypatch.setattr(sys, "stdout", io.StringIO())
    monkeypatch.setattr(sys, "stderr", io.StringIO())
    assert loginitem.use_log_when_no_console() is None  # streams exist: left alone
    monkeypatch.setenv(loginitem.ENV_LOG, "1")
    assert loginitem.use_log_when_no_console() == data / "companion.log"
    print("from the child")
    assert "from the child" in (data / "companion.log").read_text(encoding="utf-8")
    import os

    assert loginitem.ENV_LOG not in os.environ  # no child of the run inherits it


@pytest.mark.skipif(sys.platform != "win32", reason="consoles are a Windows matter")
def test_a_console_program_started_the_way_setup_starts_it_has_no_console_window(
    tmp_path: Path,
) -> None:
    """The fallback without `pythonw.exe` runs a console program. Started
    DETACHED_PROCESS, the venv's `python.exe` (which starts the real
    interpreter) got a visible console on the runner (value 328030 in the
    first try), so setup uses CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP:
    `GetConsoleWindow` is then 0, no window to close."""
    import subprocess

    out = tmp_path / "console.txt"
    code = (
        "import ctypes\n"
        "w = ctypes.windll.kernel32.GetConsoleWindow()\n"
        f"open({str(out)!r}, 'w').write(str(w or 0))\n"
    )
    done = subprocess.run(
        [sys.executable, "-c", code],
        creationflags=0x08000000 | 0x200,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        timeout=60,
        check=False,
    )
    assert done.returncode == 0
    assert out.read_text(encoding="utf-8") == "0"

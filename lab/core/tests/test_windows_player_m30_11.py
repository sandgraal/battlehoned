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

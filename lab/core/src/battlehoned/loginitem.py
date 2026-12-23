"""The companion's start-at-login entry (M26-41, ADR-0053 decision 4), and the
note of why the companion last stopped by itself.

The entry is one of two things, per user, and nothing else:

- macOS: the LaunchAgent property list `~/Library/LaunchAgents/<LABEL>.plist`;
- Windows: the value `VALUE` under
  `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run`.

It runs `battlehoned companion --tray` by the absolute path of the installed tool.
On Windows that is the tool's own `pythonw.exe -m battlehoned companion
--tray`, which has no console: the `battlehoned.exe` script is a console program,
and a login that started it left a black window open that closing killed the
companion (M30-11). With no stdout and stderr there, the run writes what it
would print to `companion.log` in the user data directory
(`use_log_when_no_console`).
Nothing here starts a program: the system reads the entry at the next login.
Neither is inside a game install.

A run started at login has no terminal anyone is reading, so when the
companion stops by itself, or cannot start, it keeps the reason in one file in
the user data directory, which `battlehoned companion login show` prints.
"""

from __future__ import annotations

import contextlib
import importlib
import io
import os
import plistlib
import re
import stat
import sys
from datetime import datetime
from pathlib import Path, PureWindowsPath
from typing import Any, Literal
from xml.parsers.expat import ExpatError

from battlehoned import names
from battlehoned.errors import BattlehonedError
from battlehoned.lookstore import refuse_install
from battlehoned.snapshot import make_private_dirs, user_data_dir

LABEL = "io.github.sandgraal.battlehoned.companion"
VALUE = "battlehoned companion"
_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
_ARGUMENTS = ("companion", "--tray")
# Windows ignores a Run value's command line longer than this.
_RUN_LIMIT = 260
_STOP_NOTE = "companion-stopped.txt"
_STOP_LIMIT = 1000


class LoginItemError(BattlehonedError):
    """The login entry cannot be read, written or removed here."""


def _platform() -> str:
    return sys.platform


def _winreg() -> Any:
    return importlib.import_module("winreg")


def _require_platform() -> str:
    platform = _platform()
    if platform not in ("darwin", "win32"):
        raise LoginItemError("starting at login is for macOS and Windows")
    return platform


def plist_path() -> Path:
    return Path.home() / "Library" / "LaunchAgents" / f"{LABEL}.plist"


def program() -> Path:
    """The `battlehoned` script of the Python running this: the installed tool's
    own, whatever `PATH` holds at login."""
    exe = sys.executable
    name = "battlehoned.exe" if _platform() == "win32" else "battlehoned"
    path = Path(exe).parent / name
    if not exe or not path.is_absolute() or not path.is_file():
        raise LoginItemError(
            f"no {name} program beside the running Python ({path.parent}); install battlehoned with "
            "`uv tool install` and run this from that install"
        )
    return path


def command() -> list[str]:
    """The command a login runs, and what `battlehoned setup` starts right away:
    on Windows `windows_command()` (no console), elsewhere the installed
    tool's `battlehoned` and the companion's arguments."""
    if _platform() == "win32":
        return windows_command()
    return [str(program()), *_ARGUMENTS]


def windows_command() -> list[str]:
    """What Windows runs at login: the tool's `pythonw.exe` (no console), the
    working folder kept off the import path (`-P`) and the package's own
    entry point. `pythonw.exe` sits beside the tool's `python.exe`; where it
    does not, the console script is the fallback, which works and keeps a
    window open."""
    pythonw = Path(sys.executable).parent / "pythonw.exe"
    if sys.executable and pythonw.is_absolute() and pythonw.is_file():
        return [str(pythonw), "-P", "-m", "battlehoned", *_ARGUMENTS]
    return [str(program()), *_ARGUMENTS]


def _refuse_install(path: Path, what: str) -> None:
    """Refuse before a write or a removal at `path` when the file, or the
    folder it is in, is in an install. The folder counts on its own: writing or
    removing a link changes the folder, wherever the link points."""
    refuse_install(path.parent, what)
    refuse_install(path, what)


def _replace_with(path: Path, data: bytes) -> None:
    """Put `data` at `path` by a new temporary file beside it and a rename, so
    a link there is replaced and never written through. A temporary file that
    was already there is not this run's: the write fails and it stays."""
    temporary = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    handle = temporary.open("xb")
    try:
        with handle:
            handle.write(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def turn_on() -> list[str]:
    """Write the entry, replacing battlehoned's own earlier one. Returns the
    command it runs."""
    platform = _require_platform()
    if platform == "win32":
        run = windows_command()
        line = f'"{run[0]}" {" ".join(run[1:])}'
        if len(line) > _RUN_LIMIT:
            raise LoginItemError(
                f"the command is longer than the {_RUN_LIMIT} characters Windows runs at login: "
                f"{line}"
            )
        reg = _winreg()
        try:
            with reg.CreateKeyEx(reg.HKEY_CURRENT_USER, _RUN_KEY, 0, reg.KEY_SET_VALUE) as key:
                reg.SetValueEx(key, VALUE, 0, reg.REG_SZ, line)
        except OSError as exc:
            raise LoginItemError(f"the registry value could not be written ({exc})") from exc
        return run
    command = [str(program()), *_ARGUMENTS]
    entry = {
        "Label": LABEL,
        "ProgramArguments": command,
        "RunAtLoad": True,
        # Only in the desktop session, where a menu bar exists. No KeepAlive:
        # Quit stays quit until the next login.
        "LimitLoadToSessionType": "Aqua",
    }
    path = plist_path()
    _refuse_install(path, "the login item")
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        _replace_with(path, plistlib.dumps(entry))
    except OSError as exc:
        raise LoginItemError(f"{path} could not be written ({exc})") from exc
    return command


def turn_off() -> bool:
    """Remove the entry. Returns whether there was one."""
    return _remove(plist_path(), VALUE)


def old_plist_path() -> Path:
    """Where the entry of before the rename was (M30-14)."""
    return Path.home() / "Library" / "LaunchAgents" / f"{names.OLD_LOGIN_LABEL}.plist"


def old_entry_place() -> str:
    """Where the entry of before the rename is, in the player's words."""
    if _platform() == "win32":
        return f'"{names.OLD_LOGIN_VALUE}" in the registry, under HKCU\\{_RUN_KEY}'
    return str(old_plist_path())


def _starts_old_companion(command: list[str]) -> bool:
    """Whether `command` is one an earlier release wrote to start its
    companion: the tool's script, or Python running its package (M30-11)."""
    if not command:
        return False
    program_, *rest = command
    name = PureWindowsPath(program_).name.casefold()
    if rest == list(_ARGUMENTS):
        return name in (names.OLD_COMMAND, f"{names.OLD_COMMAND}.exe")
    module = ["-m", names.OLD_PACKAGE, *_ARGUMENTS]
    return name.startswith("python") and rest in (module, ["-P", *module])


def old_entry() -> Literal["none", "companion", "other"]:
    """What the start-at-login entry of before the rename is: not there, one
    that starts the old companion, or anything else under that name (one that
    cannot be read included), which is not battlehoned's to remove. `none` on
    a system that never had one. Reads only."""
    if _platform() == "win32":
        reg = _winreg()
        try:
            with reg.OpenKey(reg.HKEY_CURRENT_USER, _RUN_KEY, 0, reg.KEY_QUERY_VALUE) as key:
                value, _kind = reg.QueryValueEx(key, names.OLD_LOGIN_VALUE)
        except FileNotFoundError:
            return "none"
        except OSError:
            return "other"
        line = re.fullmatch(r'"([^"]+)"((?: [^" ]+)*)', str(value))
        command = [line[1], *line[2].split()] if line is not None else []
    elif _platform() == "darwin" and os.path.lexists(old_plist_path()):
        try:
            entry = plistlib.loads(old_plist_path().read_bytes())
            command = [str(a) for a in entry["ProgramArguments"]]
        except (
            OSError,
            plistlib.InvalidFileException,
            ExpatError,
            KeyError,
            TypeError,
            ValueError,
        ):
            command = []
    else:
        return "none"
    return "companion" if _starts_old_companion(command) else "other"


def remove_old_entry() -> bool:
    """Remove the entry of before the rename when, read again now, it starts
    the old companion. Returns whether it was removed."""
    if old_entry() != "companion":
        return False
    return _remove(old_plist_path(), names.OLD_LOGIN_VALUE)


def _remove(path: Path, value: str) -> bool:
    if _require_platform() == "win32":
        reg = _winreg()
        try:
            with reg.OpenKey(reg.HKEY_CURRENT_USER, _RUN_KEY, 0, reg.KEY_SET_VALUE) as key:
                reg.DeleteValue(key, value)
        except FileNotFoundError:
            return False
        except OSError as exc:
            raise LoginItemError(f"the registry value could not be removed ({exc})") from exc
        return True
    _refuse_install(path, "the login item")
    try:
        path.unlink()
    except FileNotFoundError:
        return False
    except OSError as exc:
        raise LoginItemError(f"{path} could not be removed ({exc})") from exc
    return True


def current() -> str | None:
    """The command the entry runs, as text, or `None` when there is none."""
    if _require_platform() == "win32":
        reg = _winreg()
        try:
            with reg.OpenKey(reg.HKEY_CURRENT_USER, _RUN_KEY, 0, reg.KEY_QUERY_VALUE) as key:
                value, _kind = reg.QueryValueEx(key, VALUE)
        except FileNotFoundError:
            return None
        except OSError as exc:
            raise LoginItemError(f"the registry value could not be read ({exc})") from exc
        return str(value)
    path = plist_path()
    try:
        data = path.read_bytes()
    except FileNotFoundError:
        return None
    except OSError as exc:
        raise LoginItemError(f"{path} could not be read ({exc})") from exc
    try:
        return " ".join(str(a) for a in plistlib.loads(data)["ProgramArguments"])
    except (plistlib.InvalidFileException, ExpatError, KeyError, TypeError, ValueError) as exc:
        raise LoginItemError(f"{path} is not a property list battlehoned wrote") from exc


def _stop_note() -> Path:
    return user_data_dir() / _STOP_NOTE


def note_stop(reason: str) -> None:
    """Keep why the companion stopped. Best effort: it never raises, so it
    cannot hide the reason it records."""
    path = _stop_note()
    when = datetime.now().astimezone().isoformat(timespec="minutes")
    try:
        _refuse_install(path, "the companion's note")
        make_private_dirs(path.parent)
        line = f"{when}: {reason[:_STOP_LIMIT]}\n"
        _replace_with(path, line.encode("utf-8", errors="replace"))
    except (OSError, BattlehonedError):
        pass


def clear_stop() -> None:
    """The companion started: the last reason no longer holds. Best effort,
    and never a removal inside an install."""
    path = _stop_note()
    with contextlib.suppress(OSError, BattlehonedError):
        _refuse_install(path, "the companion's note")
        path.unlink(missing_ok=True)


def last_stop() -> str | None:
    try:
        text = _stop_note().read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None
    return text.strip() or None


_LOG = "companion.log"
_LOG_LIMIT = 512 * 1024
# Set by a program that starts the companion with its streams on the null
# device (`battlehoned setup`): the run then logs to the file all the same.
ENV_LOG = "BATTLEHONED_COMPANION_LOG"


def log_path() -> Path:
    return user_data_dir() / _LOG


def _open_log_file(path: Path) -> int | None:
    """A descriptor for appending to `path`, or None. A symbolic link, anything
    that is not a regular file, and a file with more than one hard link are
    refused, as `mcp.CallLog` and `crewdb` refuse them: a link must never carry
    the log into another file, an install's included (L1). Never raises."""
    flags = (
        os.O_WRONLY
        | os.O_CREAT
        | os.O_APPEND
        | getattr(os, "O_NOFOLLOW", 0)
        | getattr(os, "O_BINARY", 0)
        | getattr(os, "O_CLOEXEC", 0)
    )
    try:
        try:
            before = os.lstat(path)
        except FileNotFoundError:
            before = None
        if before is not None and (
            not stat.S_ISREG(before.st_mode) or bool(getattr(before, "st_reparse_tag", 0))
        ):
            return None
        fd = os.open(path, flags, 0o600)
    except OSError:
        return None
    try:
        opened = os.fstat(fd)
        if not stat.S_ISREG(opened.st_mode) or opened.st_nlink > 1:
            raise OSError("not a plain log file")
        if os.name == "nt":
            # No O_NOFOLLOW there: the file at the path is the one opened.
            after = os.lstat(path)
            if after.st_ino != opened.st_ino or bool(getattr(after, "st_reparse_tag", 0)):
                raise OSError("the log file changed as it was opened")
    except OSError:
        os.close(fd)
        return None
    return fd


class _LogRaw(io.RawIOBase):
    """The log as a raw stream that keeps the file to `_LOG_LIMIT`: before a
    write that would pass it, the file moves to `companion.log.old` and a new
    one starts. Where that fails (Windows will not move a file another process
    has open) the file is emptied in place; where that fails too, writes are
    dropped until it works. No write raises, and nothing here stops the
    companion. Two processes may have the file open."""

    def __init__(self, path: Path, fd: int) -> None:
        self._path = path
        self._fd: int | None = fd

    def writable(self) -> bool:
        return True

    def fileno(self) -> int:
        if self._fd is None:
            raise OSError("the log is closed")
        return self._fd

    def _make_room(self, extra: int) -> bool:
        """Whether `extra` bytes may be written now."""
        if self._fd is None:
            self._fd = _open_log_file(self._path)
            if self._fd is None:
                return False
        if os.fstat(self._fd).st_size + extra <= _LOG_LIMIT:
            return True
        os.close(self._fd)
        self._fd = None
        with contextlib.suppress(OSError):
            self._path.replace(self._path.with_name(_LOG + ".old"))
        self._fd = _open_log_file(self._path)
        if self._fd is None:
            return False
        if os.fstat(self._fd).st_size + extra > _LOG_LIMIT:
            try:
                os.ftruncate(self._fd, 0)
            except OSError:
                return False
        return True

    def write(self, b: Any) -> int:
        data = bytes(b)
        try:
            if self._make_room(len(data)) and self._fd is not None:
                view = memoryview(data)
                while view:
                    view = view[os.write(self._fd, view) :]
        except (OSError, ValueError):
            pass
        return len(data)

    def close(self) -> None:
        if self._fd is not None:
            with contextlib.suppress(OSError):
                os.close(self._fd)
            self._fd = None
        super().close()


def use_log_when_no_console() -> Path | None:
    """A program with no console (`pythonw.exe`, which the login entry runs on
    Windows) has no `sys.stdout` or `sys.stderr`: they are `None`, so a
    `print` is lost and a `logging` handler on the stream stops. Each stream
    that is `None` becomes the one file `companion.log` in the user data
    directory (appended, one line at a time, kept to a size while the run
    goes on); a stream that exists is left alone. A start with `ENV_LOG` set
    (`battlehoned setup`, which gives its child the null device) replaces both
    instead, and takes the variable out of the environment so no child of this
    run sees it. Returns the file, or None when nothing was replaced or the
    file could not be opened: this never raises, never follows a link, and
    never writes inside an install."""
    forced = os.environ.pop(ENV_LOG, "") != ""
    if sys.stdout is not None and sys.stderr is not None and not forced:
        return None
    path = log_path()
    try:
        _refuse_install(path, "the companion's log")
        make_private_dirs(path.parent)
    except (OSError, BattlehonedError):
        return None
    fd = _open_log_file(path)
    if fd is None:
        return None
    stream = io.TextIOWrapper(
        io.BufferedWriter(_LogRaw(path, fd), buffer_size=1),
        encoding="utf-8",
        errors="replace",
        line_buffering=True,
        write_through=True,
    )
    when = datetime.now().astimezone().isoformat(timespec="seconds")
    stream.write(f"--- {when}: the companion started with no console (process {os.getpid()})\n")
    if sys.stdout is None or forced:
        sys.stdout = stream
    if sys.stderr is None or forced:
        sys.stderr = stream
    return path

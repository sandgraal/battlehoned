"""The companion's start-at-login entry (M26-41, ADR-0053 decision 4), and the
note of why the companion last stopped by itself.

The entry is one of two things, per user, and nothing else:

- macOS: the LaunchAgent property list `~/Library/LaunchAgents/<LABEL>.plist`;
- Windows: the value `VALUE` under
  `HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run`.

It runs `wowlab companion --tray` by the absolute path of the installed tool.
On Windows that is the tool's own `pythonw.exe -m wowlab_core companion
--tray`, which has no console: the `wowlab.exe` script is a console program,
and a login that started it left a black window open that closing killed the
companion (M30-11). With no stdout and stderr there, the run writes what it
would print to `companion.log` in the user data directory
(`use_log_when_no_console`).
Nothing here starts a program: the system reads the entry at the next login.
Neither is inside a game install.

A run started at login has no terminal anyone is reading, so when the
companion stops by itself, or cannot start, it keeps the reason in one file in
the user data directory, which `wowlab companion login show` prints.
"""

from __future__ import annotations

import contextlib
import importlib
import os
import plistlib
import sys
from datetime import datetime
from pathlib import Path
from typing import Any
from xml.parsers.expat import ExpatError

from wowlab_core.errors import WowlabError
from wowlab_core.lookstore import refuse_install
from wowlab_core.snapshot import make_private_dirs, user_data_dir

LABEL = "io.github.sandgraal.wowlab.companion"
VALUE = "wowlab companion"
_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
_ARGUMENTS = ("companion", "--tray")
# Windows ignores a Run value's command line longer than this.
_RUN_LIMIT = 260
_STOP_NOTE = "companion-stopped.txt"
_STOP_LIMIT = 1000


class LoginItemError(WowlabError):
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
    """The `wowlab` script of the Python running this: the installed tool's
    own, whatever `PATH` holds at login."""
    exe = sys.executable
    name = "wowlab.exe" if _platform() == "win32" else "wowlab"
    path = Path(exe).parent / name
    if not exe or not path.is_absolute() or not path.is_file():
        raise LoginItemError(
            f"no {name} program beside the running Python ({path.parent}); install wowlab with "
            "`uv tool install` and run this from that install"
        )
    return path


def command() -> list[str]:
    """The command a login runs, and what `wowlab setup` starts right away:
    on Windows `windows_command()` (no console), elsewhere the installed
    tool's `wowlab` and the companion's arguments."""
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
        return [str(pythonw), "-P", "-m", "wowlab_core", *_ARGUMENTS]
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
    """Write the entry, replacing wowlab's own earlier one. Returns the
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
    if _require_platform() == "win32":
        reg = _winreg()
        try:
            with reg.OpenKey(reg.HKEY_CURRENT_USER, _RUN_KEY, 0, reg.KEY_SET_VALUE) as key:
                reg.DeleteValue(key, VALUE)
        except FileNotFoundError:
            return False
        except OSError as exc:
            raise LoginItemError(f"the registry value could not be removed ({exc})") from exc
        return True
    path = plist_path()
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
        raise LoginItemError(f"{path} is not a property list wowlab wrote") from exc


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
    except (OSError, WowlabError):
        pass


def clear_stop() -> None:
    """The companion started: the last reason no longer holds. Best effort,
    and never a removal inside an install."""
    path = _stop_note()
    with contextlib.suppress(OSError, WowlabError):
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


def log_path() -> Path:
    return user_data_dir() / _LOG


def use_log_when_no_console() -> Path | None:
    """A program with no console (`pythonw.exe`, which the login entry runs on
    Windows) has no `sys.stdout` or `sys.stderr`: they are `None`, so a
    `print` is lost and a `logging` handler on the stream stops. Where either
    is `None`, both become the one file `companion.log` in the user data
    directory, appended, one line at a time, and kept to a size (the earlier
    log moves to `companion.log.old`). Returns the file, or None when both
    streams exist or the file could not be opened: this never raises, and
    never writes inside an install."""
    if sys.stdout is not None and sys.stderr is not None:
        return None
    path = log_path()
    try:
        _refuse_install(path, "the companion's log")
        make_private_dirs(path.parent)
        with contextlib.suppress(OSError):
            if path.stat().st_size > _LOG_LIMIT:
                path.replace(path.with_name(_LOG + ".old"))
        stream = path.open("a", encoding="utf-8", errors="replace", buffering=1)
    except (OSError, WowlabError):
        return None
    when = datetime.now().astimezone().isoformat(timespec="seconds")
    stream.write(f"--- {when}: the companion started with no console (process {os.getpid()})\n")
    if sys.stdout is None:
        sys.stdout = stream
    if sys.stderr is None:
        sys.stderr = stream
    return path

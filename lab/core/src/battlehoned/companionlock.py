"""companionlock: one companion at a time (M30-09).

A lock on a small file in the user data directory (never in an install). The
system holds it for the running process and releases it when the process ends
for any reason, a crash included, so a stale lock cannot stop the next start:
`fcntl.flock` on macOS and Linux, `msvcrt.locking` on Windows (both standard
library; no new dependency, no ctypes). The file is never written to or truncated; the lock is what counts.
"""

from __future__ import annotations

import os
import stat
import sys
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path
from typing import Any

from battlehoned import sync
from battlehoned.errors import BattlehonedError
from battlehoned.snapshot import make_private_dirs, user_data_dir

__all__ = [
    "STILL_QUITTING",
    "AlreadyRunningError",
    "held",
    "hold",
    "lock_path",
    "mark_quitting",
    "quitting",
    "quitting_path",
    "running",
]

STILL_QUITTING = (
    "The companion is still quitting: it is finishing the step it was on. "
    "Start it again once it has closed."
)

_FILE = "companion.lock"
# A second lock, held by a companion that was asked to quit and is finishing
# (M31-26), so a start in that time can say so.
_QUITTING_FILE = "companion.quitting.lock"
_marks: list[int] = []  # the quitting lock's descriptor, once taken
_O_BINARY = getattr(os, "O_BINARY", 0)
_O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)
_REPARSE = 0x400  # Windows FILE_ATTRIBUTE_REPARSE_POINT: a link, a junction


class AlreadyRunningError(BattlehonedError):
    """Another companion holds the lock."""


def lock_path() -> Path:
    """`<user data dir>/battlehoned/companion.lock`."""
    return user_data_dir() / _FILE


def quitting_path() -> Path:
    """`<user data dir>/battlehoned/companion.quitting.lock`."""
    return user_data_dir() / _QUITTING_FILE


def _platform() -> str:
    return sys.platform


def _msvcrt() -> Any:
    import msvcrt

    return msvcrt


def _try_lock(fd: int) -> bool:
    """Take the lock on the open file; False when another process holds it."""
    if _platform() == "win32":
        msvcrt = _msvcrt()
        try:
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        except OSError:
            return False
        return True
    import fcntl

    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def _unlock(fd: int) -> None:
    if _platform() == "win32":
        msvcrt = _msvcrt()
        try:
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        except OSError:
            pass
        return
    import fcntl

    with suppress(OSError):
        fcntl.flock(fd, fcntl.LOCK_UN)


def _open(path: Path) -> int:
    """A lock file, opened as it is: never truncated or written (the lock
    is the system's, the content is nothing). Refused when the name is a link
    or anything but a regular file with one name, so a link or a hard link
    cannot point the open at a file of the player's."""
    sync._refuse_place(path.parent)
    try:
        make_private_dirs(path.parent)
    except OSError as exc:
        raise BattlehonedError(f"{path.parent}: {exc.strerror or exc}") from None
    sync._refuse_place(path.parent)
    try:
        before = os.lstat(path)
    except FileNotFoundError:
        before = None
    except OSError as exc:
        raise BattlehonedError(f"{path} could not be looked at ({exc.strerror or exc})") from None
    if before is not None and (
        stat.S_ISLNK(before.st_mode) or getattr(before, "st_file_attributes", 0) & _REPARSE
    ):
        raise BattlehonedError(
            f"{path} is a link; battlehoned does not use it for the companion's lock"
        )
    try:
        fd = os.open(path, os.O_RDWR | os.O_CREAT | _O_BINARY | _O_NOFOLLOW, 0o600)
    except OSError as exc:
        raise BattlehonedError(f"{path} could not be opened ({exc.strerror or exc})") from None
    held = os.fstat(fd)
    if not stat.S_ISREG(held.st_mode) or held.st_nlink != 1:
        os.close(fd)
        raise BattlehonedError(
            f"{path} is not a plain file with one name; battlehoned does not use it for the lock"
        )
    return fd


@contextmanager
def hold() -> Iterator[None]:
    """Hold the companion lock for the block; `AlreadyRunningError` when
    another companion has it."""
    fd = _open(lock_path())
    try:
        if not _try_lock(fd):
            raise AlreadyRunningError("the companion is already running")
        try:
            yield
        finally:
            while _marks:  # before the lock itself: never quitting, not running
                mark = _marks.pop()
                _unlock(mark)
                os.close(mark)
            _unlock(fd)
    finally:
        os.close(fd)


def mark_quitting() -> None:
    """Say that the companion holding the lock was asked to quit and is
    finishing. Let go with the lock (`hold`), or when the process ends. A
    mark that cannot be made is not made: quitting goes on."""
    if _marks:
        return
    with suppress(BattlehonedError, OSError):
        fd = _open(quitting_path())
        if _try_lock(fd):
            _marks.append(fd)
        else:
            os.close(fd)


def quitting() -> bool:
    """Whether a companion that is finishing before it closes holds its mark.
    A mark that cannot be looked at says nothing: not quitting."""
    return _probe(quitting_path()) is True


def running() -> bool:
    """Whether a companion holds the lock now (taken and let go at once)."""
    try:
        with hold():
            return False
    except AlreadyRunningError:
        return True


def held(path: Path) -> bool:
    """Whether a companion holds the lock file at `path`, another folder's
    (the one of before the rename, M30-14). The file is only read: never made,
    and False when it is not there or is not a plain file, which no companion
    locks. A file that cannot be looked at or opened counts as held: the
    caller is about to change what a companion writes."""
    return _probe(path) is not False


def _probe(path: Path) -> bool | None:
    """Whether another holder has the lock on the file at `path`, only read;
    None when it cannot be looked at or opened."""
    try:
        if not stat.S_ISREG(os.lstat(path).st_mode):
            return False
        fd = os.open(path, os.O_RDONLY | _O_BINARY | _O_NOFOLLOW)
    except FileNotFoundError:
        return False
    except OSError:
        return None
    try:
        if not _try_lock(fd):
            return True
        _unlock(fd)
        return False
    finally:
        os.close(fd)

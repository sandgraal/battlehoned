"""companionlock: one companion at a time (M30-09).

A lock on a small file in the user data directory (never in an install). The
system holds it for the running process and releases it when the process ends
for any reason, a crash included, so a stale lock cannot stop the next start:
`fcntl.flock` on macOS and Linux, `msvcrt.locking` on Windows (both standard
library; no new dependency, no ctypes). The file's content (the process id) is
only for a human; the lock is what counts.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path
from typing import Any

from wowlab_core import sync
from wowlab_core.errors import WowlabError
from wowlab_core.snapshot import make_private_dirs, user_data_dir

__all__ = ["AlreadyRunningError", "hold", "lock_path", "running"]

_FILE = "companion.lock"
_O_BINARY = getattr(os, "O_BINARY", 0)
_O_NOFOLLOW = getattr(os, "O_NOFOLLOW", 0)


class AlreadyRunningError(WowlabError):
    """Another companion holds the lock."""


def lock_path() -> Path:
    """`<user data dir>/wowlab/companion.lock`."""
    return user_data_dir() / _FILE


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


def _open() -> int:
    path = lock_path()
    sync._refuse_place(path.parent)
    try:
        make_private_dirs(path.parent)
    except OSError as exc:
        raise WowlabError(f"{path.parent}: {exc.strerror or exc}") from None
    sync._refuse_place(path.parent)
    try:
        return os.open(path, os.O_RDWR | os.O_CREAT | _O_BINARY | _O_NOFOLLOW, 0o600)
    except OSError as exc:
        raise WowlabError(f"{path} could not be opened ({exc.strerror or exc})") from None


@contextmanager
def hold() -> Iterator[None]:
    """Hold the companion lock for the block; `AlreadyRunningError` when
    another companion has it."""
    fd = _open()
    try:
        if not _try_lock(fd):
            raise AlreadyRunningError("the companion is already running")
        try:
            os.ftruncate(fd, 0)
            os.write(fd, f"{os.getpid()}\n".encode("ascii"))
        except OSError:
            pass
        try:
            yield
        finally:
            _unlock(fd)
    finally:
        os.close(fd)


def running() -> bool:
    """Whether a companion holds the lock now (taken and let go at once)."""
    try:
        with hold():
            return False
    except AlreadyRunningError:
        return True

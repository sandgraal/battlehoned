"""A file another thread or process has open, on Windows (M30-25).

Windows refuses to replace a file that is open, and to open one while it is
being replaced; both pass in a moment. POSIX does neither, and nothing is
tried twice there."""

from __future__ import annotations

import errno
import os
import time
from collections.abc import Callable

__all__ = ["retry_busy"]

_TRIES = 51
_PAUSE_S = 0.04  # 50 pauses: about 2 seconds in all
_BUSY = (5, 32)  # access denied, sharing violation
_sleep = time.sleep


def _on_windows() -> bool:
    return os.name == "nt"


def _busy(exc: PermissionError) -> bool:
    code = getattr(exc, "winerror", None)
    if code is None:
        # `os.open` goes through the C runtime, which reports both as EACCES
        # and keeps no Windows error code.
        return exc.errno == errno.EACCES
    return code in _BUSY


def retry_busy[T](action: Callable[[], T]) -> T:
    """`action()`. On Windows, while it fails because the file is in use, it
    is tried again for about 2 seconds, and the last error is raised. Any
    other error, and every error elsewhere, is raised at once."""
    for _ in range(_TRIES - 1):
        try:
            return action()
        except PermissionError as exc:
            if not (_on_windows() and _busy(exc)):
                raise
        _sleep(_PAUSE_S)
    return action()

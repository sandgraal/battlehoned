"""A settings file in use on Windows is tried again (M30-25).

Constructed: Windows's refusals are raised by hand, so every platform runs
these."""

from __future__ import annotations

import errno
import os
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from battlehoned import bnet, sync, winbusy


def _refusal(winerror: int | None, number: int = errno.EACCES) -> PermissionError:
    exc = PermissionError(number, "Access is denied")
    exc.winerror = winerror  # type: ignore[attr-defined]
    return exc


@pytest.fixture
def pauses(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    slept: list[float] = []
    monkeypatch.setattr(winbusy, "_sleep", slept.append)
    monkeypatch.setattr(winbusy, "_on_windows", lambda: True)
    return slept


def _fail_replace(
    monkeypatch: pytest.MonkeyPatch, target: Path, times: int, exc: Callable[[], OSError]
) -> list[int]:
    real = Path.replace
    calls: list[int] = []

    def replace(self: Path, other: Any) -> Path:
        if Path(other) == target:
            calls.append(1)
            if len(calls) <= times:
                raise exc()
        return real(self, other)

    monkeypatch.setattr(Path, "replace", replace)
    return calls


def _fail_open(
    monkeypatch: pytest.MonkeyPatch, target: Path, times: int, exc: Callable[[], OSError]
) -> list[int]:
    real = os.open
    calls: list[int] = []

    def opened(path: Any, flags: int, *args: Any, **kwargs: Any) -> int:
        if Path(path) == target:
            calls.append(1)
            if len(calls) <= times:
                raise exc()
        return real(path, flags, *args, **kwargs)

    monkeypatch.setattr(os, "open", opened)
    return calls


def _names(folder: Path) -> list[str]:
    return sorted(p.name for p in folder.iterdir())


@pytest.mark.parametrize("code", [5, 32])
def test_a_busy_replace_is_tried_again_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float], code: int
) -> None:
    path = tmp_path / "state.json"
    calls = _fail_replace(monkeypatch, path, 3, lambda: _refusal(code))
    sync._write_private(path, b"new")
    assert len(calls) == 4
    assert pauses == [0.04] * 3
    assert path.read_bytes() == b"new"
    assert _names(tmp_path) == ["state.json"]


@pytest.mark.parametrize("code", [5, 32, None])
def test_a_busy_open_is_tried_again_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float], code: int | None
) -> None:
    path = tmp_path / "state.json"
    sync._write_private(path, b"kept")
    calls = _fail_open(monkeypatch, path, 3, lambda: _refusal(code))
    assert sync._read_private(path, owner_only=True) == b"kept"
    assert len(calls) == 4
    assert len(pauses) == 3


def test_a_replace_that_stays_busy_gives_up_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float]
) -> None:
    path = tmp_path / "state.json"
    path.write_bytes(b"old")
    calls = _fail_replace(monkeypatch, path, 10_000, lambda: _refusal(5))
    with pytest.raises(sync.SyncError) as caught:
        sync._write_private(path, b"new")
    assert str(caught.value) == f"{path}: Access is denied"
    assert len(calls) == len(pauses) + 1
    assert sum(pauses) == pytest.approx(2.0)
    assert path.read_bytes() == b"old"
    assert _names(tmp_path) == ["state.json"]


def test_an_open_that_stays_busy_gives_up_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float]
) -> None:
    path = tmp_path / "state.json"
    sync._write_private(path, b"kept")
    _fail_open(monkeypatch, path, 10_000, lambda: _refusal(None))
    with pytest.raises(sync.SyncError) as caught:
        sync._read_private(path, owner_only=True)
    assert str(caught.value) == f"{path} could not be read (Access is denied)"
    assert sum(pauses) == pytest.approx(2.0)


@pytest.mark.parametrize(
    "exc",
    [
        lambda: _refusal(19),
        lambda: _refusal(None, errno.EPERM),
        lambda: OSError(errno.ENOSPC, "No space left on device"),
    ],
)
def test_another_error_is_not_tried_again_constructed(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    pauses: list[float],
    exc: Callable[[], OSError],
) -> None:
    path = tmp_path / "state.json"
    calls = _fail_replace(monkeypatch, path, 10_000, exc)
    with pytest.raises(sync.SyncError):
        sync._write_private(path, b"new")
    assert len(calls) == 1
    assert pauses == []
    assert _names(tmp_path) == []


def test_nothing_is_tried_again_off_windows_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float]
) -> None:
    monkeypatch.setattr(winbusy, "_on_windows", lambda: False)
    path = tmp_path / "state.json"
    sync._write_private(path, b"kept")
    replaced = _fail_replace(monkeypatch, path, 10_000, lambda: _refusal(5))
    with pytest.raises(sync.SyncError):
        sync._write_private(path, b"new")
    opened = _fail_open(monkeypatch, path, 10_000, lambda: _refusal(None))
    with pytest.raises(sync.SyncError):
        sync._read_private(path, owner_only=True)
    assert (len(replaced), len(opened), pauses) == (1, 1, [])
    assert _names(tmp_path) == ["state.json"]


def test_a_busy_blizzard_client_file_is_replaced_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, pauses: list[float]
) -> None:
    path = tmp_path / "client.json"
    calls = _fail_replace(monkeypatch, path, 2, lambda: _refusal(32))
    bnet._write_private(path, b"new")
    assert len(calls) == 3
    assert path.read_bytes() == b"new"
    assert _names(tmp_path) == ["client.json"]

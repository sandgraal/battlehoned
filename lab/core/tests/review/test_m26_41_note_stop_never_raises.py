# Probe from review of m26/41-login; reproduces note_stop raising UnicodeEncodeError on a reason with a surrogate
"""`loginitem.note_stop` promises it never raises, so it cannot hide the
reason it records. A reason carrying a lone surrogate (a path with bytes
that are not UTF-8, decoded with surrogateescape) makes `write_text` raise
UnicodeEncodeError, which the `except (OSError, BattlehonedError)` does not catch;
in `_companion_serve` that replaces the exception it was recording.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from battlehoned import loginitem


@pytest.fixture(autouse=True)
def _data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(loginitem, "user_data_dir", lambda: tmp_path / "data")


def test_positive_control_a_plain_reason_is_kept() -> None:
    loginitem.note_stop("plain reason")
    assert (loginitem.last_stop() or "").endswith("plain reason")


def test_constructed_a_reason_with_a_surrogate_does_not_raise() -> None:
    loginitem.note_stop("cannot read /games/\udcff/Logs")  # must not raise

# Probe from review of m30/02-setup-command; reproduces setup's one yes counting for a login made while the question waited
# ruff: noqa: F811
"""Constructed: the install, the site and the matches are `test_cli_sync`'s
constructed stand-ins (no request leaves the test).

ADR-0050's amendment of 2026-12-21: the one yes in `battlehoned setup` covers the
characters and scopes named in that question, to the site named. `_log_in`
resets `shown` for a new login, and `_send_packets` refuses to count a packet
as shown when the kept device token changed while it was being sent ("a login
made while this was being sent: the site may now be another account's, so
nothing counts as sent to it or shown"). `_setup_consent_for_later` writes
`shown: True` with no such check, so a yes given to login A's question opens
the companion's sending for a login B made in another terminal meanwhile.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_setup import ALL_YES, LINE, _no_records, quiet, run  # noqa: F401
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    URL,
    Site,
    matches,
    reports,
    root,
    site,
    user_data,
)

from battlehoned import sync
from battlehoned.cli import _cmd_sync

_ORIGINAL_ASK = _cmd_sync._setup_ask
OTHER_TOKEN = "wld_" + "b" * 64


def _ask_with_a_login_meanwhile(question: str, *, default: bool) -> bool:
    if question.startswith("Allow battlehoned to send these"):
        # Another terminal logs in to another account on the same site while
        # this question waits: what `_log_in` does to the state and the token.
        with sync.state_locked():
            state = sync.read_state().without_sent(URL)
            sync.save_state(state.model_copy(update={"shown": False, "crew_shown": []}))
            sync.save_device(sync.DeviceToken(OTHER_TOKEN, URL, "2026-12-22T00:00:00+00:00"))
        return True
    return _ORIGINAL_ASK(question, default=default)


def test_positive_control_the_yes_counts_when_no_login_came_between_constructed(
    site: Site, reports: dict[str, Any], root: Path
) -> None:
    _no_records(root)
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert "Allow battlehoned to send these" in done.output
    state = sync.read_state()
    assert state.shown is False and state.any_consent(sync.read_device())


def test_a_login_made_while_the_question_waited_is_not_agreed_to_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _no_records(root)
    monkeypatch.setattr(_cmd_sync, "_setup_ask", _ask_with_a_login_meanwhile)
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    kept = sync.read_device()
    assert kept is not None and kept.secret() == OTHER_TOKEN
    # The player agreed for login A; login B was never asked about.
    state = sync.read_state()
    assert state.shown is False and not state.any_consent(kept)

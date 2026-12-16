# Probe from review of m26/43-sync-setup, now asserting the owner's decision
# (ADR-0050 amendment of 2026-12-15): in `sync setup`, a yes to sending after
# the summary marks the first packet shown, full view opened or not.
# ruff: noqa: F811
"""Constructed: the site, the matches and the reports are `test_cli_sync`'s
constructed stand-ins (no request leaves the test).

The companion refuses to start, and stops, while `shown` is False. `sync
setup` sets it on the player's yes to the send, which follows a summary that
names the site and an offer of the whole packet (ADR-0050 amendment of
2026-12-15). A no to the send leaves it unset.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    CODE,
    Site,
    configure,
    constructed_match,
    ingests,
    matches,
    reports,
    root,
    run,
    site,
    user_data,
)

from wowlab_core import cli, companion, sync
from wowlab_core.cli import _cmd_sync


@pytest.fixture(autouse=True)
def _no_tables(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})


def _companion() -> companion.Companion:
    return companion.Companion(
        watched=lambda: (("log", 1, 1),),
        sync_pass=lambda: cli._cmd_companion._one_pass(None, None),
        paused=lambda: sync.read_state().paused,
        set_paused=lambda p: None,
        clock=lambda: 1000.0,
    )


def test_positive_control_full_view_seen_then_companion_sends(
    site: Site, reports: dict[str, Any], matches: list[Any]
) -> None:
    configure()
    # code, opt in yes, show everything YES, send yes
    done = run("setup", CODE, stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert '"schema_version"' in done.output  # the whole packet was shown
    assert sync.read_state().shown is True
    before = len(ingests(site))
    matches.append(constructed_match("final"))
    _companion().tick()
    assert len(ingests(site)) == before + 1


def test_yes_after_the_summary_counts_as_shown_without_the_full_view(
    site: Site, reports: dict[str, Any], matches: list[Any]
) -> None:
    configure()
    # code, opt in yes, show everything NO (the default), send yes
    done = run("setup", CODE, stdin="y\nn\ny\n")
    assert done.exit_code == 0, done.output
    assert '"schema_version"' not in done.output  # the full view was not opened
    # the site is named before the yes to sending
    said = done.output
    assert said.index("Ready to send to constructedsite.supabase.co") < said.index(
        "Send this to constructedsite.supabase.co?"
    )
    assert sync.read_state().shown is True
    before = len(ingests(site))
    matches.append(constructed_match("final"))
    _companion().tick()
    assert len(ingests(site)) == before + 1

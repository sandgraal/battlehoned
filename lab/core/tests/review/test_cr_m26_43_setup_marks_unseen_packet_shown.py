# Probe from review of m26/43-sync-setup; reproduces `sync setup` marking the first packet shown when the player declined the full view, after which the companion sends unattended.
# ruff: noqa: F811
"""Constructed: the site, the matches and the reports are `test_cli_sync`'s
constructed stand-ins (no request leaves the test).

`wowlab sync` shows the whole first packet of a login before it sends it,
and only then sets `shown`; the companion refuses to start, and stops,
while `shown` is False (ADR-0053 decision 2: "every consent gate holds (the
first packet shown, ...)"). `sync setup` shows a one-line-per-character
summary, offers the whole packet behind a question that defaults to no,
and sets `shown` whatever the answer was.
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


def test_declined_full_view_does_not_count_as_shown(
    site: Site, reports: dict[str, Any], matches: list[Any]
) -> None:
    configure()
    # code, opt in yes, show everything NO (the default), send yes
    done = run("setup", CODE, stdin="y\nn\ny\n")
    assert done.exit_code == 0, done.output
    assert '"schema_version"' not in done.output  # the packet was never shown
    assert sync.read_state().shown is False, (
        "setup marked the first packet shown although the player declined to see it"
    )

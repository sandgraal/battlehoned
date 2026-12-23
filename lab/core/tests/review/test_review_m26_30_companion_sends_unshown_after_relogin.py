# Probe from review of m26/30-background-companion; reproduces a running companion sending the whole first packet unshown after `battlehoned sync login` resets `shown`.
# ruff: noqa: F811
"""Constructed: the matches are `test_cli_sync`'s constructed summaries.

`battlehoned sync login` sets `shown` back to False so the next send to the new
login shows the whole packet and asks (the invite may be another account's).
The companion checks `shown` only when it starts; its passes call
`_sync_send(yes=True, json_out=True)`, which answers that question itself.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    CODE,
    Site,
    constructed_match,
    ingests,
    login,
    matches,
    opt_in,
    root,
    run,
    site,
    user_data,
)

from battlehoned import cli, companion, sync


def _companion() -> companion.Companion:
    return companion.Companion(
        watched=lambda: (("log", 1, 1),),
        sync_pass=lambda: cli._cmd_companion._one_pass(None, None),
        paused=lambda: sync.read_state().paused,
        set_paused=lambda p: None,
        clock=lambda: 1000.0,
    )


def test_positive_control_a_shown_state_sends(site: Site, matches: list[Any]) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    _companion().tick()
    assert len(ingests(site)) == 1


def test_a_relogin_while_running_does_not_send_unshown(site: Site, matches: list[Any]) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    c = _companion()  # started: `shown` was True
    # The player logs in again (a new invite) while the companion runs.
    site.codes.add(CODE)
    assert run("login", CODE).exit_code == 0
    assert sync.read_state().shown is False
    matches.append(constructed_match("final"))
    c.tick()
    assert ingests(site) == [], "the companion sent the first packet of a new login unshown"

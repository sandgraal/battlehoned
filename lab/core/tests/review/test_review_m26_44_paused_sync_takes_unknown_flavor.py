# Probe from review of m26/43-sync-fixes; reproduces `battlehoned sync --flavor <unknown>` exiting 0 while paused instead of refusing the folder.
"""Constructed: `test_cli_sync`'s install and site. The positive control is
the same unknown flavor refused when sending is not paused."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    Site,
    login,
    opt_in,
    root,
    run,
    site,
    user_data,
)


def test_an_unknown_flavor_is_refused_when_not_paused_constructed(site: Site) -> None:  # noqa: F811
    login()
    opt_in("--on", "gear_talents")
    got = run("--yes", "--flavor", "_no_such_folder_")
    assert got.exit_code != 0, got.output


def test_an_unknown_flavor_is_refused_when_paused_constructed(site: Site) -> None:  # noqa: F811
    login()
    opt_in("--on", "gear_talents")
    assert run("pause").exit_code == 0
    got = run("--yes", "--flavor", "_no_such_folder_")
    assert got.exit_code != 0, got.output

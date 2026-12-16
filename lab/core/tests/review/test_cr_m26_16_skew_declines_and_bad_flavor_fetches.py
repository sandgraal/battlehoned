# Probe from review of m26/16-plan-queue; reproduces a slow local clock marking plans declined, and a bad --flavor fetching plans and exiting 0.
"""Two things the fix round at 7827013a introduced in `sync apply`.

1. A plan queued more than `syncplan.SKEW` ahead of this computer's clock
   (the computer's clock runs slow) is refused as malformed and marked
   `declined` on the site, though the player was never asked. A local clock
   condition is not the player's no; the plan should stay waiting.
2. `--flavor` is no longer checked before the fetch (`_open` was replaced by
   `_discover`): an unknown folder fetches the plans, leaves each waiting,
   and exits 0, where before it was a usage error with nothing fetched.

Constructed: the plans and the stand-in site of `test_cli_sync_apply.py`, in
the captured tree copied into `tmp_path`; nothing reads or writes a real
install and no network is reached.
"""

# ruff: noqa: F811  (fixtures imported from test_cli_sync_apply are requested by name)
from __future__ import annotations

import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    Site,
    _stamp,
    flavor,  # noqa: F401  (autouse: the captured tree)
    idle,  # noqa: F401  (autouse: no client in the process table)
    no_listening,  # noqa: F401  (autouse)
    proposal_plan,
    run,
    site,  # noqa: F401
    user_data,  # noqa: F401  (autouse)
)


def test_positive_control_a_plan_queued_now_is_applied(site: Site, flavor: Path) -> None:
    # Since ADR-0054 (M28-04) no question is asked: a plan queued now applies.
    plan = proposal_plan()
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == [(plan["id"], "applied")]


def test_a_slow_local_clock_does_not_decline_the_plan(site: Site, flavor: Path) -> None:
    plan = proposal_plan(
        created_at=_stamp(timedelta(minutes=10)), expires_at=_stamp(timedelta(hours=23))
    )
    site.plans = [plan]
    done = run("sync", "apply", input="y\n")
    assert "queued in the future" in done.stdout
    # The player was never asked, so the site must not hear "declined".
    assert site.marks == [], (done.stdout, done.stderr)


def test_an_unknown_flavor_is_refused_before_anything_is_fetched(site: Site, flavor: Path) -> None:
    site.plans = [proposal_plan()]
    done = run("sync", "apply", "--flavor", "_nosuch_", input="y\n")
    assert done.exit_code != 0, (done.stdout, done.stderr)
    assert site.requests == []

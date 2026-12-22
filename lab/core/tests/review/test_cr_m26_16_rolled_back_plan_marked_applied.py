# Probe from review of m26/16-plan-queue; reproduces a plan whose guard transaction rolled back being marked applied on the site.
"""`sync apply` decides a plan was applied when the guard journal grew while
it ran (`_apply_plan`). A transaction that opens and then rolls back is also
journaled (closed `rolled_back`), so the journal grows by one record even
though nothing was written. Here the character's AddOns.txt changes while
the question waits (the player answers yes after something else wrote the
file): `addons enable` rolls its write back and exits with an error, yet
the site is told the plan was applied, and the plan leaves the queue.

Expected (the command's own help): "a plan that failed stays waiting there
until it expires", so no mark is sent. Since ADR-0054 (M28-04) a failed plan
is told to the site once as refused, so the expectation is that mark, never
applied; the race runs where the question was (`_plan_yes`).

Constructed: the plan and the stand-in site of `test_cli_sync_apply.py`, in
the captured tree copied into `tmp_path`; nothing reads or writes a real
install and no network is reached.
"""

# ruff: noqa: F811  (fixtures imported from test_cli_sync_apply are requested by name)
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    CHAR_ADDONS,
    SPEC,
    Site,
    flavor,  # noqa: F401  (autouse: the captured tree)
    idle,  # noqa: F401  (autouse: no client in the process table)
    make_plan,
    no_listening,  # noqa: F401  (autouse)
    run,
    site,  # noqa: F401
    user_data,  # noqa: F401  (autouse)
)

from battlehoned import cli, guard


def _plan() -> dict[str, object]:
    return make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})


def test_positive_control_unraced_plan_is_marked_applied(site: Site, flavor: Path) -> None:
    plan = _plan()
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert b"Necrosis: enabled" in (flavor / CHAR_ADDONS).read_bytes()
    assert site.marks == [(plan["id"], "applied")]


def test_rolled_back_plan_is_not_marked_applied(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    addons = flavor / CHAR_ADDONS
    plan = _plan()
    site.plans = [plan]

    def yes_after_the_file_changed(question: str) -> None:
        # The file changes where the question was (constructed).
        addons.write_bytes(addons.read_bytes() + b"SomethingElse: enabled\n")

    monkeypatch.setattr(cli, "_plan_yes", yes_after_the_file_changed)
    done = run("sync", "apply")
    # The write was rolled back: Necrosis is still off.
    assert b"Necrosis: disabled" in addons.read_bytes()
    (record,) = guard.history()
    assert record.rolled_back
    # So the plan failed: the site hears refused, once, never applied.
    assert site.marks == [(plan["id"], "refused")], (done.stdout, done.stderr)

# Probe from review of m28/04-one-click-apply; reproduces a plan refused for its own reason being run again because the game started just after
"""A plan that fails for a reason of its own (here the local check refuses
a binding command the character does not have) is turned into `waiting`,
forgotten (`without_plan`) and run again at the next fetch, when the game
happens to be running (or cannot be told) just after it failed.
`_take_plans` asks `_plans_blocked(inst)` after any refusal, not whether
the refusal was the write gate's client check.

Expected (ADR-0054, the `sync apply` help): "a refused plan is not tried
again"; it is reported refused, once.

Constructed: the plan and the stand-in site of `test_cli_sync_apply.py`,
in the captured tree copied into `tmp_path`; the game "starts" by swapping
the fake process table. Nothing reads or writes a real install and no
network is reached.
"""

# ruff: noqa: F811  (fixtures imported from test_cli_sync_apply are requested by name)
from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    SPEC,
    FakeProcess,
    Site,
    _use_table,
    flavor,  # noqa: F401  (autouse: the captured tree)
    idle,  # noqa: F401  (autouse: no client in the process table)
    no_listening,  # noqa: F401  (autouse)
    proposal_plan,
    run,
    site,  # noqa: F401
    user_data,  # noqa: F401  (autouse)
)

from battlehoned import cli


def _refused_plan() -> dict[str, Any]:
    """A plan the local check refuses (constructed: no such command)."""
    return proposal_plan(
        body={
            "character": SPEC,
            "changes": [{"op": "bind", "key": "CTRL-F11", "command": "NOT_A_COMMAND"}],
        }
    )


def _counting(monkeypatch: pytest.MonkeyPatch, start_game: Path | None) -> list[int]:
    real = cli._run_plan
    runs: list[int] = []

    def counted(*a: Any, **k: Any) -> None:
        runs.append(1)
        try:
            real(*a, **k)
        finally:
            if start_game is not None and len(runs) == 1:
                # The game starts just after the first run failed (constructed).
                _use_table(monkeypatch, FakeProcess(7300, "World of Warcraft", str(start_game)))

    monkeypatch.setattr(cli, "_run_plan", counted)
    return runs


def test_positive_control_refused_plan_runs_once(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = _refused_plan()
    site.plans = [plan]
    runs = _counting(monkeypatch, None)
    first = run("sync", "apply")
    assert first.exit_code == 0, (first.stdout, first.stderr)
    run("sync", "apply")
    assert site.marks == [(plan["id"], "refused")]
    assert len(runs) == 1


def test_refused_plan_is_not_run_again_when_the_game_starts_after_it(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = _refused_plan()
    site.plans = [plan]
    exe = flavor / "World of Warcraft Classic.app" / "Contents" / "MacOS" / "World of Warcraft"
    runs = _counting(monkeypatch, exe)
    first = run("sync", "apply")
    assert first.exit_code == 0, (first.stdout, first.stderr)
    _use_table(monkeypatch)  # the game is closed again
    second = run("sync", "apply")
    assert second.exit_code == 0, (second.stdout, second.stderr)
    # Refused for its own reason the first time: told once, never run again.
    assert len(runs) == 1, (first.stdout, second.stdout)
    assert site.marks == [(plan["id"], "refused")]

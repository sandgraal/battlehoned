"""The plan outcomes migration, applied to a throwaway Postgres (M28-04, ADR-0054).

`web/supabase/migrations/*_plan_outcomes.sql` on top of every earlier
migration, in `test_sync_migration.py`'s container (skipped with its reason
when Docker or the pinned image is missing). A device marks a plan applied
with the snapshot it wrote after, or refused; an earlier device's three
argument call still works; a snapshot id is only an applied plan's and only
of the store's shape; another player's plan is still out of reach.

Every player, plan and snapshot id here is constructed.
"""

from __future__ import annotations

from typing import Any

import pytest
from test_plans_migration import PROFILE, _player, _queue
from test_sync_migration import Postgres, _q
from test_sync_migration import pg as pg  # the module-scoped container

SNAP = "20261216T101500.123456Z-0123abcd"


def _mark(
    pg: Postgres,
    token: str,
    plan: str,
    outcome: str,
    snapshot: str | None = None,
    *,
    ok: bool = True,
) -> str:
    extra = "" if snapshot is None else f", snapshot_id => {_q(snapshot)}"
    sql = (
        f"select public.plan_mark(device_token => {_q(token)}, plan_id => {_q(plan)}::uuid, "
        f"outcome => {_q(outcome)}{extra});"
    )
    return pg.value(sql, role="anon") if ok else pg.fails(sql, role="anon")


@pytest.fixture(scope="module")
def two(pg: Postgres) -> dict[str, Any]:
    a, token_a = _player(pg)
    b, token_b = _player(pg)
    return {"a": a, "b": b, "token_a": token_a, "token_b": token_b}


def _row(pg: Postgres, plan: str) -> str:
    return pg.value(
        f"select status || ' ' || coalesce(snapshot_id, '-') || ' ' || (decided_at is not null)"
        f" from public.plans where id = '{plan}';"
    )


def test_applied_with_its_snapshot(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert _mark(pg, two["token_a"], plan, "applied", SNAP) == "applied"
    assert _row(pg, plan) == f"applied {SNAP} true"
    # The player reads it back in their own session, for the site's undo.
    me = {"role": "authenticated", "uid": two["a"]}
    assert pg.value(f"select snapshot_id from public.plans where id = '{plan}';", **me) == SNAP


def test_refused_once_and_never_again(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert _mark(pg, two["token_a"], plan, "refused") == "refused"
    assert _row(pg, plan) == "refused - true"
    assert "not pending" in _mark(pg, two["token_a"], plan, "applied", ok=False)


def test_an_earlier_devices_three_argument_call_still_works(
    pg: Postgres, two: dict[str, Any]
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    sql = f"select public.plan_mark({_q(two['token_a'])}, {_q(plan)}::uuid, 'declined');"
    assert pg.value(sql, role="anon") == "declined"
    assert _row(pg, plan) == "declined - true"


@pytest.mark.parametrize(
    ("outcome", "snapshot"),
    [
        pytest.param("refused", SNAP, id="constructed-snapshot-on-refused"),
        pytest.param("declined", SNAP, id="constructed-snapshot-on-declined"),
        pytest.param("applied", "../../etc", id="constructed-path"),
        pytest.param("applied", SNAP + "\n", id="constructed-line-feed"),
        pytest.param("applied", "20261216T101500Z-0123abcd", id="constructed-short"),
        pytest.param("expired", None, id="constructed-expired-outcome"),
        pytest.param("pending", None, id="constructed-pending-outcome"),
    ],
)
def test_constructed_bad_marks_are_refused_and_change_nothing(
    pg: Postgres, two: dict[str, Any], outcome: str, snapshot: str | None
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert _mark(pg, two["token_a"], plan, outcome, snapshot, ok=False)
    assert _row(pg, plan) == "pending - false"


def test_another_players_plan_cannot_be_marked(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert "no such plan" in _mark(pg, two["token_b"], plan, "applied", SNAP, ok=False)
    assert _row(pg, plan) == "pending - false"


def test_a_player_cannot_set_the_snapshot_or_the_new_status(
    pg: Postgres, two: dict[str, Any]
) -> None:
    me = {"role": "authenticated", "uid": two["a"]}
    plan = _queue(pg, two["a"], "profile", PROFILE)
    for change in (f"snapshot_id = {_q(SNAP)}", "status = 'refused'"):
        assert "permission denied" in pg.fails(
            f"update public.plans set {change} where id = '{plan}';", **me
        )
    assert _row(pg, plan) == "pending - false"

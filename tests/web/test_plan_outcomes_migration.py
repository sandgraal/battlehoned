"""The plan claims and outcomes migration, on a throwaway Postgres (M28-04, ADR-0054).

`web/supabase/migrations/*_plan_outcomes.sql` on top of every earlier
migration, in `test_sync_migration.py`'s container (skipped with its reason
when Docker or the pinned image is missing).

A player has two computers logged in. A plan is claimed by one of them
alone (`plans_claim`): the winner gets its body, the other gets null, and a
claimed plan is no longer listed. Only the claiming device marks it, applied
with the snapshot it wrote after, or refused; a claim given back
(`plans_release`) is pending again; a claim nobody reports still expires.
Another player's plan is out of reach, and a player cannot set a plan's
status, device or snapshot.

Every player, plan and snapshot id here is constructed.
"""

from __future__ import annotations

import json
from typing import Any

import pytest
from test_plans_migration import PROFILE, _pending, _player, _queue
from test_sync_migration import Postgres, _login, _q
from test_sync_migration import pg as pg  # the module-scoped container

SNAP = "20261216T101500.123456Z-0123abcd"


def _claim(pg: Postgres, token: str, plan: str) -> dict[str, Any] | None:
    text = pg.value(f"select public.plans_claim({_q(token)}, {_q(plan)}::uuid);", role="anon")
    return json.loads(text) if text else None


def _release(pg: Postgres, token: str, plan: str) -> str:
    return pg.value(f"select public.plans_release({_q(token)}, {_q(plan)}::uuid);", role="anon")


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
    """Player A with two computers (`token_a`, `token_a2`), and player B."""
    a, token_a = _player(pg)
    b, token_b = _player(pg)
    return {"a": a, "b": b, "token_a": token_a, "token_a2": _login(pg, a), "token_b": token_b}


def _row(pg: Postgres, plan: str) -> str:
    return pg.value(
        f"select status || ' ' || coalesce(snapshot_id, '-') || ' ' || (decided_at is not null)"
        f" || ' ' || (device_id is not null) from public.plans where id = '{plan}';"
    )


def test_one_computer_claims_a_plan_and_the_other_gets_nothing(
    pg: Postgres, two: dict[str, Any]
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    won = _claim(pg, two["token_a"], plan)
    assert won is not None and won["id"] == plan and won["body"] == PROFILE
    assert _claim(pg, two["token_a2"], plan) is None
    assert _claim(pg, two["token_a"], plan) is None  # not twice, either
    assert _row(pg, plan) == "claimed - false true"
    # A claimed plan is listed to no device.
    assert all(p["id"] != plan for p in _pending(pg, two["token_a2"]))
    assert all(p["id"] != plan for p in _pending(pg, two["token_a"]))


def test_only_the_claiming_computer_marks_it(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert "not claimed" in _mark(pg, two["token_a"], plan, "applied", ok=False)
    assert _claim(pg, two["token_a"], plan) is not None
    assert "not claimed by this device" in _mark(pg, two["token_a2"], plan, "applied", ok=False)
    assert _mark(pg, two["token_a"], plan, "applied", SNAP) == "applied"
    assert _row(pg, plan) == f"applied {SNAP} true true"
    # The player reads it back in their own session, for the site's undo.
    me = {"role": "authenticated", "uid": two["a"]}
    assert pg.value(f"select snapshot_id from public.plans where id = '{plan}';", **me) == SNAP
    assert "not claimed" in _mark(pg, two["token_a"], plan, "refused", ok=False)


def test_refused_once_and_never_again(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    _claim(pg, two["token_a"], plan)
    assert _mark(pg, two["token_a"], plan, "refused") == "refused"
    assert _row(pg, plan) == "refused - true true"
    assert _claim(pg, two["token_a2"], plan) is None
    assert "not claimed" in _mark(pg, two["token_a"], plan, "applied", ok=False)


def test_a_released_claim_is_pending_again_for_any_computer(
    pg: Postgres, two: dict[str, Any]
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    _claim(pg, two["token_a"], plan)
    assert _release(pg, two["token_a2"], plan) == "f"  # not its claim
    assert _release(pg, two["token_a"], plan) == "t"
    assert _row(pg, plan) == "pending - false false"
    assert any(p["id"] == plan for p in _pending(pg, two["token_a2"]))
    assert _claim(pg, two["token_a2"], plan) is not None
    assert _mark(pg, two["token_a2"], plan, "applied") == "applied"


def test_a_claim_nobody_reports_still_expires(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    _claim(pg, two["token_a"], plan)
    pg.run(
        "update public.plans set created_at = now() - interval '25 hours',"
        f" expires_at = now() - interval '1 hour' where id = '{plan}';"
    )
    _pending(pg, two["token_a2"])
    assert _row(pg, plan) == "expired - true true"
    assert "not claimed" in _mark(pg, two["token_a"], plan, "applied", ok=False)


def test_an_expired_pending_plan_cannot_be_claimed(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    pg.run(
        "update public.plans set created_at = now() - interval '25 hours',"
        f" expires_at = now() - interval '1 hour' where id = '{plan}';"
    )
    assert _claim(pg, two["token_a"], plan) is None
    assert _row(pg, plan) == "expired - true false"


@pytest.mark.parametrize(
    ("outcome", "snapshot"),
    [
        pytest.param("refused", SNAP, id="constructed-snapshot-on-refused"),
        pytest.param("declined", None, id="constructed-declined-no-longer-sent"),
        pytest.param("applied", "../../etc", id="constructed-path"),
        pytest.param("applied", SNAP + "\n", id="constructed-line-feed"),
        pytest.param("applied", "20261216T101500Z-0123abcd", id="constructed-short"),
        pytest.param("expired", None, id="constructed-expired-outcome"),
        pytest.param("claimed", None, id="constructed-claimed-outcome"),
    ],
)
def test_constructed_bad_marks_are_refused_and_change_nothing(
    pg: Postgres, two: dict[str, Any], outcome: str, snapshot: str | None
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    _claim(pg, two["token_a"], plan)
    assert _mark(pg, two["token_a"], plan, outcome, snapshot, ok=False)
    assert _row(pg, plan) == "claimed - false true"


def test_another_players_plan_cannot_be_claimed_released_or_marked(
    pg: Postgres, two: dict[str, Any]
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert _claim(pg, two["token_b"], plan) is None
    assert _row(pg, plan) == "pending - false false"
    _claim(pg, two["token_a"], plan)
    assert _release(pg, two["token_b"], plan) == "f"
    assert "no such plan" in _mark(pg, two["token_b"], plan, "applied", SNAP, ok=False)
    assert _row(pg, plan) == "claimed - false true"


def test_a_bad_token_is_refused(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    for call in (
        f"select public.plans_claim('wld_constructed', {_q(plan)}::uuid);",
        f"select public.plans_release('wld_constructed', {_q(plan)}::uuid);",
    ):
        assert "invalid device token" in pg.fails(call, role="anon")
    assert "permission denied" in pg.fails(
        "select public._plan_device('wld_constructed');", role="anon"
    )


def test_a_player_cannot_set_the_status_device_or_snapshot(
    pg: Postgres, two: dict[str, Any]
) -> None:
    me = {"role": "authenticated", "uid": two["a"]}
    plan = _queue(pg, two["a"], "profile", PROFILE)
    for change in (f"snapshot_id = {_q(SNAP)}", "status = 'claimed'", "status = 'refused'"):
        assert "permission denied" in pg.fails(
            f"update public.plans set {change} where id = '{plan}';", **me
        )
    assert _row(pg, plan) == "pending - false false"


# ─── removing a computer that holds a claim (#952 review, 20261216130000) ────


def test_removing_a_computer_that_holds_a_claim_succeeds_and_ends_the_plan(
    pg: Postgres,
) -> None:
    """The site's Remove deletes the device row in the player's own session.
    With a claimed plan it must still succeed (so the token stops working),
    and the plan is ended as refused, never handed to another computer that
    could repeat a change the removed one may have half made."""
    a, token_a = _player(pg)
    token_a2 = _login(pg, a)
    plan = _queue(pg, a, "profile", PROFILE)
    assert _claim(pg, token_a, plan) is not None
    me = {"role": "authenticated", "uid": a}
    device = pg.value(f"select device_id from public.plans where id = '{plan}';")
    pg.run(f"delete from public.devices where id = '{device}';", **me)
    assert pg.value(f"select count(*) from public.devices where id = '{device}';") == "0"
    assert "invalid device token" in pg.fails(
        f"select public.plans_pending({_q(token_a)});", role="anon"
    )
    assert _row(pg, plan) == "refused - true false"
    assert _claim(pg, token_a2, plan) is None
    assert all(p["id"] != plan for p in _pending(pg, token_a2))


def test_revoking_a_computer_in_place_ends_its_claims_and_leaves_others(
    pg: Postgres,
) -> None:
    a, token_a = _player(pg)
    token_a2 = _login(pg, a)
    held = _queue(pg, a, "profile", PROFILE)
    other = _queue(pg, a, "profile", PROFILE)
    _claim(pg, token_a, held)
    _claim(pg, token_a2, other)
    device = pg.value(f"select device_id from public.plans where id = '{held}';")
    pg.run(f"update public.devices set revoked_at = now() where id = '{device}';")
    assert _row(pg, held) == "refused - true true"
    assert _row(pg, other) == "claimed - false true"
    assert _mark(pg, token_a2, other, "applied") == "applied"


def test_deleting_a_device_with_only_decided_plans_keeps_them(pg: Postgres) -> None:
    a, token_a = _player(pg)
    plan = _queue(pg, a, "profile", PROFILE)
    _claim(pg, token_a, plan)
    _mark(pg, token_a, plan, "applied", SNAP)
    device = pg.value(f"select device_id from public.plans where id = '{plan}';")
    pg.run(f"delete from public.devices where id = '{device}';", role="authenticated", uid=a)
    assert _row(pg, plan) == f"applied {SNAP} true false"

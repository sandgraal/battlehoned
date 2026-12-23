"""The plan queue's migration, applied to a throwaway Postgres (M26-16).

`web/supabase/migrations/*_plans.sql` on top of the earlier migrations, in
the same container and Supabase stand-in as `test_sync_migration.py` (its
`pg` fixture; skipped with its reason when Docker or the pinned image is
missing). The tests act as signed-in players, as an anonymous caller, and as
a device with its token, through what the site and `battlehoned sync apply` call:
an insert under row-level security, `plans_pending`, `plans_claim` (M28-04)
and `plan_mark`.

They prove that a plan is private to its owner (another player can neither
read, list, mark nor delete it), that a player sets only a plan's kind and
body, that the body is held to `battlehoned.syncplan`'s shapes (the site's
examples in `web/fixtures/plans/` are taken; raw bytes, unknown fields and
control or bidi characters are refused), that a plan expires after 24 hours
and is then neither listed nor marked, that the RPCs refuse a bad token,
and that deleting a player removes their plans.

Every player, plan and name here is constructed.
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
import test_sync_migration
from test_sync_migration import Postgres, _login, _q

pg = test_sync_migration.pg  # the module's container fixture, shared by name

ROOT = Path(__file__).resolve().parents[2]
WEB_PLANS = sorted((ROOT / "web" / "fixtures" / "plans").glob("*.json"))


def _player(pg: Postgres) -> tuple[str, str]:
    """A new constructed player, logged in on one device: (id, device token)."""
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    return player, _login(pg, player)


def _queue(pg: Postgres, player: str, kind: str, body: object) -> str:
    return pg.value(
        f"insert into public.plans (kind, body) values ({_q(kind)}, {_q(json.dumps(body))}::jsonb)"
        " returning id;",
        role="authenticated",
        uid=player,
    )


def _page(pg: Postgres, token: str, after: str | None = None) -> tuple[str, dict[str, Any]]:
    """One page of `plans_pending`: its JSON text, and the page."""
    cursor = "null" if after is None else f"{_q(after)}::uuid"
    text = pg.value(f"select public.plans_pending({_q(token)}, {cursor});", role="anon")
    return text, json.loads(text)


def _pending(pg: Postgres, token: str) -> list[dict[str, Any]]:
    """Every pending plan, page by page, as the device reads them."""
    plans: list[dict[str, Any]] = []
    after = None
    while True:
        _, page = _page(pg, token, after)
        plans += page["plans"]
        if not page["more"]:
            return plans
        after = page["plans"][-1]["id"]


def _claim(pg: Postgres, token: str, plan: str) -> str:
    """`plans_claim` (M28-04): a plan is marked only by the device that claimed it."""
    return pg.value(f"select public.plans_claim({_q(token)}, {_q(plan)}::uuid);", role="anon")


def _mark(pg: Postgres, token: str, plan: str, outcome: str, *, ok: bool = True) -> str:
    sql = f"select public.plan_mark({_q(token)}, {_q(plan)}::uuid, {_q(outcome)});"
    return pg.value(sql, role="anon") if ok else pg.fails(sql, role="anon")


PROFILE = {"profile": "keys"}


@pytest.fixture(scope="module")
def two(pg: Postgres) -> dict[str, Any]:
    a, token_a = _player(pg)
    b, token_b = _player(pg)
    return {"a": a, "b": b, "token_a": token_a, "token_b": token_b}


def test_plans_has_row_level_security(pg: Postgres) -> None:
    assert (
        pg.value("select relrowsecurity from pg_class where oid = 'public.plans'::regclass;") == "t"
    )


def test_another_players_plan_is_unreadable_unmarkable_and_undeletable(
    pg: Postgres, two: dict[str, Any]
) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    as_b = {"role": "authenticated", "uid": two["b"]}
    assert pg.value(f"select count(*) from public.plans where id = '{plan}';", **as_b) == "0"
    assert pg.value("select count(*) from public.plans;", **as_b) == "0"
    pg.run(f"delete from public.plans where id = '{plan}';", **as_b)
    assert all(p["id"] != plan for p in _pending(pg, two["token_b"]))
    assert _claim(pg, two["token_b"], plan) == ""  # null: not B's to take
    assert "no such plan" in _mark(pg, two["token_b"], plan, "refused", ok=False)
    # Still there, still pending, for its owner.
    assert pg.value(f"select status from public.plans where id = '{plan}';") == "pending"
    assert [p["id"] for p in _pending(pg, two["token_a"])].count(plan) == 1
    assert "permission denied" in pg.fails("select count(*) from public.plans;", role="anon")


def test_a_player_sets_only_the_kind_and_the_body(pg: Postgres, two: dict[str, Any]) -> None:
    me = {"role": "authenticated", "uid": two["a"]}
    body = _q(json.dumps(PROFILE))
    for column, value in (
        ("player_id", f"'{two['b']}'"),
        ("status", "'applied'"),
        ("expires_at", "now() + interval '30 days'"),
        ("created_at", "now() - interval '1 day'"),
        ("device_id", "null"),
        ("id", f"'{uuid.uuid4()}'"),
    ):
        error = pg.fails(
            f"insert into public.plans (kind, body, {column}) values ('profile', {body}::jsonb, {value});",
            **me,
        )
        assert "permission denied" in error, column
    plan = _queue(pg, two["a"], "profile", PROFILE)
    for change in (
        "status = 'applied'",
        "expires_at = now() + interval '30 days'",
        f"body = {body}::jsonb",
    ):
        assert "permission denied" in pg.fails(
            f"update public.plans set {change} where id = '{plan}';", **me
        )
    row = pg.value(
        "select player_id || ' ' || status || ' ' || extract(epoch from expires_at - created_at)::text"
        f" || ' ' || (decided_at is null) from public.plans where id = '{plan}';"
    )
    assert row == f"{two['a']} pending 86400.000000 true"


@pytest.mark.parametrize("path", WEB_PLANS, ids=lambda p: p.name)
def test_the_sites_plans_are_taken(pg: Postgres, two: dict[str, Any], path: Path) -> None:
    sample = json.loads(path.read_text(encoding="utf-8"))
    plan = _queue(pg, two["a"], sample["kind"], sample["body"])
    (listed,) = [p for p in _pending(pg, two["token_a"]) if p["id"] == plan]
    assert listed["body"] == sample["body"] and listed["kind"] == sample["kind"]
    assert listed["schema_version"] == 1
    assert json.loads(_claim(pg, two["token_a"], plan))["body"] == sample["body"]
    assert _mark(pg, two["token_a"], plan, "refused") == "refused"


CHARACTER = "1/Constructeda"
BIND = {"op": "bind", "key": "CTRL-F11", "command": "JUMP"}


@pytest.mark.parametrize(
    ("kind", "body"),
    [
        pytest.param(
            "file", {"path": "WTF/Config.wtf", "bytes": "AAAA"}, id="constructed-raw-file"
        ),
        pytest.param(
            "proposal",
            {"character": CHARACTER, "changes": [BIND], "toml": "x"},
            id="constructed-extra-key",
        ),
        pytest.param(
            "proposal", {"character": CHARACTER, "changes": []}, id="constructed-no-change"
        ),
        pytest.param(
            "proposal", {"character": CHARACTER, "changes": [BIND] * 501}, id="constructed-too-many"
        ),
        pytest.param(
            "proposal", {"character": "Constructeda", "changes": [BIND]}, id="constructed-no-realm"
        ),
        pytest.param(
            "proposal",
            {"character": CHARACTER, "changes": [{**BIND, "command": "jump"}]},
            id="constructed-command",
        ),
        pytest.param(
            "proposal",
            {"character": CHARACTER, "changes": [{**BIND, "extra": "1"}]},
            id="constructed-change-key",
        ),
        pytest.param(
            "proposal",
            {"character": CHARACTER, "changes": [{"op": "patch", "addon": "x"}]},
            id="constructed-patch",
        ),
        pytest.param(
            "proposal",
            {
                "character": CHARACTER,
                "changes": [
                    {"op": "macro set", "scope": "account", "id": "01", "body": "a\u202eb"}
                ],
            },
            id="constructed-bidi-body",
        ),
        pytest.param(
            "proposal",
            {
                "character": CHARACTER,
                "changes": [
                    {"op": "macro set", "scope": "account", "id": "01", "body": "a\u001bb"}
                ],
            },
            id="constructed-escape-body",
        ),
        pytest.param(
            "proposal",
            {
                "character": CHARACTER,
                "changes": [{"op": "macro set", "scope": "account", "id": "01", "body": "x" * 256}],
            },
            id="constructed-long-body",
        ),
        pytest.param(
            "proposal",
            {
                "character": CHARACTER,
                "changes": [{"op": "macro add", "scope": "account", "name": 'a"b', "body": ""}],
            },
            id="constructed-quote-name",
        ),
        pytest.param(
            "proposal",
            {
                "character": CHARACTER,
                "changes": [{"op": "macro remove", "scope": "guild", "id": "01"}],
            },
            id="constructed-scope",
        ),
        pytest.param(
            "addons",
            {"character": CHARACTER, "addon": "../Evil", "state": "enabled"},
            id="constructed-addon-path",
        ),
        pytest.param(
            "addons",
            {"character": CHARACTER, "addon": "Evil\u2066", "state": "enabled"},
            id="constructed-addon-bidi",
        ),
        pytest.param(
            "addons", {"character": CHARACTER, "addon": "A", "state": "on"}, id="constructed-state"
        ),
        pytest.param("profile", {"profile": "-rf"}, id="constructed-profile-name"),
        pytest.param("profile", {"profile": 7}, id="constructed-profile-number"),
        pytest.param("profile", ["keys"], id="constructed-array"),
    ],
)
def test_constructed_bad_bodies_are_refused(
    pg: Postgres, two: dict[str, Any], kind: str, body: object
) -> None:
    error = pg.fails(
        f"insert into public.plans (kind, body) values ({_q(kind)}, {_q(json.dumps(body))}::jsonb);",
        role="authenticated",
        uid=two["a"],
    )
    assert "violates check constraint" in error


def test_an_expired_plan_is_neither_listed_nor_marked(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    # The clock moves on (as the database owner: no player can do this).
    pg.run(
        "update public.plans set created_at = now() - interval '25 hours',"
        f" expires_at = now() - interval '1 hour' where id = '{plan}';"
    )
    assert all(p["id"] != plan for p in _pending(pg, two["token_a"]))
    assert pg.value(f"select status from public.plans where id = '{plan}';") == "expired"
    assert _claim(pg, two["token_a"], plan) == ""
    assert "not claimed" in _mark(pg, two["token_a"], plan, "applied", ok=False)


def test_marking_records_the_outcome_once(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert "outcome" in _mark(pg, two["token_a"], plan, "expired", ok=False)
    assert "not claimed" in _mark(pg, two["token_a"], plan, "applied", ok=False)
    _claim(pg, two["token_a"], plan)
    assert _mark(pg, two["token_a"], plan, "applied") == "applied"
    row = pg.value(
        f"select status || ' ' || (decided_at is not null) || ' ' || (device_id is not null)"
        f" from public.plans where id = '{plan}';"
    )
    assert row == "applied true true"
    assert all(p["id"] != plan for p in _pending(pg, two["token_a"]))
    assert "not claimed" in _mark(pg, two["token_a"], plan, "refused", ok=False)


def test_the_rpcs_refuse_a_bad_token(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    for token in ("wld_constructed", "", "x" * 200):
        assert "invalid device token" in pg.fails(
            f"select public.plans_pending({_q(token)});", role="anon"
        )
        assert "invalid device token" in _mark(pg, token, plan, "applied", ok=False)
    assert "invalid device token" in pg.fails("select public.plans_pending(null);", role="anon")
    # A revoked device is refused too.
    c, token_c = _player(pg)
    pg.run(f"update public.devices set revoked_at = now() where player_id = '{c}';")
    assert "invalid device token" in pg.fails(
        f"select public.plans_pending({_q(token_c)});", role="anon"
    )
    assert pg.value(f"select status from public.plans where id = '{plan}';") == "pending"


def test_at_most_twenty_pending_plans(pg: Postgres) -> None:
    player, _ = _player(pg)
    for _ in range(20):
        _queue(pg, player, "profile", PROFILE)
    assert "too many pending plans" in pg.fails(
        "insert into public.plans (kind, body) values ('profile', '{\"profile\": \"keys\"}');",
        role="authenticated",
        uid=player,
    )


def test_anon_cannot_call_the_plan_helpers(pg: Postgres) -> None:
    for call in (
        "public._valid_plan('profile', '{}')",
        "public._plan_text('\"x\"', 0, 1, false)",
        "public._plan_keys('{}', '{}')",
        "public._plan_character('\"1/a\"')",
        "public._valid_plan_change('{}')",
    ):
        assert "permission denied" in pg.fails(f"select {call};", role="anon")


def test_deleting_a_player_removes_their_plans(pg: Postgres) -> None:
    player, _ = _player(pg)
    _queue(pg, player, "profile", PROFILE)
    pg.run(f"delete from public.players where id = '{player}';", role="authenticated", uid=player)
    assert pg.value(f"select count(*) from public.plans where player_id = '{player}';") == "0"
    other, _ = _player(pg)
    _queue(pg, other, "profile", PROFILE)
    pg.run(f"delete from auth.users where id = '{other}';")
    assert pg.value(f"select count(*) from public.plans where player_id = '{other}';") == "0"


def test_a_signed_in_player_without_a_device_cannot_queue(pg: Postgres) -> None:
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    error = pg.fails(
        "insert into public.plans (kind, body) values ('profile', '{\"profile\": \"keys\"}');",
        role="authenticated",
        uid=player,
    )
    assert "foreign key" in error


BODY_CAP = 196608  # one plan's body, 192 KiB
REPLY_CAP = 256 * 1024  # what the device reads of a reply (sync.MAX_REPLY_BYTES)


def _max_size_proposal() -> dict[str, Any]:
    """A proposal body as large as the cap allows (constructed)."""
    change = {
        "op": "macro set",
        "scope": "account",
        "id": "0100000000000001",
        "body": "\u00e9" * 255,
    }
    changes: list[dict[str, str]] = []
    while True:
        bigger = {"character": CHARACTER, "changes": [*changes, change]}
        if len(json.dumps(bigger, ensure_ascii=False).encode()) > BODY_CAP - 2048:
            return {"character": CHARACTER, "changes": changes}
        changes.append(change)


def test_a_full_queue_of_max_size_plans_drains_page_by_page(pg: Postgres) -> None:
    player, token = _player(pg)
    body = _max_size_proposal()
    queued = [_queue(pg, player, "proposal", body) for _ in range(20)]
    seen: list[str] = []
    after = None
    for _ in range(25):
        text, page = _page(pg, token, after)
        assert len(text.encode()) < REPLY_CAP
        assert page["plans"]
        seen += [p["id"] for p in page["plans"]]
        if not page["more"]:
            break
        after = page["plans"][-1]["id"]
    assert seen == queued
    # A body past the cap is refused (another player, whose queue is empty).
    player, _ = _player(pg)
    too_big = {"character": CHARACTER, "changes": body["changes"][:1] * 500}
    assert "violates check constraint" in pg.fails(
        f"insert into public.plans (kind, body) values ('proposal', {_q(json.dumps(too_big))}::jsonb);",
        role="authenticated",
        uid=player,
    )


def test_a_page_after_another_players_plan_is_refused(pg: Postgres, two: dict[str, Any]) -> None:
    plan = _queue(pg, two["a"], "profile", PROFILE)
    assert "no such plan" in pg.fails(
        f"select public.plans_pending({_q(two['token_b'])}, {_q(plan)}::uuid);", role="anon"
    )

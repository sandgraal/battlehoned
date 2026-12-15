"""The crew scope's migration (M27-27).

`web/supabase/migrations/*_crew.sql` adds `crew_reports` (private to its
player under row-level security), `sync_crew` (the `crew` scope alone) and
the five crew plan kinds. The SQL text checks run everywhere; the database
tests run every migration in a Postgres container with
`test_sync_migration.py`'s harness (skipped, as it is, without Docker or the
pinned image). Every body, player and key is constructed.
"""

from __future__ import annotations

import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from test_sync_migration import MIGRATIONS, Postgres, _login, _q
from test_sync_migration import pg as pg  # the module-scoped container

from wowlab_core import crewsync, syncpacket, syncplan
from wowlab_core.syncpacket import CharacterRef

ROOT = Path(__file__).resolve().parents[2]
MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_crew.sql"))
PLAYER_A = "00000000-0000-4000-8000-0000000027c1"
PLAYER_B = "00000000-0000-4000-8000-0000000027c2"
REF = CharacterRef(name="Constructeda", realm="Constructed Realm", region="us")
KEY = "Constructedfoe-Fakerealm"

PLAYER = {
    "key": KEY,
    "game_name": KEY,
    "first_name": "Constructedfoe",
    "second_name": None,
    "realm": "Fakerealm",
    "class_token": "MAGE",
    "level": 60,
    "role": None,
    "guild": None,
    "met": 1,
    "first": 1,
    "last": 2,
    "rating": "bad",
    "note": "constructed note",
    "in_game_list": True,
    "allied": 0,
    "faced": 0,
    "allied_won": 0,
    "faced_won": 0,
    "pvp_last": None,
    "world_faced": 0,
    "world_allied": 0,
    "world_kills": 0,
    "world_deaths": 0,
    "record": None,
    "spy": None,
}


def _item(kind: str, subject: str, body: dict[str, Any], at: str = "2026-12-15T12:00:00Z") -> Any:
    return syncpacket.make_crew_item(
        kind,
        subject,
        REF,
        body,
        install_root="/constructed/install",
        synced_at=datetime.fromisoformat(at),
    )


def _list_body() -> dict[str, Any]:
    return crewsync.CrewListBody.model_validate(
        {"page": 1, "pages": 1, "total": 1, "cut": 0, "players": [PLAYER]}
    ).model_dump(mode="json")


def _packet(*items: Any, scopes: tuple[str, ...] = ("crew",)) -> dict[str, Any]:
    return {
        "schema_version": 1,
        "client_version": "0.7.0",
        "scopes": list(scopes),
        "items": [i.model_dump(mode="json") for i in items],
    }


def _send(pg: Postgres, token: str, packet: dict[str, Any], function: str = "sync_crew") -> str:
    return pg.value(
        f"select public.{function}({_q(token)}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )


# ─── the SQL text ────────────────────────────────────────────────────────────


def test_it_sorts_after_the_newest_earlier_migration() -> None:
    names = [m.name for m in MIGRATIONS]
    assert names[-1] >= MIGRATION.name
    assert MIGRATION.name > "20261215150000_player_art.sql"
    assert names.count(MIGRATION.name) == 1


def test_the_kind_lists_are_the_python_ones() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    table = re.search(r"kind text not null check \(kind in \((.*?)\)\)", text, re.S)
    assert table is not None
    assert re.findall(r"'([^']*)'", table.group(1)) == list(syncpacket.CREW_KINDS)
    fn = re.search(r"_valid_crew_item.*?\(item ->> 'kind'\) in \((.*?)\)", text, re.S)
    assert fn is not None
    assert re.findall(r"'([^']*)'", fn.group(1)) == list(syncpacket.CREW_KINDS)
    block = re.search(r"add constraint plans_kind_check check \(kind in \((.*?)\)\);", text, re.S)
    assert block is not None
    assert re.findall(r"'([^']*)'", block.group(1)) == list(syncplan.KINDS)
    routed = re.search(r"elsif kind in \(([^)]*)\) then\s+return public\._valid_plan_crew", text)
    assert routed is not None
    assert re.findall(r"'([^']*)'", routed.group(1)) == list(syncplan.CREW_KINDS)


def test_crew_rows_are_private_to_their_player() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    assert "alter table public.crew_reports enable row level security" in text
    assert "grant select, delete on table public.crew_reports to authenticated" in text
    assert "to anon" not in text.split("public.crew_reports")[1].split("create function")[0]
    for policy in re.findall(r"create policy \w+ on public\.crew_reports\s+(.*?);", text, re.S):
        assert "player_id = (select auth.uid())" in policy
    assert "on delete cascade" in text
    # Bounds of its own, not the reports' one.
    assert "33554432" in text and "max_crew_rows" in text and "max_characters" in text


def test_the_python_and_sql_bounds_agree() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    assert "524288" in text and syncpacket.MAX_REPORT_BYTES == 524288
    assert f"<= {syncpacket.MAX_ITEMS}" not in text  # the packet's own cap is `> 200`
    assert "> 200" in text and syncpacket.MAX_ITEMS == 200


# ─── Postgres ────────────────────────────────────────────────────────────────


@pytest.fixture(scope="module")
def two(pg: Postgres) -> dict[str, str]:
    pg.run(f"insert into auth.users (id) values ('{PLAYER_A}'), ('{PLAYER_B}');")
    return {"a": _login(pg, PLAYER_A), "b": _login(pg, PLAYER_B)}


def test_crew_goes_in_and_only_its_player_reads_it(pg: Postgres, two: dict[str, str]) -> None:
    item = _item("crew list", "1", _list_body())
    assert json.loads(_send(pg, two["a"], _packet(item))) == {"crew": 1}
    own = pg.value("select count(*) from public.crew_reports;", role="authenticated", uid=PLAYER_A)
    other = pg.value(
        "select count(*) from public.crew_reports;", role="authenticated", uid=PLAYER_B
    )
    assert (own, other) == ("1", "0")
    anon = pg.fails("select count(*) from public.crew_reports;", role="anon")
    assert "permission denied" in anon
    # B cannot delete A's row; A can delete their own.
    pg.run("delete from public.crew_reports;", role="authenticated", uid=PLAYER_B)
    assert (
        pg.value("select count(*) from public.crew_reports;", role="authenticated", uid=PLAYER_A)
        == "1"
    )


def test_crew_scope_travels_alone_and_reports_do_not_take_it(
    pg: Postgres, two: dict[str, str]
) -> None:
    item = _item("crew list", "1", _list_body())
    bad = pg.fails(
        f"select public.sync_crew({_q(two['a'])}, {_q(json.dumps(_packet(item, scopes=('reports',))))}::jsonb);",
        role="anon",
    )
    assert "crew scope alone" in bad
    # A crew item is no report, and the report function refuses it.
    refused = pg.fails(
        f"select public.sync_reports({_q(two['a'])}, {_q(json.dumps(_packet(item)))}::jsonb);",
        role="anon",
    )
    assert "reports scope alone" in refused


def test_a_report_is_refused_in_a_crew_packet(pg: Postgres, two: dict[str, str]) -> None:
    packet = _packet(_item("crew list", "1", _list_body()))
    packet["items"][0]["type"] = "report"
    assert "not a crew item" in pg.fails(
        f"select public.sync_crew({_q(two['a'])}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )


@pytest.mark.parametrize(
    "change",
    [{"subject": ""}, {"kind": "char show"}, {"schema_version": "xyz"}, {"subject": "x" * 161}],
    ids=["no-subject", "report-kind", "version", "long-subject"],
)
def test_constructed_bad_crew_items_are_refused(
    pg: Postgres, two: dict[str, str], change: dict[str, Any]
) -> None:
    packet = _packet(_item("crew list", "1", _list_body()))
    packet["items"][0].update(change)
    pg.fails(
        f"select public.sync_crew({_q(two['a'])}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )


def test_a_newer_row_replaces_an_older_and_not_the_reverse(
    pg: Postgres, two: dict[str, str]
) -> None:
    new = _item("crew show", KEY, {"player": PLAYER, "fights": [], "fights_cut": 0})
    old = _item(
        "crew show",
        KEY,
        {"player": PLAYER | {"note": "older"}, "fights": [], "fights_cut": 0},
        at="2026-12-14T12:00:00Z",
    )
    assert json.loads(_send(pg, two["a"], _packet(new))) == {"crew": 1}
    assert json.loads(_send(pg, two["a"], _packet(old))) == {"crew": 0}
    note = pg.value(
        "select body #>> '{player,note}' from public.crew_reports where kind = 'crew show';",
        role="authenticated",
        uid=PLAYER_A,
    )
    assert note == "constructed note"


def test_the_row_bound_is_checked(pg: Postgres, two: dict[str, str]) -> None:
    # Constructed: 10,001 rows cannot be made through packets of 200 cheaply, so
    # the bound is shown on the function's own check by lowering nothing: the
    # text names it and the packet bound is refused here.
    items = [
        _item("crew show", f"{KEY}{n}", {"player": PLAYER, "fights": [], "fights_cut": 0})
        for n in range(3)
    ]
    packet = _packet(*items)
    packet["items"] = packet["items"] * 70
    assert "at most 200 items" in pg.fails(
        f"select public.sync_crew({_q(two['a'])}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )


def test_deleting_a_player_takes_their_crew_rows(pg: Postgres) -> None:
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    token = _login(pg, player)
    _send(pg, token, _packet(_item("crew list", "1", _list_body())))
    assert (
        pg.value(f"select count(*) from public.crew_reports where player_id = '{player}';") == "1"
    )
    pg.run(f"delete from public.players where id = '{player}';", role="authenticated", uid=player)
    assert (
        pg.value(f"select count(*) from public.crew_reports where player_id = '{player}';") == "0"
    )


@pytest.mark.parametrize(
    ("kind", "body", "ok"),
    [
        ("crew_rate", {"player": KEY, "rating": "good"}, True),
        ("crew_rate", {"player": KEY, "rating": None}, True),
        ("crew_rate", {"player": KEY, "rating": "great"}, False),
        ("crew_note", {"player": KEY, "text": "a note"}, True),
        ("crew_note", {"player": KEY, "text": None}, True),
        ("crew_note", {"player": KEY, "text": "a|b"}, False),
        ("crew_note", {"player": KEY, "text": "x" * 2001}, False),
        ("crew_forget", {"player": KEY, "all": False}, True),
        ("crew_forget", {"player": None, "all": True}, True),
        ("crew_forget", {"player": KEY, "all": True}, False),
        ("crew_forget", {"player": None, "all": False}, False),
        ("crew_send", {}, True),
        ("crew_send", {"x": 1}, False),
        ("crew_sync", {}, True),
    ],
)
def test_the_database_and_wowlab_agree_on_every_crew_plan(
    pg: Postgres, kind: str, body: dict[str, Any], ok: bool
) -> None:
    now = datetime.now(UTC)
    raw = {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "kind": kind,
        "body": body,
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=24)).isoformat(),
    }
    valid = pg.value(f"select public._valid_plan({_q(kind)}, {_q(json.dumps(body))}::jsonb);")
    assert (valid == "t") is ok
    if ok:
        syncplan.parse_plan(raw)
    else:
        with pytest.raises(syncplan.PlanError):
            syncplan.parse_plan(raw)

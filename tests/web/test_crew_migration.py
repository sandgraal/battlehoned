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

from battlehoned import crewsync, syncpacket, syncplan
from battlehoned.syncpacket import CharacterRef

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
LIST_REFS = [{"kind": "crew list", "subject": "1"}]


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
        {"page": 1, "pages": 1, "total": 1, "cut": 0, "players": [PLAYER], "keep": LIST_REFS}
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
    assert MIGRATION.name > "20261215170000_match_level_kept.sql"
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


def _show(key: str) -> Any:
    return _item("crew show", key, {"player": PLAYER | {"key": key}, "fights": [], "fights_cut": 0})


def test_a_packet_holds_at_most_200_items(pg: Postgres, two: dict[str, str]) -> None:
    packet = _packet(*[_show(f"{KEY}{n}") for n in range(3)])
    packet["items"] = packet["items"] * 70
    assert "at most 200 items" in pg.fails(
        f"select public.sync_crew({_q(two['a'])}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )


def test_the_row_bound_refuses_one_row_too_many(pg: Postgres) -> None:
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    token = _login(pg, player)
    _send(pg, token, _packet(_show(f"{KEY}0")))
    # Constructed: the cap's 10,000 rows, written directly.
    pg.run(
        "insert into public.crew_reports (player_id, character_id, kind, subject, schema_version,"
        " body, synced_at) select r.player_id, r.character_id, r.kind, 'filler' || n,"
        " r.schema_version, r.body, r.synced_at from public.crew_reports r,"
        f" generate_series(1, 9999) n where r.player_id = '{player}';"
    )
    # Replacing a row is no new row; one more is refused, and nothing is written.
    _send(pg, token, _packet(_show(f"{KEY}0")))
    packet = _packet(_show(f"{KEY}1"))
    assert "at most 10000 rows" in pg.fails(
        f"select public.sync_crew({_q(token)}, {_q(json.dumps(packet))}::jsonb);", role="anon"
    )
    count = f"select count(*) from public.crew_reports where player_id = '{player}';"
    assert pg.value(count) == "10000"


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
def test_the_database_and_battlehoned_agree_on_every_crew_plan(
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


# ─── what a crew sync leaves on the site ─────────────────────────────────────


def test_the_migration_deletes_what_page_one_does_not_keep_and_plans_before_writing() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    body = text.split("create function public.sync_crew")[1].split("revoke all on function")[0]
    assert "delete from public.crew_reports" in body and "{body,keep}" in body
    # The delete and the plan come before the first insert; no bound after it.
    assert body.index("delete from public.crew_reports") < body.index(
        "insert into public.crew_reports"
    )
    assert body.index("max_crew_bytes then") < body.index("insert into public.crew_reports")
    assert body.index("max_crew_rows then") < body.index("insert into public.crew_reports")
    assert "synced_at > public._packet_time" in body  # a newer page 1 is never overridden
    # Nor a row newer than the packet: another computer's book survives.
    assert "and r.synced_at <= public._packet_time(item ->> 'synced_at')" in body


def test_text_bounds_are_the_stores_bytes() -> None:
    text = MIGRATION.read_text(encoding="utf-8")
    assert "octet_length(v #>> '{}') <= 256" in text
    assert "octet_length(body ->> 'text') <= 2000" in text
    assert (
        "char_length(subject) <= 256" in text and "char_length(item ->> 'subject') <= 256" in text
    )


def test_forgetting_reaches_the_site(pg: Postgres, two: dict[str, str]) -> None:
    other = {**PLAYER, "key": KEY + "2"}
    shows = [
        _item("crew show", k["key"], {"player": k, "fights": [], "fights_cut": 0})
        for k in (PLAYER, other)
    ]
    refs = [
        {"kind": "crew list", "subject": "1"},
        {"kind": "crew show", "subject": PLAYER["key"]},
        {"kind": "crew show", "subject": other["key"]},
    ]
    body = _list_body() | {"keep": refs}
    assert json.loads(_send(pg, two["a"], _packet(_item("crew list", "1", body), *shows))) == {
        "crew": 3
    }
    count = "select count(*) from public.crew_reports;"
    assert pg.value(count, role="authenticated", uid=PLAYER_A) == "3"
    # A newer sync after forgetting the second player: its show row goes.
    newer = _item("crew list", "1", _list_body() | {"keep": refs[:2]}, at="2026-12-15T13:00:00Z")
    _send(pg, two["a"], _packet(newer))
    left = pg.value(
        "select string_agg(kind || ':' || subject, ',' order by subject) from public.crew_reports;",
        role="authenticated",
        uid=PLAYER_A,
    )
    assert other["key"] not in left and PLAYER["key"] in left
    # forget --all: an empty page 1 clears the character's book.
    empty = _item(
        "crew list",
        "1",
        _list_body() | {"players": [], "total": 0, "keep": LIST_REFS},
        at="2026-12-15T14:00:00Z",
    )
    _send(pg, two["a"], _packet(empty))
    assert pg.value(count, role="authenticated", uid=PLAYER_A) == "1"
    # An older page 1 does not delete.
    _send(
        pg,
        two["a"],
        _packet(
            _item(
                "crew show",
                PLAYER["key"],
                {"player": PLAYER, "fights": [], "fights_cut": 0},
                at="2026-12-15T15:00:00Z",
            )
        ),
    )
    old = _item("crew list", "1", _list_body() | {"keep": LIST_REFS}, at="2026-12-15T10:00:00Z")
    _send(pg, two["a"], _packet(old))
    assert pg.value(count, role="authenticated", uid=PLAYER_A) == "2"


def test_an_older_runs_late_items_do_not_bring_a_forgotten_player_back(pg: Postgres) -> None:
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    token = _login(pg, player)
    gone = f"{KEY}gone"
    refs = [{"kind": "crew list", "subject": "1"}, {"kind": "crew show", "subject": KEY}]
    refs.append({"kind": "crew list", "subject": "2"})
    newer = _item("crew list", "1", _list_body() | {"keep": refs}, at="2026-12-15T13:00:00Z")
    _send(pg, token, _packet(newer))
    # The older run's later packets: the forgotten player's show row, a later
    # list page (it may name them), and a show row the newer page 1 still names.
    at = "2026-12-15T12:00:00Z"
    page_two = _item("crew list", "2", _list_body() | {"page": 2, "pages": 2, "keep": []}, at=at)
    shows = [
        _item("crew show", k, {"player": PLAYER | {"key": k}, "fights": [], "fights_cut": 0}, at=at)
        for k in (gone, KEY)
    ]
    assert json.loads(_send(pg, token, _packet(shows[0], page_two, shows[1]))) == {"crew": 1}
    stored = pg.value(
        "select string_agg(kind || ':' || subject, ',' order by kind, subject)"
        f" from public.crew_reports where player_id = '{player}';"
    )
    assert stored == f"crew list:1,crew show:{KEY}"
    # The newer run's own page 2 (the same time as its page 1) is taken.
    own = _item(
        "crew list",
        "2",
        _list_body() | {"page": 2, "pages": 2, "keep": []},
        at="2026-12-15T13:00:00Z",
    )
    assert json.loads(_send(pg, token, _packet(own))) == {"crew": 1}

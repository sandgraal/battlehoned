"""The site's first migration, applied to a throwaway Postgres (M26-05).

`web/supabase/migrations/*_init.sql` is applied to a fresh `postgres` container
behind a minimal stand-in for what Supabase provides (the `anon` and
`authenticated` roles, `auth.users` and `auth.uid()`, which reads the
`request.jwt.claim.sub` setting as Supabase's does). The tests then act as
two signed-in players and as an anonymous visitor, through the same functions
the site and the companion call: `create_invite`, `redeem_invite`,
`sync_ingest` and `public_recap`.

They prove row-level security (player B reads none of player A's rows and
cannot add to or delete them), that the public recap holds no opponent or
killer name and cannot be listed, that a final summary replaces its
provisional one in place, that bad tokens, versions and scopes are refused,
and that deleting a player removes every row.

Skipped with a reason when Docker is missing, its daemon is down, or the
pinned image is not already present (the test never pulls one: no network
from tests). To run it: `docker pull postgres:17-alpine`.

Every packet and player here is constructed; the names are made up.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from wowlab_core.syncpacket import (
    CharacterRef,
    CharacterSnapshot,
    ClassRecord,
    GearItem,
    Killer,
    MatchSummary,
    OpponentRecord,
    PlayerFigures,
    SyncPacket,
    make_match_id,
)

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / "web" / "supabase" / "migrations").glob("*.sql"))
IMAGE = "postgres:17-alpine"
TABLES = ("players", "characters", "matches", "match_opponents", "devices", "invites", "sync_log")

# What Supabase provides before any migration runs, reduced to what this one uses.
SUPABASE_STAND_IN = """
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
-- Supabase grants every new table and function in public to these roles by
-- default; the migration must revoke what it does not mean to give.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on functions to anon, authenticated;
"""

PLAYER_A = "00000000-0000-4000-8000-00000000000a"
PLAYER_B = "00000000-0000-4000-8000-00000000000b"
A_OPPONENT = "Constructedfoeofa"
A_KILLER = "Constructedkillerofa"


def _docker_reason() -> str | None:
    if not MIGRATIONS:
        return "no migration under web/supabase/migrations"
    if shutil.which("docker") is None:
        return "docker is not on PATH"
    info = subprocess.run(["docker", "info"], capture_output=True, text=True, timeout=30)
    if info.returncode != 0:
        return "the docker daemon is not running"
    image = subprocess.run(["docker", "image", "inspect", IMAGE], capture_output=True, timeout=30)
    if image.returncode != 0:
        return f"{IMAGE} is not present (docker pull {IMAGE}); tests never pull"
    return None


class Postgres:
    def __init__(self, name: str) -> None:
        self.name = name

    def run(
        self, sql: str, *, role: str | None = None, uid: str | None = None, check: bool = True
    ) -> subprocess.CompletedProcess[str]:
        prelude = ["begin;"]
        if role:
            prelude.append(f"set local role {role};")
        if uid:
            prelude.append(f"set local request.jwt.claim.sub = '{uid}';")
        script = "\n".join([*prelude, sql, "commit;"]) + "\n"
        done = subprocess.run(
            [
                "docker",
                "exec",
                "-i",
                self.name,
                "psql",
                "-X",
                "-q",
                "-At",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                "postgres",
                "-d",
                "postgres",
            ],
            input=script,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if check and done.returncode != 0:
            raise AssertionError(f"psql failed: {done.stderr}")
        return done

    def value(self, sql: str, **kw: Any) -> str:
        return self.run(sql, **kw).stdout.strip()

    def fails(self, sql: str, **kw: Any) -> str:
        done = self.run(sql, check=False, **kw)
        assert done.returncode != 0, f"expected failure, got {done.stdout!r}"
        return done.stderr


@pytest.fixture(scope="module")
def pg() -> Iterator[Postgres]:
    reason = _docker_reason()
    if reason:
        pytest.skip(reason)
    name = f"wowlab-m26-05-pg-{uuid.uuid4().hex[:12]}"
    subprocess.run(
        [
            "docker",
            "run",
            "-d",
            "--rm",
            "--name",
            name,
            "-e",
            "POSTGRES_HOST_AUTH_METHOD=trust",
            "--network",
            "none",
            IMAGE,
        ],
        check=True,
        capture_output=True,
        timeout=60,
    )
    try:
        deadline = time.monotonic() + 60
        db = Postgres(name)
        while True:
            # pg_isready passes during the image's init restart; a query proves it.
            probe = subprocess.run(
                ["docker", "exec", name, "psql", "-U", "postgres", "-Atc", "select 1"],
                capture_output=True,
                text=True,
                timeout=30,
            )
            if probe.returncode == 0 and probe.stdout.strip() == "1":
                time.sleep(1)
                again = subprocess.run(
                    ["docker", "exec", name, "psql", "-U", "postgres", "-Atc", "select 1"],
                    capture_output=True,
                    text=True,
                    timeout=30,
                )
                if again.returncode == 0:
                    break
            if time.monotonic() > deadline:
                raise AssertionError(f"postgres did not start: {probe.stderr}")
            time.sleep(0.5)
        db.run(SUPABASE_STAND_IN)
        for migration in MIGRATIONS:
            db.run(migration.read_text(encoding="utf-8"))
        db.run(f"insert into auth.users (id) values ('{PLAYER_A}'), ('{PLAYER_B}');")
        yield db
    finally:
        subprocess.run(["docker", "rm", "-f", name], capture_output=True, timeout=60)


def _q(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def constructed_match(me: CharacterRef, *, status: str, opponent: str, killer: str) -> MatchSummary:
    start = datetime(2026, 12, 13, 20, 0, tzinfo=UTC)
    return MatchSummary(
        match_id=make_match_id(me, "Warsong Gulch", start),
        character=me,
        map_name="Warsong Gulch",
        kind="battleground",
        bracket="20-29",
        level=29,
        started_at=start,
        duration_seconds=600 if status == "provisional" else 1200,
        result="unknown" if status == "provisional" else "win",
        status=status,  # type: ignore[arg-type]
        player=PlayerFigures(damage=1000, healing=50, killing_blows=4, deaths=1),
        killers=[Killer(name=killer, spell="Backstab", spell_id=53, at_seconds=100.0)],
        opponents=[OpponentRecord(name=opponent, class_name="ROGUE", fights=3, wins=2, losses=1)],
        classes=[ClassRecord(class_name="ROGUE", opponents=2, wins=2, losses=1)],
    )


def constructed_packet(me: CharacterRef, *, status: str, opponent: str, killer: str) -> str:
    snapshot = CharacterSnapshot(
        character=me,
        taken_at=datetime(2026, 12, 13, 21, 0, tzinfo=UTC),
        level=29,
        class_name="WARRIOR",
        gear=[GearItem(slot="head", item_id=1234)],
        talents="constructed",
    )
    packet = SyncPacket(
        client_version="0.7.0",
        scopes=["matches", "gear_talents"],
        items=[constructed_match(me, status=status, opponent=opponent, killer=killer), snapshot],
    )
    return packet.model_dump_json()


def _login(pg: Postgres, player: str) -> str:
    code = pg.value("select public.create_invite();", role="authenticated", uid=player)
    token = pg.value(f"select public.redeem_invite({_q(code)});", role="anon")
    assert token.startswith("wld_") and len(token) == 4 + 64
    return token


def _ingest(pg: Postgres, token: str, packet: str) -> dict[str, Any]:
    out = pg.value(f"select public.sync_ingest({_q(token)}, {_q(packet)}::jsonb);", role="anon")
    return json.loads(out)  # type: ignore[no-any-return]


@pytest.fixture(scope="module")
def world(pg: Postgres) -> dict[str, Any]:
    a = CharacterRef(name="Constructeda", realm="Constructed Realm", region="us")
    b = CharacterRef(name="Constructedb", realm="Constructed Realm", region="us")
    token_a, token_b = _login(pg, PLAYER_A), _login(pg, PLAYER_B)
    first = _ingest(
        pg,
        token_a,
        constructed_packet(a, status="provisional", opponent=A_OPPONENT, killer=A_KILLER),
    )
    final = _ingest(
        pg, token_a, constructed_packet(a, status="final", opponent=A_OPPONENT, killer=A_KILLER)
    )
    _ingest(
        pg,
        token_b,
        constructed_packet(
            b, status="final", opponent="Constructedfoeofb", killer="Constructedkillerofb"
        ),
    )
    return {"a": a, "token_a": token_a, "token_b": token_b, "first": first, "final": final}


def test_every_public_table_has_row_level_security(pg: Postgres) -> None:
    rows = pg.value(
        "select relname || ':' || relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace"
        " where n.nspname = 'public' and c.relkind = 'r' order by relname;"
    ).splitlines()
    assert sorted(rows) == sorted(f"{table}:true" for table in TABLES)


def test_token_and_code_are_stored_only_as_hashes(pg: Postgres, world: dict[str, Any]) -> None:
    hashes = pg.value("select token_hash from public.devices;").splitlines()
    assert world["token_a"] not in hashes
    assert len(hashes) >= 2 and all(len(h) == 64 for h in hashes)
    dump = pg.value("select row_to_json(d)::text from public.devices d;")
    assert world["token_a"].removeprefix("wld_") not in dump


def test_final_replaces_provisional_in_place(pg: Postgres, world: dict[str, Any]) -> None:
    first, final = world["first"]["recaps"][0], world["final"]["recaps"][0]
    assert first["recap_id"] == final["recap_id"]
    status = pg.value(f"select status from public.matches where id = {_q(final['recap_id'])};")
    assert status == "final"
    # A late provisional never replaces the final one.
    late = _ingest(
        pg,
        world["token_a"],
        constructed_packet(world["a"], status="provisional", opponent=A_OPPONENT, killer=A_KILLER),
    )
    assert late["matches"] == 0 and late["recaps"][0]["recap_id"] == final["recap_id"]
    assert (
        pg.value(f"select status from public.matches where id = {_q(final['recap_id'])};")
        == "final"
    )
    count = pg.value(f"select count(*) from public.match_opponents where player_id = '{PLAYER_A}';")
    assert count == "1"


@pytest.mark.parametrize("table", TABLES)
def test_player_b_reads_none_of_player_as_rows(
    pg: Postgres, world: dict[str, Any], table: str
) -> None:
    owner = "id" if table == "players" else "player_id"
    seen = pg.value(
        f"select count(*) from public.{table} where {owner} = '{PLAYER_A}';",
        role="authenticated",
        uid=PLAYER_B,
    )
    assert seen == "0"
    mine = pg.value(f"select count(*) from public.{table};", role="authenticated", uid=PLAYER_B)
    assert int(mine) >= 1
    assert pg.value(f"select count(*) from public.{table} where {owner} = '{PLAYER_A}';") != "0"


def test_player_b_sees_no_opponent_name_of_player_a(pg: Postgres, world: dict[str, Any]) -> None:
    text = pg.value(
        "select coalesce(string_agg(t::text, ' '), '') from ("
        " select row_to_json(m)::text t from public.matches m"
        " union all select row_to_json(o)::text from public.match_opponents o) s;",
        role="authenticated",
        uid=PLAYER_B,
    )
    assert A_OPPONENT not in text and A_KILLER not in text
    assert "Constructedfoeofb" in text


def test_player_b_cannot_write_into_or_delete_player_as_rows(
    pg: Postgres, world: dict[str, Any]
) -> None:
    recap = world["final"]["recaps"][0]["recap_id"]
    pg.fails(
        f"insert into public.match_opponents (match_id, player_id, name, fights, wins, losses)"
        f" values ('{recap}', '{PLAYER_A}', 'Constructedx', 1, 1, 0);",
        role="authenticated",
        uid=PLAYER_B,
    )
    # B's own player id with A's match: the foreign key to (match, player) refuses it.
    pg.fails(
        f"insert into public.match_opponents (match_id, player_id, name, fights, wins, losses)"
        f" values ('{recap}', '{PLAYER_B}', 'Constructedx', 1, 1, 0);",
        role="authenticated",
        uid=PLAYER_B,
    )
    for table in TABLES:
        owner = "id" if table == "players" else "player_id"
        pg.run(
            f"delete from public.{table} where {owner} = '{PLAYER_A}';",
            role="authenticated",
            uid=PLAYER_B,
        )
    assert pg.value(f"select count(*) from public.matches where player_id = '{PLAYER_A}';") == "1"
    assert pg.value(f"select count(*) from public.players where id = '{PLAYER_A}';") == "1"


def test_no_update_and_no_direct_device_writes(pg: Postgres, world: dict[str, Any]) -> None:
    pg.fails(
        f"update public.matches set damage = 0 where player_id = '{PLAYER_B}';",
        role="authenticated",
        uid=PLAYER_B,
    )
    pg.fails(
        f"insert into public.devices (player_id, token_hash) values ('{PLAYER_B}', '{'0' * 64}');",
        role="authenticated",
        uid=PLAYER_B,
    )


@pytest.mark.parametrize("relation", [*TABLES, "public_recaps"])
def test_anon_reads_no_table_and_cannot_list_recaps(
    pg: Postgres, world: dict[str, Any], relation: str
) -> None:
    error = pg.fails(f"select count(*) from public.{relation};", role="anon")
    assert "permission denied" in error


def test_public_recap_holds_the_players_figures_and_no_opponent_name(
    pg: Postgres, world: dict[str, Any]
) -> None:
    recap = world["final"]["recaps"][0]["recap_id"]
    row = json.loads(
        pg.value(f"select row_to_json(r)::text from public.public_recap('{recap}') r;", role="anon")
    )
    assert row["character_name"] == "Constructeda" and row["character_realm"] == "Constructed Realm"
    assert row["damage"] == 1000 and row["killing_blows"] == 4 and row["status"] == "final"
    assert row["classes"] == [{"class_name": "ROGUE", "opponents": 2, "wins": 2, "losses": 1}]
    text = json.dumps(row)
    assert A_OPPONENT not in text and A_KILLER not in text
    assert "summary" not in row and "player_id" not in row
    # The view itself, every row, holds no opponent or killer name.
    everything = pg.value(
        "select coalesce(string_agg(row_to_json(r)::text, ' '), '') from public.public_recaps r;"
    )
    assert "Constructedfoeof" not in everything and "Constructedkillerof" not in everything
    unknown = pg.value(f"select count(*) from public.public_recap('{uuid.uuid4()}');", role="anon")
    assert unknown == "0"


def test_bad_token_version_scope_and_reused_invite_are_refused(
    pg: Postgres, world: dict[str, Any]
) -> None:
    good = constructed_packet(world["a"], status="final", opponent=A_OPPONENT, killer=A_KILLER)
    assert "invalid device token" in pg.fails(
        f"select public.sync_ingest('wld_constructed', {_q(good)}::jsonb);", role="anon"
    )
    v2 = json.loads(good) | {"schema_version": 2}
    assert "schema_version" in pg.fails(
        f"select public.sync_ingest({_q(world['token_a'])}, {_q(json.dumps(v2))}::jsonb);",
        role="anon",
    )
    no_scope = json.loads(good) | {"scopes": ["gear_talents"]}
    assert "scope matches" in pg.fails(
        f"select public.sync_ingest({_q(world['token_a'])}, {_q(json.dumps(no_scope))}::jsonb);",
        role="anon",
    )
    bad_kind = json.loads(good)
    bad_kind["items"][0]["kind"] = "raid"
    pg.fails(
        f"select public.sync_ingest({_q(world['token_a'])}, {_q(json.dumps(bad_kind))}::jsonb);",
        role="anon",
    )
    code = pg.value("select public.create_invite();", role="authenticated", uid=PLAYER_B)
    pg.value(f"select public.redeem_invite({_q(code)});", role="anon")
    assert "invalid invite" in pg.fails(f"select public.redeem_invite({_q(code)});", role="anon")
    assert "sign in" in pg.fails("select public.create_invite();", role="authenticated")


def test_anon_cannot_call_the_helpers_or_create_invites(
    pg: Postgres, world: dict[str, Any]
) -> None:
    for call in ("public._secret_hash('x')", "public._new_secret('x')", "public.create_invite()"):
        assert "permission denied" in pg.fails(f"select {call};", role="anon")


def test_definer_functions_pin_search_path(pg: Postgres) -> None:
    rows = pg.value(
        "select proname || ':' || coalesce(array_to_string(proconfig, ','), '') from pg_proc p"
        " join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and prosecdef"
        " order by proname;"
    ).splitlines()
    assert rows == [
        'create_invite:search_path=""',
        'public_recap:search_path=""',
        'redeem_invite:search_path=""',
        'sync_ingest:search_path=""',
    ]


def test_deleting_a_player_removes_every_row(pg: Postgres, world: dict[str, Any]) -> None:
    # Two more constructed players, so this test leaves A and B to the others.
    c_id, d_id = str(uuid.uuid4()), str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{c_id}'), ('{d_id}');")
    for player, name in ((c_id, "Constructedc"), (d_id, "Constructedd")):
        me = CharacterRef(name=name, realm="Constructed Realm", region="us")
        packet = constructed_packet(
            me, status="final", opponent="Constructedfoe", killer="Constructedk"
        )
        _ingest(pg, _login(pg, player), packet)
        pg.run(
            f"insert into public.invites (player_id, code_hash) values ('{player}', '{'e' * 63}{name[-1]}');"
        )

    def remaining(player: str) -> dict[str, str]:
        found = {}
        for table in TABLES:
            owner = "id" if table == "players" else "player_id"
            found[table] = pg.value(
                f"select count(*) from public.{table} where {owner} = '{player}';"
            )
        return found

    assert all(count != "0" for count in remaining(c_id).values())
    # The player deletes their own account row: everything cascades.
    pg.run(f"delete from public.players where id = '{c_id}';", role="authenticated", uid=c_id)
    assert set(remaining(c_id).values()) == {"0"}
    # Deleting the auth user (unlinking Battle.net) cascades too.
    assert all(count != "0" for count in remaining(d_id).values())
    pg.run(f"delete from auth.users where id = '{d_id}';")
    assert set(remaining(d_id).values()) == {"0"}
    assert pg.value(f"select count(*) from public.players where id = '{PLAYER_A}';") == "1"

"""The site's migrations, applied to a throwaway Postgres (M26-05, M26-11).

Every file under `web/supabase/migrations/` (`*_init.sql`, then
`*_reports.sql`) is applied, in order, to a fresh `postgres` container
behind a minimal stand-in for what Supabase provides (the `anon` and
`authenticated` roles, `auth.users` and `auth.uid()`, which reads the
`request.jwt.claim.sub` setting as Supabase's does). The tests then act as
two signed-in players and as an anonymous visitor, through the same functions
the site and the companion call: `create_invite`, `redeem_invite`,
`sync_ingest`, `sync_reports` and `public_recap`.

They prove row-level security (player B reads none of player A's rows and
cannot delete them, and no player inserts directly or uses a sequence), that
the public recap holds no opponent or killer name, rebuilds its class counts
and team score from typed fields, names only a claimed character and cannot
be listed, that a packet time needs an ISO-8601 offset and must be finite, that a final summary replaces its
provisional one in place, that a player holds at most 50 characters
(M26-25), that bad tokens, versions and scopes are refused,
and that deleting a player removes every row. For `reports` (M26-11): the
table is private like the others, a report replaces the stored one of its
character and kind only when it is newer, a kind outside the allowlist (every
`crew` command among them), an oversized body and a packet that mixes the
reports scope with another are refused, and the migration's kinds are
`syncpacket.REPORT_KINDS` (that last test needs no Docker).

Skipped with a reason when Docker is missing, its daemon is down, or the
pinned image is not already present (the test never pulls one: no network
from tests). To run it: `docker pull` the pinned `IMAGE` below.

Every packet and player here is constructed; the names are made up. The
report bodies are `web/fixtures/reports/snap-list.json`'s, under a constructed
character.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import time
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from battlehoned import syncpacket
from battlehoned.syncpacket import (
    CharacterRef,
    CharacterSnapshot,
    ClassRecord,
    GearItem,
    Killer,
    MatchSummary,
    OpponentRecord,
    PlayerFigures,
    ReportItem,
    SyncPacket,
    make_match_id,
)

ROOT = Path(__file__).resolve().parents[2]
MIGRATIONS = sorted((ROOT / "web" / "supabase" / "migrations").glob("*.sql"))
REPORTS_MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_reports.sql"))
BOUNDS_MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_sync_bounds.sql"))
REPORT_FIXTURE = ROOT / "web" / "fixtures" / "reports" / "snap-list.json"
# Pinned by digest; the CI step "Pull the Postgres image for the migration
# test" in .github/workflows/ci.yml pulls exactly this (test below).
IMAGE = "postgres:17-alpine@sha256:69bacad2d537e24ac7f3e54cf875c3f0c2e8a985a40db3f63d27ab777748cd67"
TABLES = (
    "players",
    "characters",
    "matches",
    "match_opponents",
    "devices",
    "invites",
    "sync_log",
    "reports",
)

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
alter default privileges in schema public grant all on sequences to anon, authenticated;
-- Supabase Storage, reduced to the two tables the player-art migration
-- touches (M27-05). On Supabase the Storage API, not Postgres, enforces a
-- bucket's size and types, and holds the files themselves.
create schema storage;
create table storage.buckets (
  id text primary key,
  name text not null unique,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[]
);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  unique (bucket_id, name)
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;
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
    name = f"battlehoned-m26-05-pg-{uuid.uuid4().hex[:12]}"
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


def constructed_report(me: CharacterRef, *, synced_at: str = "2026-12-14T12:00:00Z") -> ReportItem:
    """The `snap list` fixture's report under the constructed character `me`."""
    item = json.loads(REPORT_FIXTURE.read_text(encoding="utf-8"))
    item["character"] = me.model_dump()
    item["synced_at"] = synced_at
    return ReportItem.model_validate(item)


def reports_packet(*items: ReportItem) -> str:
    return SyncPacket(
        client_version="0.7.0", scopes=["reports"], items=list(items)
    ).model_dump_json()


def _ingest_reports(pg: Postgres, token: str, packet: str) -> dict[str, Any]:
    out = pg.value(f"select public.sync_reports({_q(token)}, {_q(packet)}::jsonb);", role="anon")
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
    reports_a = _ingest_reports(pg, token_a, reports_packet(constructed_report(a)))
    _ingest_reports(pg, token_b, reports_packet(constructed_report(b)))
    return {
        "a": a,
        "token_a": token_a,
        "token_b": token_b,
        "first": first,
        "final": final,
        "reports_a": reports_a,
    }


def test_every_public_table_has_row_level_security(pg: Postgres) -> None:
    rows = pg.value(
        "select relname || ':' || relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace"
        " where n.nspname = 'public' and c.relkind = 'r' order by relname;"
    ).splitlines()
    # plans (M26-16), bnet_listed (M26-09), art_pins (M27-05) and requests
    # (M27-23) and crew_reports (M27-27) are tested in their own migration test files. The sync rate
    # table (M26-28) is closed to players.
    others = ("plans", "bnet_listed", "sync_rates", "art_pins", "requests", "crew_reports")
    assert sorted(rows) == sorted(f"{table}:true" for table in (*TABLES, *others))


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
    for player in (PLAYER_A, PLAYER_B):
        error = pg.fails(
            f"insert into public.match_opponents (match_id, player_id, name, fights, wins, losses)"
            f" values ('{recap}', '{player}', 'Constructedx', 1, 1, 0);",
            role="authenticated",
            uid=PLAYER_B,
        )
        assert "permission denied" in error
    for table in TABLES:
        owner = "id" if table == "players" else "player_id"
        pg.run(
            f"delete from public.{table} where {owner} = '{PLAYER_A}';",
            role="authenticated",
            uid=PLAYER_B,
        )
    assert pg.value(f"select count(*) from public.matches where player_id = '{PLAYER_A}';") == "1"
    assert pg.value(f"select count(*) from public.players where id = '{PLAYER_A}';") == "1"


# Every write goes through sync_ingest: no direct insert, even of a player's own rows.
DIRECT_INSERTS = {
    "characters": "insert into public.characters (player_id, region, realm, name)"
    " values ('{me}', 'us', 'Constructed Realm', 'Constructeddirect');",
    "matches": "insert into public.matches (player_id, character_id, match_id, map_name, kind,"
    " started_at, duration_seconds, result, status, damage, healing, killing_blows, deaths,"
    " summary) select '{me}', c.id, repeat('a', 64), 'Warsong Gulch', 'battleground', now(),"
    " 1, 'win', 'final', 0, 0, 0, 0, '{{}}' from public.characters c limit 1;",
    "match_opponents": "insert into public.match_opponents (match_id, player_id, name, fights,"
    " wins, losses) select m.id, '{me}', 'Constructedx', 1, 1, 0 from public.matches m limit 1;",
    "devices": "insert into public.devices (player_id, token_hash) values ('{me}', repeat('0', 64));",
    "invites": "insert into public.invites (player_id, code_hash) values ('{me}', repeat('0', 64));",
    "sync_log": "insert into public.sync_log (player_id, schema_version, scopes, packet_bytes)"
    " values ('{me}', 1, '{{matches}}', 1);",
    "reports": "insert into public.reports (player_id, character_id, kind, schema_version, body,"
    " synced_at) select '{me}', c.id, 'doctor', repeat('a', 16), '{{}}', now()"
    " from public.characters c limit 1;",
}


@pytest.mark.parametrize("table", sorted(DIRECT_INSERTS))
def test_a_player_cannot_insert_their_own_rows_directly(
    pg: Postgres, world: dict[str, Any], table: str
) -> None:
    sql = DIRECT_INSERTS[table].format(me=PLAYER_B)
    assert "permission denied" in pg.fails(sql, role="authenticated", uid=PLAYER_B)


def test_sequences_are_not_granted(pg: Postgres) -> None:
    sequences = pg.value(
        "select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace"
        " where n.nspname = 'public' and c.relkind = 'S' order by 1;"
    ).splitlines()
    assert sequences == ["match_opponents_id_seq", "sync_log_id_seq"]
    for seq in sequences:
        for role in ("anon", "authenticated"):
            for privilege in ("usage", "select", "update"):
                granted = pg.value(
                    f"select has_sequence_privilege('{role}', 'public.{seq}', '{privilege}');"
                )
                assert granted == "f", (seq, role, privilege)
    # The stand-in does grant new sequences, as Supabase does, so the revoke is what holds.
    probe = pg.value(
        "create sequence public.constructed_probe_seq;"
        " select has_sequence_privilege('anon', 'public.constructed_probe_seq', 'usage');"
        " drop sequence public.constructed_probe_seq;"
    )
    assert probe == "t"


def test_no_update_and_no_direct_device_writes(pg: Postgres, world: dict[str, Any]) -> None:
    pg.fails(
        f"update public.matches set damage = 0 where player_id = '{PLAYER_B}';",
        role="authenticated",
        uid=PLAYER_B,
    )
    pg.fails(
        f"update public.reports set body = '{{}}' where player_id = '{PLAYER_B}';",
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
    # Unclaimed: no name, realm or region, only the class and the level.
    assert row["character_claimed"] is False
    assert row["character_name"] == "an unclaimed character"
    assert row["character_realm"] is None and row["character_region"] is None
    assert row["character_class"] == "WARRIOR" and row["character_level"] == 29
    assert "Constructeda" not in json.dumps(row)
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


def test_public_recap_names_a_claimed_character(pg: Postgres, world: dict[str, Any]) -> None:
    me = CharacterRef(name="Constructedclaimed", realm="Constructed Realm", region="eu")
    packet = constructed_packet(me, status="final", opponent=A_OPPONENT, killer=A_KILLER)
    recap = _ingest(pg, world["token_a"], packet)["recaps"][0]["recap_id"]
    # Claiming arrives with M26-09; here the owner role sets it directly.
    pg.run(f"update public.characters set claimed = true where name = '{me.name}';")
    row = json.loads(
        pg.value(f"select row_to_json(r)::text from public.public_recap('{recap}') r;", role="anon")
    )
    assert row["character_claimed"] is True
    assert (row["character_name"], row["character_realm"], row["character_region"]) == (
        "Constructedclaimed",
        "Constructed Realm",
        "eu",
    )
    assert A_OPPONENT not in json.dumps(row) and A_KILLER not in json.dumps(row)


def _raw_packet(name: str, **match_over: Any) -> dict[str, Any]:
    """A constructed packet as raw JSON, so it can hold what the models refuse."""
    me = CharacterRef(name=name, realm="Constructed Realm", region="us")
    packet = json.loads(
        constructed_packet(me, status="final", opponent=A_OPPONENT, killer=A_KILLER)
    )
    packet["items"][0].update(match_over)
    return packet


def _send(pg: Postgres, token: str, packet: dict[str, Any], *, ok: bool) -> str:
    sql = f"select public.sync_ingest({_q(token)}, {_q(json.dumps(packet))}::jsonb);"
    return pg.value(sql, role="anon") if ok else pg.fails(sql, role="anon")


def test_constructed_hostile_classes_and_team_score_are_stripped(
    pg: Postgres, world: dict[str, Any]
) -> None:
    hostile_class = {
        "class_name": "ROGUE",
        "opponents": 1,
        "wins": 0,
        "losses": 1,
        "names": [A_OPPONENT],
        "killers": [{"name": A_KILLER}],
    }
    hostile_score = {"player_team": 2, "enemy_team": 3, "names": [A_OPPONENT]}
    packet = _raw_packet("Constructedhostile", classes=[hostile_class], team_score=hostile_score)
    recap = json.loads(_send(pg, world["token_a"], packet, ok=True))["recaps"][0]["recap_id"]
    stored = json.loads(
        pg.value(
            f"select json_build_array(classes, team_score)::text from public.matches where id = '{recap}';"
        )
    )
    assert stored == [
        [{"class_name": "ROGUE", "opponents": 1, "wins": 0, "losses": 1}],
        {"player_team": 2, "enemy_team": 3},
    ]
    pg.run("update public.characters set claimed = true where name = 'Constructedhostile';")
    row = pg.value(
        f"select row_to_json(r)::text from public.public_recap('{recap}') r;", role="anon"
    )
    assert A_OPPONENT not in row and A_KILLER not in row and "names" not in row


@pytest.mark.parametrize(
    ("label", "over"),
    [
        (
            "constructed-900kb-extra-key",
            {
                "classes": [
                    {
                        "class_name": "MAGE",
                        "opponents": 1,
                        "wins": 0,
                        "losses": 0,
                        "pad": "x" * 900_000,
                    }
                ]
            },
        ),
        (
            "constructed-900kb-class-name",
            {"classes": [{"class_name": "x" * 900_000, "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-900kb-team-score",
            {"team_score": {"player_team": 1, "enemy_team": 1, "pad": "x" * 900_000}},
        ),
        (
            "constructed-class-name-too-long",
            {"classes": [{"class_name": "x" * 65, "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-negative-count",
            {"classes": [{"class_name": "MAGE", "opponents": -1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-fractional-count",
            {"classes": [{"class_name": "MAGE", "opponents": 1.5, "wins": 0, "losses": 0}]},
        ),
        ("constructed-class-not-object", {"classes": ["MAGE"]}),
        (
            "constructed-81-classes",
            {"classes": [{"class_name": "MAGE", "opponents": 1, "wins": 0, "losses": 0}] * 81},
        ),
        ("constructed-score-missing-key", {"team_score": {"player_team": 1}}),
        ("constructed-score-is-array", {"team_score": [1, 2]}),
        ("constructed-score-is-text", {"team_score": "3-1"}),
        (
            "constructed-lowercase-class",
            {"classes": [{"class_name": "rogue", "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-markup-class",
            {"classes": [{"class_name": "<b>X</b>", "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-opponent-class",
            {
                "opponents": [
                    {"name": "a", "class_name": "Rogue Ninja", "fights": 1, "wins": 0, "losses": 1}
                ]
            },
        ),
        ("constructed-bracket-markup", {"bracket": "20-29<script>"}),
        ("constructed-bracket-word", {"bracket": "twink"}),
        ("constructed-map-markup", {"map_name": "<img src=x>"}),
        ("constructed-map-digit", {"map_name": "Warsong Gulch 2"}),
        ("constructed-map-url", {"map_name": "example.invalid/x"}),
        ("constructed-map-too-long", {"map_name": "a" * 65}),
        ("constructed-map-bidi", {"map_name": "Warsong\u202eGulch"}),
        ("constructed-map-control", {"map_name": "Warsong\tGulch"}),
    ],
)
def test_constructed_bad_public_fields_are_refused(
    pg: Postgres, world: dict[str, Any], label: str, over: dict[str, Any]
) -> None:
    name = "Constructedbad"
    before = pg.value(f"select count(*) from public.characters where name = '{name}';")
    _send(pg, world["token_a"], _raw_packet(name, **over), ok=False)
    assert (
        pg.value(f"select count(*) from public.characters where name = '{name}';") == before == "0"
    )


@pytest.mark.parametrize(
    "when",
    [
        "infinity",
        "-infinity",
        "now",
        "today",
        "2026-12-13T20:00:00",
        "2026-12-13",
        "20261213T200000Z",
        "",
    ],
)
def test_constructed_bad_times_are_refused(pg: Postgres, world: dict[str, Any], when: str) -> None:
    error = _send(pg, world["token_a"], _raw_packet("Constructedtime", started_at=when), ok=False)
    assert "ISO-8601" in error or "finite" in error
    snapshot = _raw_packet("Constructedtime")
    snapshot["items"][1]["taken_at"] = when
    error = _send(pg, world["token_a"], snapshot, ok=False)
    assert "ISO-8601" in error or "finite" in error


def test_constructed_offset_times_are_taken(pg: Postgres, world: dict[str, Any]) -> None:
    packet = _raw_packet("Constructedoffset", started_at="2026-12-13T14:00:00.250-06:00")
    # The match id hashes the UTC start; the server does not recompute it.
    out = json.loads(_send(pg, world["token_a"], packet, ok=True))
    recap = out["recaps"][0]["recap_id"]
    started = pg.value(
        f"select to_char(started_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') from public.matches where id = '{recap}';"
    )
    assert started == "2026-12-13 20:00:00.250"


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
    for call in (
        "public._secret_hash('x')",
        "public._new_secret('x')",
        "public.create_invite()",
        "public._packet_time('2026-12-13T20:00:00Z')",
        "public._valid_classes('[]')",
        "public._valid_team_score(null)",
        "public._is_count('1')",
    ):
        assert "permission denied" in pg.fails(f"select {call};", role="anon")


def test_definer_functions_pin_search_path(pg: Postgres) -> None:
    rows = pg.value(
        "select proname || ':' || coalesce(array_to_string(proconfig, ','), '') from pg_proc p"
        " join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and prosecdef"
        " order by proname;"
    ).splitlines()
    assert rows == [
        '_plans_end_claims_of_device:search_path=""',
        'art_orphans:search_path=""',
        'claim_characters:search_path=""',
        'create_invite:search_path=""',
        'plan_mark:search_path=""',
        'plans_claim:search_path=""',
        'plans_pending:search_path=""',
        'plans_release:search_path=""',
        'public_recap:search_path=""',
        'purge_stale_claims:search_path=""',
        'redeem_invite:search_path=""',
        'request_answer:search_path=""',
        'requests_pending:search_path=""',
        'sync_crew:search_path=""',
        'sync_ingest:search_path=""',
        'sync_reports:search_path=""',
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
        token = _login(pg, player)
        _ingest(pg, token, packet)
        _ingest_reports(pg, token, reports_packet(constructed_report(me)))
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


# --- reports (M26-11) ---


def test_player_b_reads_none_of_player_as_reports(pg: Postgres, world: dict[str, Any]) -> None:
    assert world["reports_a"] == {"reports": 1}
    seen = pg.value(
        "select coalesce(string_agg(r.player_id::text, ' '), '') from public.reports r;",
        role="authenticated",
        uid=PLAYER_B,
    )
    assert seen == PLAYER_B
    mine = pg.value("select count(*) from public.reports;", role="authenticated", uid=PLAYER_B)
    assert mine == "1"
    own = pg.value("select count(*) from public.reports;", role="authenticated", uid=PLAYER_A)
    assert own == "1"


def test_report_keeps_the_latest_per_character_and_kind(
    pg: Postgres, world: dict[str, Any]
) -> None:
    me = CharacterRef(name="Constructedlatest", realm="Constructed Realm", region="us")
    token = world["token_a"]
    newer = constructed_report(me, synced_at="2026-12-14T13:00:00Z")
    older = constructed_report(me, synced_at="2026-12-14T11:00:00Z")
    assert _ingest_reports(pg, token, reports_packet(newer)) == {"reports": 1}
    assert _ingest_reports(pg, token, reports_packet(older)) == {"reports": 0}

    def stored() -> list[str]:
        return pg.value(
            "select to_char(r.synced_at at time zone 'UTC', 'HH24:MI') from public.reports r"
            " join public.characters c on c.id = r.character_id"
            f" where c.name = '{me.name}';"
        ).splitlines()

    assert stored() == ["13:00"]
    latest = constructed_report(me, synced_at="2026-12-14T14:00:00Z")
    assert _ingest_reports(pg, token, reports_packet(latest)) == {"reports": 1}
    assert stored() == ["14:00"]
    body = json.loads(
        pg.value(
            "select body::text from public.reports r join public.characters c"
            f" on c.id = r.character_id where c.name = '{me.name}';"
        )
    )
    assert body == latest.body
    logged = pg.value(
        f"select reports from public.sync_log where player_id = '{PLAYER_A}'"
        " order by id desc limit 1;"
    )
    assert logged == "1"


def _raw_report(name: str, **over: Any) -> dict[str, Any]:
    """A constructed reports packet as raw JSON, so it can hold what the models refuse."""
    me = CharacterRef(name=name, realm="Constructed Realm", region="us")
    packet = json.loads(reports_packet(constructed_report(me)))
    packet["items"][0].update(over)
    return packet


CREW_KINDS = sorted(
    {"crew list", "crew show", "crew matches", "crew prices", "crew note", "crew rate"}
)


@pytest.mark.parametrize(
    ("label", "over"),
    [
        *((f"constructed-kind-{kind}", {"kind": kind}) for kind in CREW_KINDS),
        ("constructed-kind-sv-dump", {"kind": "sv dump"}),
        ("constructed-kind-empty", {"kind": ""}),
        ("constructed-kind-number", {"kind": 1}),
        ("constructed-body-array", {"body": [1, 2]}),
        ("constructed-body-text", {"body": "constructed"}),
        ("constructed-body-missing", {"body": None}),
        ("constructed-body-over-512kib", {"body": {"pad": "x" * (512 * 1024)}}),
        ("constructed-version-short", {"schema_version": "abc"}),
        ("constructed-version-upper", {"schema_version": "A" * 16}),
        ("constructed-time-naive", {"synced_at": "2026-12-14T12:00:00"}),
        ("constructed-time-infinity", {"synced_at": "infinity"}),
        ("constructed-type-match", {"type": "match"}),
    ],
)
def test_constructed_bad_reports_are_refused(
    pg: Postgres, world: dict[str, Any], label: str, over: dict[str, Any]
) -> None:
    name = "Constructedbadreport"
    _send_reports(pg, world["token_a"], _raw_report(name, **over), ok=False)
    assert pg.value(f"select count(*) from public.characters where name = '{name}';") == "0"


def _send_reports(pg: Postgres, token: str, packet: dict[str, Any], *, ok: bool) -> str:
    sql = f"select public.sync_reports({_q(token)}, {_q(json.dumps(packet))}::jsonb);"
    return pg.value(sql, role="anon") if ok else pg.fails(sql, role="anon")


def test_reports_scope_travels_alone(pg: Postgres, world: dict[str, Any]) -> None:
    token = world["token_a"]
    mixed = _raw_report("Constructedmixed") | {"scopes": ["reports", "matches"]}
    assert "reports scope alone" in _send_reports(pg, token, mixed, ok=False)
    # sync_ingest knows no reports scope, and no report item.
    to_ingest = _raw_report("Constructedmixed")
    assert "unknown scope" in _send(pg, token, to_ingest, ok=False)
    to_ingest["scopes"] = ["matches"]
    assert "unknown item type" in _send(pg, token, to_ingest, ok=False)
    # A match sent to sync_reports is refused.
    match = _raw_packet("Constructedmixed") | {"scopes": ["reports"]}
    assert "not a report" in _send_reports(pg, token, match, ok=False)
    assert "invalid device token" in _send_reports(
        pg, "wld_constructed", _raw_report("Constructedmixed"), ok=False
    )
    v2 = _raw_report("Constructedmixed") | {"schema_version": 2}
    assert "schema_version" in _send_reports(pg, token, v2, ok=False)
    assert (
        pg.value("select count(*) from public.characters where name = 'Constructedmixed';") == "0"
    )


def test_anon_and_b_cannot_delete_player_as_reports(pg: Postgres, world: dict[str, Any]) -> None:
    pg.fails(f"delete from public.reports where player_id = '{PLAYER_A}';", role="anon")
    pg.run(
        f"delete from public.reports where player_id = '{PLAYER_A}';",
        role="authenticated",
        uid=PLAYER_B,
    )
    assert pg.value(f"select count(*) from public.reports where player_id = '{PLAYER_A}';") != "0"


def test_body_bytes_is_what_postgres_measures(pg: Postgres) -> None:
    # The client's size check measures as the server does (code review of
    # M26-11): numbers in full, ", " and ": ", UTF-8, the same escapes.
    body = {
        "small": [1e-07, 2.5e-10],
        "large": [1.5e20, -7e22],
        "plain": [1.0, 0.25, -3.5, 0, -12, 2**40],
        "text": 'é→ \n\t"q" \\ \u0001 \u007f \u2028',
        "nested": {"a": [True, False, None, {}, []], "ü": {"b": "c"}},
    }
    measured = pg.value(f"select octet_length({_q(json.dumps(body))}::jsonb::text);")
    assert int(measured) == syncpacket.body_bytes(body)


def _report_of_size(size: int) -> str:
    """A reports packet whose one body is `size` bytes as jsonb text."""
    me = CharacterRef(name="Constructedcap", realm="Constructed Realm", region="us")
    item = json.loads(REPORT_FIXTURE.read_text(encoding="utf-8"))
    item["character"] = me.model_dump()
    body = item["body"]
    body["snapshots"][0]["label"] = ""
    body["snapshots"][0]["label"] = "x" * (size - syncpacket.body_bytes(body))
    assert syncpacket.body_bytes(body) == size
    return json.dumps(
        {"schema_version": 1, "client_version": "0.7.0", "scopes": ["reports"], "items": [item]}
    )


def test_body_at_the_cap_is_taken_and_one_byte_over_refused(
    pg: Postgres, world: dict[str, Any]
) -> None:
    at_cap = _report_of_size(syncpacket.MAX_REPORT_BYTES)
    ReportItem.model_validate(json.loads(at_cap)["items"][0])  # the client agrees
    token = world["token_a"]
    sql = f"select public.sync_reports({_q(token)}, {_q(at_cap)}::jsonb);"
    assert json.loads(pg.value(sql, role="anon")) == {"reports": 1}
    over = _report_of_size(syncpacket.MAX_REPORT_BYTES + 1)
    pg.fails(f"select public.sync_reports({_q(token)}, {_q(over)}::jsonb);", role="anon")


def test_postgres_refuses_a_nul_so_the_client_must_not_send_one(pg: Postgres) -> None:
    error = pg.fails("""select '{"a": "x\\u0000y"}'::jsonb::text;""")
    assert "0000" in error


def test_the_reports_migration_holds_the_first_report_kinds() -> None:
    # M27-03 widens the list in a later migration; `test_report_kinds_m27.py`
    # holds that one to `syncpacket.REPORT_KINDS`.
    text = REPORTS_MIGRATION.read_text(encoding="utf-8")
    block = re.search(r"kind text not null check \(kind in \((.*?)\)\)", text, re.S)
    assert block is not None
    kinds = re.findall(r"'([^']*)'", block.group(1))
    assert kinds == list(syncpacket.REPORT_KINDS[: len(kinds)])
    assert kinds[-1] == "doctor"
    assert not any(kind.startswith("crew") for kind in kinds)
    cap = re.search(r"octet_length\(body::text\) <= (\d+)", text)
    assert cap is not None and int(cap.group(1)) == syncpacket.MAX_REPORT_BYTES


def test_ci_pulls_the_pinned_image() -> None:
    workflow = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert f"run: docker pull {IMAGE}\n" in workflow
    assert "@sha256:" in IMAGE


@pytest.mark.parametrize("class_name", ["warrior", "Warrior", "W", "<b>"])
def test_constructed_bad_snapshot_class_is_refused(
    pg: Postgres, world: dict[str, Any], class_name: str
) -> None:
    packet = _raw_packet("Constructedbadclass")
    packet["items"][1]["class_name"] = class_name
    _send(pg, world["token_a"], packet, ok=False)
    assert (
        pg.value("select count(*) from public.characters where name = 'Constructedbadclass';")
        == "0"
    )


@pytest.mark.parametrize("map_name", ["Vallée d'Alterac", "전쟁노래 협곡"])
def test_constructed_localized_map_names_are_taken(
    pg: Postgres, world: dict[str, Any], map_name: str
) -> None:
    name = "Constructedlocale" + ("a" if map_name.startswith("V") else "b")
    out = json.loads(_send(pg, world["token_a"], _raw_packet(name, map_name=map_name), ok=True))
    recap = out["recaps"][0]["recap_id"]
    assert pg.value(f"select map_name from public.matches where id = '{recap}';") == map_name


GOOD_ITEM: dict[str, Any] = {"slot": "head", "item_id": 1, "enchant_id": None, "gem_ids": []}
GEAR_SLOTS = [
    "head",
    "neck",
    "shoulder",
    "shirt",
    "chest",
    "waist",
    "legs",
    "feet",
    "wrist",
    "hands",
    "finger1",
    "finger2",
    "trinket1",
    "trinket2",
    "back",
    "main_hand",
    "off_hand",
    "ranged",
    "tabard",
]


def _snapshot_packet(name: str, **over: Any) -> dict[str, Any]:
    packet = _raw_packet(name)
    packet["scopes"] = ["matches", "gear_talents", "binds_macros"]
    packet["items"][1].update(over)
    return packet


@pytest.mark.parametrize(
    ("label", "over"),
    [
        ("constructed-gear-text", {"gear": "invalid"}),
        ("constructed-gear-object", {"gear": {"head": 1}}),
        ("constructed-gear-item-text", {"gear": ["invalid"]}),
        ("constructed-gear-unknown-slot", {"gear": [GOOD_ITEM | {"slot": "finger"}]}),
        ("constructed-gear-repeated-slot", {"gear": [GOOD_ITEM, GOOD_ITEM]}),
        ("constructed-gear-zero-item", {"gear": [GOOD_ITEM | {"item_id": 0}]}),
        ("constructed-gear-word-item", {"gear": [GOOD_ITEM | {"item_id": "sword"}]}),
        ("constructed-gear-negative-enchant", {"gear": [GOOD_ITEM | {"enchant_id": -1}]}),
        ("constructed-gear-five-gems", {"gear": [GOOD_ITEM | {"gem_ids": [1, 2, 3, 4, 5]}]}),
        ("constructed-gear-zero-gem", {"gear": [GOOD_ITEM | {"gem_ids": [0]}]}),
        ("constructed-gear-gem-text", {"gear": [GOOD_ITEM | {"gem_ids": "1,2"}]}),
        ("constructed-gear-gem-object", {"gear": [GOOD_ITEM | {"gem_ids": [{"id": 1}]}]}),
        (
            "constructed-gear-20-items",
            {"gear": [GOOD_ITEM | {"slot": s} for s in GEAR_SLOTS] + [GOOD_ITEM]},
        ),
        ("constructed-talents-markup", {"talents": "<b>x</b>"}),
        ("constructed-talents-too-long", {"talents": "a" * 513}),
        ("constructed-talents-empty", {"talents": ""}),
        ("constructed-talents-number", {"talents": 5}),
        ("constructed-binds-text", {"binds": "64"}),
        (
            "constructed-binds-word-count",
            {"binds": {"binds": "not-a-count", "account_macros": 0, "character_macros": 0}},
        ),
        (
            "constructed-binds-negative",
            {"binds": {"binds": -1, "account_macros": 0, "character_macros": 0}},
        ),
        (
            "constructed-binds-too-many",
            {"binds": {"binds": 1000001, "account_macros": 0, "character_macros": 0}},
        ),
        ("constructed-binds-missing-key", {"binds": {"binds": 1, "account_macros": 0}}),
        ("constructed-level-zero", {"level": 0}),
        ("constructed-level-text", {"level": "high"}),
    ],
)
def test_constructed_bad_snapshot_shape_is_refused(
    pg: Postgres, world: dict[str, Any], label: str, over: dict[str, Any]
) -> None:
    name = "Constructedbadsnap"
    _send(pg, world["token_a"], _snapshot_packet(name, **over), ok=False)
    assert pg.value(f"select count(*) from public.characters where name = '{name}';") == "0"


def test_constructed_snapshot_is_rebuilt_from_typed_fields(
    pg: Postgres, world: dict[str, Any]
) -> None:
    name = "Constructedsnapok"
    gear = [GOOD_ITEM | {"slot": s, "enchant_id": 0, "gem_ids": [7]} for s in GEAR_SLOTS]
    gear[0] = gear[0] | {"tooltip": A_OPPONENT}  # constructed extra key: stripped
    binds = {"binds": 64, "account_macros": 3, "character_macros": 9, "note": A_OPPONENT}
    packet = _snapshot_packet(name, gear=gear, binds=binds, talents="AbC+/=._:-09", extra=A_KILLER)
    _send(pg, world["token_a"], packet, ok=True)
    stored = json.loads(
        pg.value(f"select snapshot::text from public.characters where name = '{name}';")
    )
    assert set(stored) == {
        "type",
        "character",
        "taken_at",
        "level",
        "class_name",
        "gear",
        "talents",
        "binds",
    }
    assert len(stored["gear"]) == 19 and set(stored["gear"][0]) == {
        "slot",
        "item_id",
        "enchant_id",
        "gem_ids",
    }
    assert stored["binds"] == {"binds": 64, "account_macros": 3, "character_macros": 9}
    assert stored["talents"] == "AbC+/=._:-09"
    text = json.dumps(stored)
    assert A_OPPONENT not in text and A_KILLER not in text
    # The column's check holds the shape even for the owner role.
    error = pg.fails(
        "update public.characters set snapshot = jsonb_set(snapshot, '{gear}', '\"invalid\"')"
        f" where name = '{name}';"
    )
    assert "check" in error.lower()


# ─── a corrected final (M26-07, migration *_final_updates.sql) ───────────────
#
# Constructed: a player of its own (PLAYER_F), so the counts the tests above
# take of players A and B do not move.

PLAYER_F = "00000000-0000-4000-8000-0000000000f1"


@pytest.fixture(scope="module")
def corrected(pg: Postgres) -> dict[str, Any]:
    pg.run(f"insert into auth.users (id) values ('{PLAYER_F}');")
    me = CharacterRef(name="Constructedf", realm="Constructed Realm", region="us")
    token = _login(pg, PLAYER_F)
    first = _ingest(pg, token, _final_packet(me, result="win"))
    return {"me": me, "token": token, "first": first}


def _final_packet(me: CharacterRef, *, result: str, status: str = "final") -> str:
    match = constructed_match(
        me, status=status, opponent="Constructedfoeoff", killer="Constructedkilleroff"
    )
    match = MatchSummary.model_validate(match.model_dump() | {"result": result})
    return SyncPacket(client_version="0.7.0", scopes=["matches"], items=[match]).model_dump_json()


def _row(pg: Postgres, recap_id: str) -> tuple[str, str]:
    out = pg.value(f"select result || ',' || status from public.matches where id = {_q(recap_id)};")
    result, status = out.split(",")
    return result, status


def test_a_corrected_final_replaces_the_final_and_keeps_its_share_id(
    pg: Postgres, corrected: dict[str, Any]
) -> None:
    rid = corrected["first"]["recaps"][0]["recap_id"]
    _ingest(pg, corrected["token"], _final_packet(corrected["me"], result="win"))
    assert _row(pg, rid) == ("win", "final")
    again = _ingest(pg, corrected["token"], _final_packet(corrected["me"], result="loss"))
    assert again["matches"] == 1 and again["recaps"][0]["recap_id"] == rid
    assert _row(pg, rid) == ("loss", "final")
    count = pg.value(f"select count(*) from public.matches where player_id = '{PLAYER_F}';")
    assert count == "1"


def test_an_identical_final_is_a_no_op(pg: Postgres, corrected: dict[str, Any]) -> None:
    packet = _final_packet(corrected["me"], result="draw")
    first = _ingest(pg, corrected["token"], packet)
    assert first["matches"] == 1
    before = pg.value(f"select updated_at from public.matches where player_id = '{PLAYER_F}';")
    same = _ingest(pg, corrected["token"], packet)
    assert same["matches"] == 0
    assert same["recaps"][0]["recap_id"] == first["recaps"][0]["recap_id"]
    after = pg.value(f"select updated_at from public.matches where player_id = '{PLAYER_F}';")
    assert after == before


def test_a_provisional_never_overwrites_a_final(pg: Postgres, corrected: dict[str, Any]) -> None:
    rid = corrected["first"]["recaps"][0]["recap_id"]
    late = _ingest(
        pg,
        corrected["token"],
        _final_packet(corrected["me"], result="unknown", status="provisional"),
    )
    assert late["matches"] == 0 and late["recaps"][0]["recap_id"] == rid
    assert _row(pg, rid)[1] == "final"
    assert _row(pg, rid)[0] != "unknown"


def test_the_final_updates_migration_changes_only_the_conflict_rule() -> None:
    """The function is the init migration's, byte for byte, but for the one
    `where` line and `create or replace`."""
    init = (MIGRATIONS[0]).read_text(encoding="utf-8")
    later = next(p for p in MIGRATIONS if p.name.endswith("_final_updates.sql")).read_text(
        encoding="utf-8"
    )
    start = init.index("create function public.sync_ingest(")
    end_text = "grant execute on function public.sync_ingest(text, jsonb) to anon, authenticated;\n"
    body = init[start : init.index(end_text, start) + len(end_text)]
    want = body.replace(
        "create function public.sync_ingest(", "create or replace function public.sync_ingest(", 1
    ).replace(
        "      where m.status = 'provisional'\n",
        "      where m.status = 'provisional'\n"
        "         or (excluded.status = 'final' and m.summary is distinct from excluded.summary)\n",
    )
    assert later.endswith(want)


# ---------------------------------------------------------------------------
# The live push's publication (M26-08)
# ---------------------------------------------------------------------------

REALTIME = next(m for m in MIGRATIONS if m.name.endswith("_realtime_matches.sql"))


def test_matches_keeps_the_default_replica_identity(pg: Postgres) -> None:
    # Realtime applies no RLS to a DELETE and sends every subscriber the old
    # row's replica identity. With the default identity that is the primary
    # key only; FULL would send the whole deleted row, private summary
    # included, to every signed-in subscriber.
    assert (
        pg.value("select relreplident from pg_class where oid = 'public.matches'::regclass;") == "d"
    )
    # ...and no migration sets it (comments, which name it as a warning, aside).
    for migration in MIGRATIONS:
        code = "\n".join(
            line.split("--", 1)[0] for line in migration.read_text(encoding="utf-8").splitlines()
        )
        assert "replica identity full" not in " ".join(code.lower().split()), migration.name


def test_realtime_migration_publishes_matches_only(pg: Postgres) -> None:
    # The plain Postgres here has no supabase_realtime publication, so the
    # migration added nothing; with one (as on Supabase) it adds matches, once,
    # and nothing else.
    assert (
        pg.value("select count(*) from pg_publication where pubname = 'supabase_realtime';") == "0"
    )
    sql = REALTIME.read_text(encoding="utf-8")
    try:
        pg.run("create publication supabase_realtime;")
        pg.run(sql)
        pg.run(sql)
        tables = pg.value(
            "select schemaname || '.' || tablename from pg_publication_tables"
            " where pubname = 'supabase_realtime' order by 1;"
        )
        assert tables.splitlines() == ["public.matches"]
    finally:
        pg.run("drop publication if exists supabase_realtime;")


# --- per-player storage caps of sync_reports (security review of M26-11) ---


def _fresh_player(pg: Postgres) -> tuple[str, str]:
    player = str(uuid.uuid4())
    pg.run(f"insert into auth.users (id) values ('{player}');")
    return player, _login(pg, player)


def test_constructed_reports_create_at_most_50_characters_per_player(pg: Postgres) -> None:
    player, token = _fresh_player(pg)
    pg.run(
        "insert into public.characters (player_id, region, realm, name)"
        f" select '{player}', 'us', 'Constructed Realm', 'Constructedcap' || n"
        " from generate_series(1, 50) n;"
    )
    said = _send_reports(pg, token, _raw_report("Constructedfiftyfirst"), ok=False)
    assert "at most 50 characters" in said
    assert (
        pg.value("select count(*) from public.characters where name = 'Constructedfiftyfirst';")
        == "0"
    )
    # A character the player already has still takes its reports.
    assert json.loads(_send_reports(pg, token, _raw_report("Constructedcap7"), ok=True)) == {
        "reports": 1
    }


def test_constructed_reports_hold_at_most_32_mib_per_player(pg: Postgres) -> None:
    player, token = _fresh_player(pg)
    # 65 stored bodies of 512,000 bytes each, made in the database: 33,280,000
    # bytes, 274,432 under the cap.
    pg.run(
        "insert into public.characters (player_id, region, realm, name)"
        f" select '{player}', 'us', 'Constructed Realm', 'Constructedfull' || n"
        " from generate_series(1, 3) n;"
    )
    kinds = list(syncpacket.REPORT_KINDS)[:22]
    rows = [(c, k) for c in (1, 2, 3) for k in kinds][:65]
    values = ", ".join(f"({c}, {_q(k)})" for c, k in rows)
    pg.run(
        "insert into public.reports (player_id, character_id, kind, schema_version, body, synced_at)"
        f" select '{player}', c.id, v.kind, '{'0' * 16}',"
        " jsonb_build_object('pad', repeat('x', 512000 - 11)), now()"
        f" from (values {values}) v(n, kind)"
        f" join public.characters c on c.player_id = '{player}'"
        " and c.name = 'Constructedfull' || v.n;"
    )
    stored = pg.value(
        f"select sum(octet_length(body::text)) from public.reports where player_id = '{player}';"
    )
    assert int(stored) == 65 * 512000
    # A small report fits; one of about 500 KB more does not, and nothing of it is kept.
    assert json.loads(_send_reports(pg, token, _raw_report("Constructedsmall"), ok=True)) == {
        "reports": 1
    }
    big = _raw_report("Constructedbig", body={"pad": "x" * 500_000})
    said = _send_reports(pg, token, big, ok=False)
    assert "at most 32 MiB" in said
    big2 = _raw_report("Constructedbig2", body={"pad": "x" * 500_000})
    assert "at most 32 MiB" in _send_reports(pg, token, big2, ok=False)
    assert (
        pg.value(
            "select count(*) from public.characters"
            f" where player_id = '{player}' and name like 'Constructedbig%';"
        )
        == "0"
    )


# ---------------------------------------------------------------------------
# The per-player character cap (M26-25, migration *_ingest_character_cap.sql)
# ---------------------------------------------------------------------------
#
# Constructed: a player of its own (PLAYER_G), so no count above moves. The
# first 49 characters go in directly as the owner role; sync_ingest makes the
# 50th.

PLAYER_G = "00000000-0000-4000-8000-0000000000a7"
MAX_CHARACTERS = 50  # sync_ingest's and sync_reports' max_characters


def _cap_char(n: int) -> CharacterRef:
    return CharacterRef(name=f"Constructedcap{n:02d}", realm="Constructed Realm", region="us")


def _cap_packet(*chars: CharacterRef) -> str:
    matches = [
        constructed_match(c, status="final", opponent="Constructedfoeofg", killer="Constructedkg")
        for c in chars
    ]
    return SyncPacket(client_version="0.7.0", scopes=["matches"], items=matches).model_dump_json()


def _g_count(pg: Postgres, table: str) -> int:
    return int(pg.value(f"select count(*) from public.{table} where player_id = '{PLAYER_G}';"))


@pytest.fixture(scope="module")
def capped(pg: Postgres) -> dict[str, Any]:
    pg.run(f"insert into auth.users (id) values ('{PLAYER_G}');")
    token = _login(pg, PLAYER_G)
    values = ", ".join(
        f"('{PLAYER_G}', 'us', 'Constructed Realm', '{_cap_char(n).name}')"
        for n in range(1, MAX_CHARACTERS)
    )
    pg.run(f"insert into public.characters (player_id, region, realm, name) values {values};")
    assert _g_count(pg, "characters") == MAX_CHARACTERS - 1
    # The 50th is created through sync_ingest: under the cap, so it is taken.
    out = _ingest(pg, token, _cap_packet(_cap_char(MAX_CHARACTERS)))
    assert out["matches"] == 1
    assert _g_count(pg, "characters") == MAX_CHARACTERS
    return {"token": token}


def test_at_the_cap_an_existing_character_still_upserts(
    pg: Postgres, capped: dict[str, Any]
) -> None:
    before = _g_count(pg, "matches")
    out = _ingest(pg, capped["token"], _cap_packet(_cap_char(1), _cap_char(MAX_CHARACTERS)))
    assert out["matches"] == 1  # the 50th's match was already in; the 1st's is new
    assert _g_count(pg, "matches") == before + 1
    assert _g_count(pg, "characters") == MAX_CHARACTERS


def test_the_51st_new_character_is_refused_and_the_packet_rolled_back(
    pg: Postgres, capped: dict[str, Any]
) -> None:
    counts = {t: _g_count(pg, t) for t in ("characters", "matches", "match_opponents", "sync_log")}
    # An existing character first, so a partial write would be visible.
    packet = _cap_packet(_cap_char(2), _cap_char(MAX_CHARACTERS + 1))
    error = pg.fails(
        f"\\set VERBOSITY verbose\nselect public.sync_ingest({_q(capped['token'])}, {_q(packet)}::jsonb);",
        role="anon",
    )
    assert "54000" in error and f"at most {MAX_CHARACTERS} characters" in error
    assert {t: _g_count(pg, t) for t in counts} == counts
    name = _cap_char(MAX_CHARACTERS + 1).name
    assert pg.value(f"select count(*) from public.characters where name = '{name}';") == "0"


def test_one_packet_cannot_cross_the_cap(pg: Postgres) -> None:
    """A player at 49 sending two new characters in one packet: the second is
    refused, and so is the first (one transaction)."""
    player = "00000000-0000-4000-8000-0000000000a8"
    pg.run(f"insert into auth.users (id) values ('{player}');")
    token = _login(pg, player)
    values = ", ".join(
        f"('{player}', 'us', 'Constructed Realm', '{_cap_char(n).name}')"
        for n in range(1, MAX_CHARACTERS)
    )
    pg.run(f"insert into public.characters (player_id, region, realm, name) values {values};")
    packet = _cap_packet(_cap_char(MAX_CHARACTERS), _cap_char(MAX_CHARACTERS + 1))
    error = pg.fails(f"select public.sync_ingest({_q(token)}, {_q(packet)}::jsonb);", role="anon")
    assert f"at most {MAX_CHARACTERS} characters" in error
    count = pg.value(f"select count(*) from public.characters where player_id = '{player}';")
    assert count == str(MAX_CHARACTERS - 1)


def test_the_cap_migration_adds_only_the_cap() -> None:
    """The function is the final-updates migration's, byte for byte, but for
    the constant and the check before the character upsert."""
    final = next(p for p in MIGRATIONS if p.name.endswith("_final_updates.sql"))
    cap = next(p for p in MIGRATIONS if p.name.endswith("_ingest_character_cap.sql"))
    assert MIGRATIONS.index(cap) > MIGRATIONS.index(final)
    # The latest definition of sync_ingest wins; only the bounds migration (M26-28)
    # redefines it after the cap.
    later = MIGRATIONS[MIGRATIONS.index(cap) + 1 :]
    assert [
        p.name for p in later if "function public.sync_ingest(" in p.read_text(encoding="utf-8")
    ] == [BOUNDS_MIGRATION.name]
    start_text = "create or replace function public.sync_ingest("
    old = final.read_text(encoding="utf-8")
    new = cap.read_text(encoding="utf-8")
    want = (
        old[old.index(start_text) :]
        .replace(
            "  bytes integer;\nbegin\n",
            "  bytes integer;\n  max_characters constant integer := 50;\nbegin\n",
            1,
        )
        .replace(
            "    ch := item -> 'character';\n\n",
            "    ch := item -> 'character';\n\n"
            "    if not exists (\n"
            "      select 1 from public.characters c\n"
            "      where c.player_id = dev.player_id\n"
            "        and c.region = ch ->> 'region' and c.realm = ch ->> 'realm'"
            " and c.name = ch ->> 'name'\n"
            "    ) and (\n"
            "      select count(*) from public.characters c where c.player_id = dev.player_id\n"
            "    ) >= max_characters then\n"
            "      raise exception 'a player keeps at most % characters', max_characters\n"
            "        using errcode = '54000';\n"
            "    end if;\n\n",
            1,
        )
    )
    assert new[new.index(start_text) :] == want
    assert f"constant integer := {MAX_CHARACTERS};" in want


# ---------------------------------------------------------------------------
# Per-player bounds, per-device rate and the character-cap race
# Migration: the sync bounds one (M26-28).
# ---------------------------------------------------------------------------


def _bounds_player(pg: Postgres) -> tuple[str, str]:
    return _fresh_player(pg)


def _device_id(pg: Postgres, player: str) -> str:
    return pg.value(
        f"select id from public.devices where player_id = '{player}' order by created_at desc limit 1;"
    )


def test_constructed_matches_are_bounded_per_player(pg: Postgres) -> None:
    player, token = _bounds_player(pg)
    char = pg.value(
        "insert into public.characters (player_id, region, realm, name)"
        f" values ('{player}', 'us', 'Constructed Realm', 'Constructedbound') returning id;"
    ).splitlines()[0]
    # 4,999 stored matches, made in the database.
    pg.run(
        "insert into public.matches (player_id, character_id, match_id, map_name, kind, status,"
        " started_at, duration_seconds, result, damage, healing, killing_blows, deaths, classes, summary)"
        f" select '{player}', '{char}', md5('bound' || n) || md5('bound-' || n), 'Constructed Map', 'arena',"
        " 'final', now(), 60, 'win', 1, 1, 0, 0, '[]'::jsonb, '{}'::jsonb"
        " from generate_series(1, 4999) n;"
    )
    me = CharacterRef(name="Constructedbound", realm="Constructed Realm", region="us")

    one = constructed_packet(me, status="final", opponent="Constructedfoeb", killer="Constructedkb")
    assert _ingest(pg, token, one)["matches"] == 1  # the 5,000th
    two = json.loads(one)
    two["items"][0]["match_id"] = "b" * 64
    refused = pg.fails(
        f"select public.sync_ingest({_q(token)}, {_q(json.dumps(two))}::jsonb);", role="anon"
    )
    assert "at most 5000 matches" in refused
    count = pg.value(f"select count(*) from public.matches where player_id = '{player}';")
    assert count == "5000"
    # Re-sending a stored match stays an upsert at the bound.
    assert _ingest(pg, token, one)["matches"] == 0


def test_constructed_opponents_are_bounded_per_player(pg: Postgres) -> None:
    player, token = _bounds_player(pg)
    me = CharacterRef(name="Constructedopps", realm="Constructed Realm", region="us")
    one = constructed_packet(me, status="final", opponent="Constructedfoec", killer="Constructedkc")
    assert _ingest(pg, token, one)["matches"] == 1
    match = pg.value(f"select id from public.matches where player_id = '{player}' limit 1;")
    pg.run(
        "insert into public.match_opponents (match_id, player_id, name, class_name, fights, wins, losses)"
        f" select '{match}', '{player}', 'Constructedfiller' || n, 'MAGE', 1, 1, 0"
        " from generate_series(1, 99999) n;"
    )
    again = json.loads(one)
    again["items"][0]["match_id"] = "c" * 64
    refused = pg.fails(
        f"select public.sync_ingest({_q(token)}, {_q(json.dumps(again))}::jsonb);", role="anon"
    )
    assert "at most 100000 match opponents" in refused


def test_the_sync_log_keeps_the_latest_1000_rows(pg: Postgres) -> None:
    player, token = _bounds_player(pg)
    device = _device_id(pg, player)
    pg.run(
        "insert into public.sync_log (player_id, device_id, received_at, schema_version, scopes,"
        " packet_bytes)"
        f" select '{player}', '{device}', now() - interval '1 day', 1, array['matches'], 10"
        " from generate_series(1, 1100);"
    )
    # The trigger counted those rows against the device's rate; start it afresh.
    pg.run(f"update public.devices set rate_calls = 0 where id = '{device}';")
    me = CharacterRef(name="Constructedlog", realm="Constructed Realm", region="us")
    _ingest(
        pg,
        token,
        constructed_packet(me, status="final", opponent="Constructedfoed", killer="Constructedkd"),
    )
    assert pg.value(f"select count(*) from public.sync_log where player_id = '{player}';") == "1000"


def test_a_first_sync_backlog_passes_and_the_next_call_is_rate_limited(pg: Postgres) -> None:
    """Constructed: 120 accepted calls back to back (a backlog of 24,000 items
    at 200 a packet) pass; the 121st inside 10 minutes is refused, for sync_ingest
    and sync_reports alike; another device of the same player is not."""
    player, token = _bounds_player(pg)
    device = _device_id(pg, player)
    pg.run(
        "insert into public.sync_log (player_id, device_id, schema_version, scopes, packet_bytes)"
        f" select '{player}', '{device}', 1, array['matches'], 10 from generate_series(1, 119);"
    )
    me = CharacterRef(name="Constructedrate", realm="Constructed Realm", region="us")
    packet = constructed_packet(
        me, status="final", opponent="Constructedfoee", killer="Constructedke"
    )
    assert _ingest(pg, token, packet)["matches"] == 1  # the 120th
    refused = pg.fails(f"select public.sync_ingest({_q(token)}, {_q(packet)}::jsonb);", role="anon")
    assert "syncs too often" in refused
    report = reports_packet(constructed_report(me))
    assert "syncs too often" in pg.fails(
        f"select public.sync_reports({_q(token)}, {_q(report)}::jsonb);", role="anon"
    )
    # Older than the window: taken again.
    pg.run(
        f"update public.devices set rate_window_start = now() - interval '11 minutes'"
        f" where id = '{device}';"
    )
    assert _ingest(pg, token, packet)["matches"] == 0
    # A second device of the player has its own rate.
    other = _login(pg, player)
    assert _ingest(pg, other, packet)["matches"] == 0


def _g_rows(pg: Postgres, player: str, table: str) -> int:
    return int(pg.value(f"select count(*) from public.{table} where player_id = '{player}';"))


@pytest.mark.parametrize("function", ["sync_ingest", "sync_reports"])
def test_the_character_cap_race_is_closed(pg: Postgres, function: str) -> None:
    """A call holds the player's row lock (as a concurrent call would) while a
    second packet, naming a new character, arrives at 49. The second waits for
    the lock, then counts 50 and is refused. Without the lock it counts 49 and
    creates a 51st."""
    player, token = _fresh_player(pg)
    pg.run(
        "insert into public.characters (player_id, region, realm, name)"
        f" select '{player}', 'us', 'Constructed Realm', 'Constructedrace' || n"
        " from generate_series(1, 49) n;"
    )
    holder = subprocess.Popen(
        [
            "docker",
            "exec",
            "-i",
            pg.name,
            "psql",
            "-X",
            "-q",
            "-At",
            "-U",
            "postgres",
            "-d",
            "postgres",
        ],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    assert holder.stdin is not None and holder.stdout is not None
    holder.stdin.write(
        f"begin;\nselect 'locked' from public.players where id = '{player}' for update;\n"
    )
    holder.stdin.flush()
    assert holder.stdout.readline().strip() == "locked"
    me = CharacterRef(name="Constructedracenew", realm="Constructed Realm", region="us")
    if function == "sync_ingest":
        packet = constructed_packet(
            me, status="final", opponent="Constructedfoeg", killer="Constructedkg"
        )
    else:
        packet = reports_packet(constructed_report(me))
    caller = subprocess.Popen(
        [
            "docker",
            "exec",
            "-i",
            pg.name,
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
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )
    assert caller.stdin is not None
    caller.stdin.write(
        f"set role anon;\nselect public.{function}({_q(token)}, {_q(packet)}::jsonb);\n"
    )
    caller.stdin.flush()
    time.sleep(2)
    assert caller.poll() is None, "the call did not wait for the player's lock"
    # The lock holder makes the 50th character and commits.
    holder.stdin.write(
        "insert into public.characters (player_id, region, realm, name)"
        f" values ('{player}', 'us', 'Constructed Realm', 'Constructedrace50');\ncommit;\n"
    )
    holder.stdin.close()
    caller.stdin.close()
    caller.wait(timeout=60)
    assert caller.stderr is not None
    err = caller.stderr.read()
    holder.wait(timeout=60)
    assert caller.returncode != 0 and "at most 50 characters" in err
    assert _g_rows(pg, player, "characters") == 50


@pytest.fixture
def write_probe(pg: Postgres) -> Iterator[Any]:
    """Counts rows that reach an insert or update, rolled back or not: a test
    trigger takes a number from a sequence, which no rollback gives back."""
    tables = ("characters", "matches", "match_opponents", "reports")
    pg.run(
        "create sequence public.write_probe_seq;"
        " create function public.write_probe() returns trigger language plpgsql"
        " security definer as $$ begin perform nextval('public.write_probe_seq');"
        " return new; end; $$;"
        + "".join(
            f" create trigger write_probe before insert or update on public.{t}"
            " for each row execute function public.write_probe();"
            for t in tables
        )
    )

    def written() -> int:
        return int(
            pg.value(
                "select case when is_called then last_value else 0 end from public.write_probe_seq;"
            )
        )

    try:
        yield written
    finally:
        pg.run("drop function public.write_probe() cascade; drop sequence public.write_probe_seq;")


def _backlog(name: str, count: int = 198) -> dict[str, Any]:
    """A constructed packet of `count` new matches and one snapshot; by default
    one item short of the 200 a packet may hold."""
    me = CharacterRef(name=name, realm="Constructed Realm", region="us")
    packet = json.loads(
        constructed_packet(me, status="final", opponent="Constructedfoeh", killer="Constructedkh")
    )
    match, snapshot = packet["items"]
    packet["items"] = [match | {"match_id": f"{n:064x}"} for n in range(count)] + [snapshot]
    return packet  # type: ignore[no-any-return]


def _bad_match(packet: dict[str, Any], **over: Any) -> dict[str, Any]:
    return packet["items"][0] | {"match_id": "d" * 64} | over  # type: ignore[no-any-return]


@pytest.mark.parametrize(
    "over",
    [
        {"match_id": "xyz"},
        {"map_name": "Bad<map>"},
        {"kind": "duel"},
        {"bracket": "all"},
        {"level": 101},
        {"started_at": "now"},
        {"duration_seconds": -1},
        {"result": "won"},
        {"status": "done"},
        {"player": None},
        {"player": {"damage": -1, "healing": 0, "killing_blows": 0, "deaths": 0}},
        {"player": {"damage": "x", "healing": 0, "killing_blows": 0, "deaths": 0}},
        {"classes": [{"class_name": "rogue", "opponents": 1, "wins": 0, "losses": 0}]},
        {"team_score": {"player_team": 1}},
        {"opponents": [{"name": "", "fights": 1, "wins": 0, "losses": 0}]},
        {"opponents": [{"name": "Constructedfoe", "fights": -1, "wins": 0, "losses": 0}]},
        {"character": {"name": "Constructedx", "realm": "Constructed Realm", "region": "xx"}},
        {"type": "nothing"},
    ],
    ids=lambda over: json.dumps(over)[:40],
)
def test_a_malformed_last_match_is_refused_before_any_write(
    pg: Postgres, write_probe: Any, over: dict[str, Any]
) -> None:
    _, token = _fresh_player(pg)
    packet = _backlog("Constructedfirstcheck")
    packet["items"].append(_bad_match(packet, **over))
    # Refused for the item itself, not for the envelope around it.
    assert "at most 200 items" not in _send(pg, token, packet, ok=False)
    assert write_probe() == 0
    # Positive control: without the bad item the probe counts the writes.
    packet["items"].pop()
    _send(pg, token, packet, ok=True)
    assert write_probe() > 198


@pytest.mark.parametrize(
    "over",
    [
        {"level": 101},
        {"class_name": "x"},
        {"taken_at": "now"},
        {"gear": [{"slot": "nose", "item_id": 1}]},
    ],
    ids=lambda over: json.dumps(over)[:40],
)
def test_a_malformed_last_snapshot_is_refused_before_any_write(
    pg: Postgres, write_probe: Any, over: dict[str, Any]
) -> None:
    _, token = _fresh_player(pg)
    packet = _backlog("Constructedsnapcheck", count=5)
    packet["items"][-1] |= over
    _send(pg, token, packet, ok=False)
    assert write_probe() == 0


def test_the_character_cap_is_checked_before_any_write(pg: Postgres, write_probe: Any) -> None:
    player, token = _fresh_player(pg)
    pg.run(
        "insert into public.characters (player_id, region, realm, name)"
        f" select '{player}', 'us', 'Constructed Realm', 'Constructedfull' || n"
        " from generate_series(1, 49) n;"
    )
    before = write_probe()
    packet = _backlog("Constructedfiftieth", count=5)
    extra = {"name": "Constructedfiftyfirsth", "realm": "Constructed Realm", "region": "us"}
    packet["items"].append(_bad_match(packet, character=extra))
    assert "at most 50 characters" in _send(pg, token, packet, ok=False)
    assert write_probe() == before


def test_the_match_and_opponent_bounds_are_checked_before_any_write(
    pg: Postgres, write_probe: Any
) -> None:
    player, token = _fresh_player(pg)
    packet = _backlog("Constructedfullhist", count=1)
    packet["items"][0]["status"] = "provisional"
    _send(pg, token, packet, ok=True)
    char = pg.value(f"select id from public.characters where player_id = '{player}';")
    match = pg.value(f"select id from public.matches where player_id = '{player}';")
    pg.run(
        "insert into public.matches (player_id, character_id, match_id, map_name, kind, status,"
        " started_at, duration_seconds, result, damage, healing, killing_blows, deaths, classes,"
        " summary)"
        f" select '{player}', '{char}', md5('full' || n) || md5('full-' || n), 'Constructed Map',"
        " 'arena', 'final', now(), 60, 'win', 1, 1, 0, 0, '[]'::jsonb, '{}'::jsonb"
        " from generate_series(1, 4998) n;"
        " insert into public.match_opponents (match_id, player_id, name, class_name, fights, wins,"
        f" losses) select '{match}', '{player}', 'Constructedfiller' || n, 'MAGE', 1, 1, 0"
        " from generate_series(1, 99999) n;"
    )
    # 4,999 matches and 100,000 opponents: a second new match is one too many.
    before = write_probe()
    two = _backlog("Constructedfullhist", count=3)
    assert "at most 5000 matches" in _send(pg, token, two, ok=False)
    assert write_probe() == before
    # The provisional's final drops its 100,000 rows, so a new match's 80 fit.
    more = json.loads(json.dumps(packet))
    more["items"][0] |= {"match_id": f"{0:064x}", "status": "final", "opponents": []}
    more["items"].append(
        more["items"][0]
        | {
            "match_id": "e" * 64,
            "opponents": [{"name": "Constructedone", "fights": 1, "wins": 0, "losses": 0}] * 80,
        }
    )
    assert _ingest(pg, token, json.dumps(more))["matches"] == 2
    assert write_probe() > before


def test_the_opponent_bound_counts_a_replaced_match_before_any_write(
    pg: Postgres, write_probe: Any
) -> None:
    player, token = _fresh_player(pg)
    packet = _backlog("Constructedreplace", count=1)
    packet["items"][0]["status"] = "provisional"
    _send(pg, token, packet, ok=True)
    match = pg.value(f"select id from public.matches where player_id = '{player}';")
    other = _backlog("Constructedreplace", count=2)
    other["items"][1]["status"] = "provisional"
    other["items"].pop(0)
    _send(pg, token, other, ok=True)
    pg.run(
        "insert into public.match_opponents (match_id, player_id, name, class_name, fights, wins,"
        f" losses) select '{match}', '{player}', 'Constructedfiller' || n, 'MAGE', 1, 1, 0"
        " from generate_series(1, 99998) n;"
    )
    # 100,000 stored; the second match (1 opponent) turning final with 2 is one too many.
    other["items"][0] |= {
        "status": "final",
        "opponents": [{"name": "Constructedtwo", "fights": 1, "wins": 0, "losses": 0}] * 2,
    }
    before = write_probe()
    assert "at most 100000 match opponents" in _send(pg, token, other, ok=False)
    assert write_probe() == before
    other["items"][0]["opponents"] = other["items"][0]["opponents"][:1]
    assert _ingest(pg, token, json.dumps(other))["matches"] == 1


def test_a_malformed_or_overfull_reports_packet_writes_nothing(
    pg: Postgres, write_probe: Any
) -> None:
    player, token = _fresh_player(pg)
    packet = _raw_report("Constructedrepcheck")
    good = packet["items"][0]
    for over in (
        {"kind": "crew list"},
        {"schema_version": "x"},
        {"synced_at": "now"},
        {"body": {"x": "y" * 524300}},
    ):
        packet["items"] = [good, good | {"kind": "doctor"} | over]
        _send_reports(pg, token, packet, ok=False)
        assert write_probe() == 0, over
    packet["items"] = [good]
    _send_reports(pg, token, packet, ok=True)
    # Rows of other characters, made in the database, to 1,000 bytes under 32 MiB.
    stored = int(
        pg.value(
            f"select sum(octet_length(body::text)) from public.reports where player_id = '{player}';"
        )
    )
    full, last = divmod(33_554_432 - 1000 - stored, 520_000)
    for n, size in enumerate([520_000] * full + [last]):
        pg.run(
            "with c as (insert into public.characters (player_id, region, realm, name) values"
            f" ('{player}', 'us', 'Constructed Realm', 'Constructedfill{n}') returning id)"
            " insert into public.reports (player_id, character_id, kind, schema_version, body,"
            f" synced_at) select '{player}', id, 'doctor', '0123456789abcdef',"
            f""" jsonb_build_object('x', repeat('y', {size - len('{"x": ""}')})), now() from c;"""
        )
    before = write_probe()
    packet["items"] = [good, good | {"kind": "doctor", "body": {"x": "y" * 500_000}}]
    assert "at most 32 MiB" in _send_reports(pg, token, packet, ok=False)
    assert write_probe() == before
    # A re-send of the stored report adds nothing and is taken.
    packet["items"] = [good]
    _send_reports(pg, token, packet, ok=True)


def test_a_player_keeps_at_most_10_active_devices(pg: Postgres) -> None:
    player, _ = _fresh_player(pg)
    for _ in range(9):
        _login(pg, player)
    code = pg.value("select public.create_invite();", role="authenticated", uid=player)
    redeem = f"select public.redeem_invite({_q(code)});"
    assert "at most 10 devices" in pg.fails(redeem, role="anon")
    assert _g_rows(pg, player, "devices") == 10
    # A revoked device frees its place, and the refused invite is still good.
    pg.run(f"update public.devices set revoked_at = now() where id = '{_device_id(pg, player)}';")
    assert pg.value(redeem, role="anon").startswith("wld_")
    assert "at most 10 devices" in pg.fails(
        "select public.redeem_invite("
        + _q(pg.value("select public.create_invite();", role="authenticated", uid=player))
        + ");",
        role="anon",
    )


def test_the_bounds_migration_repeats_the_table_checks() -> None:
    text = BOUNDS_MIGRATION.read_text(encoding="utf-8")
    report_check = text[text.index("function public._valid_report_item(") :]
    block = re.search(r"\(item ->> 'kind'\) in \((.*?)\)\n    and", report_check, re.S)
    assert block is not None
    assert re.findall(r"'([^']*)'", block.group(1)) == list(syncpacket.REPORT_KINDS)
    init = next(m for m in MIGRATIONS if m.name.endswith("_init.sql")).read_text(encoding="utf-8")
    names = re.search(r"map_name text not null check \(map_name ~ ('.*')\),", init)
    assert names is not None and f"(item ->> 'map_name') ~ {names.group(1)}\n" in text


# characters_public_text (M26-09, *_battlenet_claims.sql): the same pattern, copied.
PUBLIC_TEXT = (
    r"'^[^\x01-\x1f\x7f-\x9f\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]{1,64}$'"
)
# Each end of every range the pattern refuses (U+0000 cannot be in jsonb).
REFUSED_POINTS = (
    *(0x01, 0x1F, 0x7F, 0x9F, 0x2028, 0x2029, 0x200B, 0x200F),
    *(0x202A, 0x202E, 0x2066, 0x2069, 0xFEFF),
)


def test_the_character_check_repeats_the_public_text_pattern() -> None:
    text = BOUNDS_MIGRATION.read_text(encoding="utf-8")
    for field in ("name", "realm"):
        assert f"(v ->> '{field}') ~ {PUBLIC_TEXT}" in text
    claims = next(m for m in MIGRATIONS if m.name.endswith("_battlenet_claims.sql"))
    other = claims.read_text(encoding="utf-8")
    assert "add constraint characters_public_text" in other
    for field in ("name", "realm"):
        assert f"{field} ~ {PUBLIC_TEXT}" in other


@pytest.mark.parametrize("field", ["name", "realm"])
def test_the_character_check_refuses_what_public_text_refuses(pg: Postgres, field: str) -> None:
    def valid(value: str) -> str:
        ref = {"name": "Constructed", "realm": "Constructed Realm", "region": "us"} | {field: value}
        return pg.value(f"select public._valid_character_ref({_q(json.dumps(ref))}::jsonb);")

    for point in REFUSED_POINTS:
        assert valid(f"Constructed{chr(point)}x") == "f", hex(point)
    assert valid("x" * 64) == "t"
    assert valid("x" * 65) == "f"
    assert valid("") == "f"
    # Digits, spaces, punctuation and non-ASCII letters stay allowed.
    assert valid("Area 52-é'") == "t"


@pytest.mark.parametrize("field", ["name", "realm"])
def test_an_unprintable_last_character_is_refused_before_any_write(
    pg: Postgres, write_probe: Any, field: str
) -> None:
    _, token = _fresh_player(pg)
    packet = _backlog("Constructedzerowidth")
    ref = packet["items"][0]["character"] | {field: "Constructed\u200bx"}
    packet["items"].append(_bad_match(packet, character=ref))
    assert "character is malformed" in _send(pg, token, packet, ok=False)
    assert write_probe() == 0


@pytest.mark.parametrize("function", ["sync_ingest", "sync_reports"])
def test_a_new_device_does_not_reset_the_players_rate(pg: Postgres, function: str) -> None:
    player, token = _fresh_player(pg)
    me = CharacterRef(name="Constructedchurn", realm="Constructed Realm", region="us")
    if function == "sync_ingest":
        packet = constructed_packet(
            me, status="final", opponent="Constructedfoei", killer="Constructedki"
        )
    else:
        packet = reports_packet(constructed_report(me))

    def call(device_token: str) -> str:
        return f"select public.{function}({_q(device_token)}, {_q(packet)}::jsonb);"

    pg.run(call(token), role="anon")
    assert pg.value(f"select calls from public.sync_rates where player_id = '{player}';") == "1"
    pg.run(f"update public.sync_rates set calls = 239 where player_id = '{player}';")
    pg.run(call(token), role="anon")  # the 240th
    pg.run("delete from public.devices;", role="authenticated", uid=player)
    fresh = _login(pg, player)
    assert "this account syncs too often" in pg.fails(call(fresh), role="anon")
    # Nor does deleting all the player's data, and the count is out of reach.
    pg.run("delete from public.players;", role="authenticated", uid=player)
    again = _login(pg, player)
    assert "this account syncs too often" in pg.fails(call(again), role="anon")
    for sql in (
        "select calls from public.sync_rates;",
        "delete from public.sync_rates;",
        "update public.sync_rates set calls = 0;",
    ):
        assert "permission denied" in pg.fails(sql, role="authenticated", uid=player)
        assert "permission denied" in pg.fails(sql, role="anon")
    # The next window takes calls again.
    pg.run(
        "update public.sync_rates set window_start = now() - interval '11 minutes'"
        f" where player_id = '{player}';"
    )
    pg.run(call(again), role="anon")
    assert pg.value(f"select calls from public.sync_rates where player_id = '{player}';") == "1"


def test_constructed_a_null_level_never_replaces_a_stored_one(pg: Postgres) -> None:
    """M26-42: a match already stored with its level, sent again with none,
    keeps it, in the column, the public recap and the private summary."""
    player, token = _fresh_player(pg)
    sent = _raw_packet("Constructedkept", bracket="20-29", level=29)
    _send(pg, token, sent, ok=True)

    def stored() -> str:
        return pg.value(
            "select concat_ws('|', level, bracket, summary ->> 'level', summary ->> 'bracket',"
            f" duration_seconds) from public.matches where player_id = '{player}';"
        )

    assert stored() == "29|20-29|29|20-29|1200"
    again = _raw_packet("Constructedkept", bracket=None, level=None, duration_seconds=1201)
    _send(pg, token, again, ok=True)
    assert stored() == "29|20-29|29|20-29|1201"
    # A match that never had one stays without.
    player, token = _fresh_player(pg)
    _send(pg, token, again, ok=True)
    assert stored() == "1201"

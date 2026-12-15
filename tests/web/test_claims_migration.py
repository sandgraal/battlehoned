"""The Battle.net claims migration (M26-09), on the sync migration's Postgres.

Docker tests share `test_sync_migration`'s harness and skip as it does. The
static test needs no Docker. Players and names are constructed.
"""

from __future__ import annotations

import importlib.util
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLAIMS = next((ROOT / "web" / "supabase" / "migrations").glob("*_battlenet_claims.sql"))
_spec = importlib.util.spec_from_file_location(
    "m26_09_sync_harness", ROOT / "tests" / "web" / "test_sync_migration.py"
)
assert _spec is not None and _spec.loader is not None
_mod = importlib.util.module_from_spec(_spec)
sys.modules[_spec.name] = _mod
_spec.loader.exec_module(_mod)
pg = _mod.pg
Postgres = _mod.Postgres

P1 = "00000000-0000-4000-8000-0000000c0001"
P2 = "00000000-0000-4000-8000-0000000c0002"
P3 = "00000000-0000-4000-8000-0000000c0003"
P4 = "00000000-0000-4000-8000-0000000c0004"


def _user(pg: Postgres, uid: str) -> None:
    pg.run(f"insert into auth.users (id) values ('{uid}') on conflict do nothing;")


def _list(first: str, second: str) -> str:
    return f'\'[{{"region":"us","first":"{first}","second":"{second}"}}]\''


def test_claim_functions_are_service_role_only() -> None:
    sql = CLAIMS.read_text()
    for fn in ("claim_characters(uuid, jsonb)", "purge_stale_claims()"):
        assert f"revoke all on function public.{fn} from public, anon, authenticated;" in sql
        assert f"grant execute on function public.{fn} to service_role;" in sql
    assert not re.search(
        r"grant execute on function public\.claim_characters[^;]*authenticated", sql
    )


def test_an_authenticated_player_cannot_execute_claim_or_purge(pg: Postgres) -> None:
    _user(pg, P1)
    done = pg.run(
        f"select public.claim_characters('{P1}', {_list('Constructeda', 'Constructedb')});",
        role="authenticated",
        uid=P1,
        check=False,
    )
    assert done.returncode != 0
    done = pg.run("select public.purge_stale_claims();", role="authenticated", uid=P1, check=False)
    assert done.returncode != 0
    assert pg.value("select count(*) from public.bnet_listed;") == "0"


def test_a_listing_marks_the_synced_row_and_a_later_row(pg: Postgres) -> None:
    _user(pg, P1)
    pg.run(
        "insert into public.players (id) values ('" + P1 + "') on conflict do nothing;"
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P1}','us','Roleplay PvP','Sandone-Sandtwo');"
    )
    pg.run(f"select public.claim_characters('{P1}', {_list('Sandone', 'Sandtwo')});")
    assert (
        pg.value(
            "select claimed and claimed_via_bnet from public.characters where name = 'Sandone-Sandtwo';"
        )
        == "t"
    )
    # No second row is made by the claim, and a row inserted later is claimed.
    pg.run(
        f"select public.claim_characters('{P1}', "
        '\'[{"region":"us","first":"Laterone","second":"Latertwo"}]\');',
    )
    pg.run(
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P1}','us','Roleplay PvP','Laterone-Latertwo');"
    )
    assert (
        pg.value("select claimed from public.characters where name = 'Laterone-Latertwo';") == "t"
    )
    assert pg.value(f"select count(*) from public.characters where player_id = '{P1}';") == "2"


def test_another_players_claim_is_withdrawn_and_the_cap_holds(pg: Postgres) -> None:
    _user(pg, P1)
    _user(pg, P2)
    pg.run(f"select public.claim_characters('{P1}', {_list('Contesteda', 'Contestedb')});")
    pg.run(f"select public.claim_characters('{P2}', {_list('Contesteda', 'Contestedb')});")
    assert (
        pg.value("select player_id from public.bnet_listed where name = 'Contesteda-Contestedb';")
        == P2
    )
    many = (
        "(select jsonb_agg(jsonb_build_object('region','us','first','Capa' || chr(97 + g % 26),"
        "'second','Capb' || chr(97 + g / 26))) from generate_series(0, 50) g)"
    )
    done = pg.run(f"select public.claim_characters('{P2}', {many});", check=False)
    assert done.returncode != 0
    # An entry the site would not name is skipped, not an error (and not listed).
    bad = pg.run(
        f"select public.claim_characters('{P2}', "
        '\'[{"region":"us","first":"Bad1","second":"Name"}]\');',
        check=False,
    )
    assert bad.returncode == 0 and bad.stdout.strip() == "0"
    assert pg.value("select count(*) from public.bnet_listed where name like 'Bad1%';") == "0"


def test_the_purge_drops_old_listings_and_unclaims_what_they_marked(pg: Postgres) -> None:
    _user(pg, P1)
    pg.run(
        "insert into public.players (id) values ('" + P1 + "') on conflict do nothing;"
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P1}','us','Roleplay PvP','Purgeone-Purgetwo');"
    )
    pg.run(f"select public.claim_characters('{P1}', {_list('Purgeone', 'Purgetwo')});")
    # Only this player's listing is aged: other tests share the database.
    pg.run(
        f"update public.bnet_listed set listed_at = now() - interval '31 days' where player_id = '{P1}';"
    )
    purged = int(pg.value("select public.purge_stale_claims();"))
    assert purged >= 1
    assert (
        pg.value("select claimed from public.characters where name = 'Purgeone-Purgetwo';") == "f"
    )
    assert (
        pg.value("select count(*) from public.bnet_listed where name = 'Purgeone-Purgetwo';") == "0"
    )


def _chars(*items: tuple[str, str]) -> str:
    body = ",".join(f'{{"region":"us","first":"{a}","second":"{b}"}}' for a, b in items)
    return f"'[{body}]'"


def test_one_odd_entry_is_skipped_not_fatal(pg: Postgres) -> None:
    _user(pg, P3)
    done = pg.run(
        f"select public.claim_characters('{P3}', "
        + _chars(
            ("Zo\u00eb", "\u00c1bc"),
            ("Bad1", "Name"),
            ("Fineone", "Finetwo"),
            ("Evil\u202e", "Name"),
        )
        + ");"
    )
    assert done.returncode == 0
    names = pg.value(
        f"select string_agg(name, ',') from public.bnet_listed where player_id = '{P3}';"
    )
    # The non-ASCII name is kept (a letters-only rule that needs no ctype); digits and a
    # bidi control are skipped, and so does not stop the rest.
    assert set(names.split(",")) == {"Fineone-Finetwo", "Zo\u00eb-\u00c1bc"}


def test_one_listing_marks_one_realm_and_case_variants_do_not_fail(pg: Postgres) -> None:
    _user(pg, P4)
    pg.run(
        "insert into public.players (id) values ('" + P4 + "') on conflict do nothing;"
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P4}','us','Normal','Ann-Smith'),('{P4}','us','Roleplay PvP','Ann-Smith'),"
        f"('{P4}','us','Roleplay PvP','ANN-SMITH');"
    )
    for _ in range(2):  # a later sign-in must not fail either
        pg.run(f"select public.claim_characters('{P4}', {_chars(('Ann', 'Smith'))});")
    assert (
        pg.value(f"select count(*) from public.characters where player_id = '{P4}' and claimed;")
        == "1"
    )
    # A row the companion inserts after the listing stays unclaimed: one is claimed already.
    pg.run(
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P4}','us','Another','Ann-Smith');"
    )
    assert (
        pg.value(f"select count(*) from public.characters where player_id = '{P4}' and claimed;")
        == "1"
    )


def test_public_text_refuses_bidi_and_control_in_new_rows(pg: Postgres) -> None:
    _user(pg, P3)
    pg.run(f"insert into public.players (id) values ('{P3}') on conflict do nothing;")
    for realm in ("Evil\u202ereverse", "Line\nbreak"):
        bad = pg.run(
            "insert into public.characters (player_id, region, realm, name) values "
            f"('{P3}','us','{realm}','Okname-Okname');",
            check=False,
        )
        assert bad.returncode != 0
    pg.run(
        "insert into public.characters (player_id, region, realm, name) values "
        f"('{P3}','us','Area 52','Okname-Okname'),('{P3}','us','Roleplay PvP','Okname-Okname');"
    )

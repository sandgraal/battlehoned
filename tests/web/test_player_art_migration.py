"""The player-art migration, applied to a throwaway Postgres (M27-05).

`web/supabase/migrations/*_player_art.sql` on top of the earlier migrations,
in the same container and Supabase stand-in as `test_sync_migration.py` (its
`pg` fixture; skipped with its reason when Docker or the pinned image is
missing). The tests act as two signed-in players, as an anonymous caller and
as service_role.

They prove the row-level security of `storage.objects` for the `player-art`
bucket and of `art_pins`: a player reads and deletes only their own, nobody
but service_role writes an object, a pin names only the player's own folder
and character, pins cascade, and `art_orphans()` lists a deleted account's
objects.

Storage is a stand-in of two tables, so these are not tested here and are
untested until run against Supabase: the Storage API's size and type limits,
that it signs a URL only for a row the caller may select, the upload and
removal of the files themselves, and that the migration's role may create
policies on the hosted `storage.objects`.

Every player, object and name here is constructed.
"""

from __future__ import annotations

import uuid

import test_sync_migration
from test_sync_migration import Postgres, _q

pg = test_sync_migration.pg  # the module's container fixture, shared by name

BUCKET = "player-art"


def _player(pg: Postgres) -> str:
    player = str(uuid.uuid4())
    pg.run(
        f"insert into auth.users (id) values ('{player}');"
        f"insert into public.players (id) values ('{player}');"
    )
    return player


def _object(pg: Postgres, player: str, bucket: str = BUCKET) -> str:
    """An object as the server stores it, with service_role."""
    path = f"{player}/{uuid.uuid4()}"
    pg.run(
        f"insert into storage.objects (bucket_id, name) values ({_q(bucket)}, {_q(path)});",
        role="service_role",
    )
    return path


def _character(pg: Postgres, player: str) -> str:
    return pg.value(
        "insert into public.characters (player_id, region, realm, name)"
        f" values ('{player}', 'us', 'Constructed Realm', 'Constructed{uuid.uuid4().hex[:8]}')"
        " returning id;"
    )


def _pin(path: str, *, character: str | None = None, faction: str | None = None) -> str:
    return (
        "insert into public.art_pins (character_id, faction, slot, object_path) values"
        f" ({_q(character) if character else 'null'}, {_q(faction) if faction else 'null'},"
        f" 'background', {_q(path)});"
    )


def _visible(pg: Postgres, player: str) -> list[str]:
    return pg.value(
        "select name from storage.objects order by name;", role="authenticated", uid=player
    ).splitlines()


def test_the_bucket_is_private_and_limited(pg: Postgres) -> None:
    row = pg.value(
        "select public || '|' || file_size_limit || '|' || array_to_string(allowed_mime_types, ',')"
        f" from storage.buckets where id = '{BUCKET}';"
    )
    assert row == "false|3145728|image/png,image/jpeg,image/webp"


def test_a_player_reads_only_their_own_folder(pg: Postgres) -> None:
    a, b = _player(pg), _player(pg)
    mine, theirs = _object(pg, a), _object(pg, b)
    assert _visible(pg, a) == [mine]
    assert _visible(pg, b) == [theirs]
    # Reading by name, which signing a URL needs, finds nothing either.
    by_name = f"select count(*) from storage.objects where name = {_q(mine)};"
    assert pg.value(by_name, role="authenticated", uid=b) == "0"
    assert pg.value("select count(*) from storage.objects;", role="anon") == "0"
    assert pg.value("select count(*) from storage.objects;", role="authenticated") == "0"


def test_another_bucket_is_not_opened(pg: Postgres) -> None:
    a = _player(pg)
    pg.run(
        "insert into storage.buckets (id, name) values ('other', 'other') on conflict do nothing;"
    )
    _object(pg, a, "other")
    assert _visible(pg, a) == []


def test_only_the_owner_deletes_an_object(pg: Postgres) -> None:
    a, b = _player(pg), _player(pg)
    mine = _object(pg, a)
    delete = f"delete from storage.objects where name = {_q(mine)} returning name;"
    assert pg.value(delete, role="authenticated", uid=b) == ""
    assert pg.value(delete, role="anon") == ""
    assert pg.value(delete, role="authenticated", uid=a) == mine


def test_a_player_writes_no_object(pg: Postgres) -> None:
    a = _player(pg)
    mine = _object(pg, a)
    insert = (
        f"insert into storage.objects (bucket_id, name) values ('{BUCKET}', '{a}/{uuid.uuid4()}');"
    )
    assert "row-level security" in pg.fails(insert, role="authenticated", uid=a)
    assert "row-level security" in pg.fails(insert, role="anon")
    rename = (
        f"update storage.objects set name = name || 'x' where name = {_q(mine)} returning name;"
    )
    assert pg.value(rename, role="authenticated", uid=a) == ""


def test_pins_are_private_to_their_owner(pg: Postgres) -> None:
    a, b = _player(pg), _player(pg)
    path = _object(pg, a)
    pg.run(_pin(path, faction="horde"), role="authenticated", uid=a)
    pg.run(_pin(path, character=_character(pg, a)), role="authenticated", uid=a)
    count = f"select count(*) from public.art_pins where player_id = '{a}';"
    assert pg.value(count, role="authenticated", uid=a) == "2"
    assert pg.value(count, role="authenticated", uid=b) == "0"
    delete = f"delete from public.art_pins where player_id = '{a}' returning id;"
    assert pg.value(delete, role="authenticated", uid=b) == ""
    for sql in (count, delete, _pin(path, faction="alliance")):
        assert "permission denied" in pg.fails(sql, role="anon")
    update = "update public.art_pins set level = 'off';"
    assert "permission denied" in pg.fails(update, role="authenticated", uid=a)
    assert len(pg.value(delete, role="authenticated", uid=a).splitlines()) == 2


def test_a_pin_names_only_the_players_own_picture_and_character(pg: Postgres) -> None:
    a, b = _player(pg), _player(pg)
    path_a, path_b = _object(pg, a), _object(pg, b)
    as_b = {"role": "authenticated", "uid": b}
    assert "check constraint" in pg.fails(_pin(path_a, faction="horde"), **as_b)
    assert "check constraint" in pg.fails(_pin(f"{b}/../{path_a}", faction="horde"), **as_b)
    theirs = _character(pg, a)
    assert "foreign key" in pg.fails(_pin(path_b, character=theirs), **as_b)
    named = (
        "insert into public.art_pins (player_id, faction, slot, object_path)"
        f" values ('{a}', 'horde', 'hero', {_q(path_a)});"
    )
    assert "permission denied" in pg.fails(named, **as_b)


def test_a_pin_has_one_scope_and_one_picture_per_slot(pg: Postgres) -> None:
    a = _player(pg)
    path, mine = _object(pg, a), _character(pg, a)
    as_a = {"role": "authenticated", "uid": a}
    assert "check constraint" in pg.fails(_pin(path), **as_a)
    assert "check constraint" in pg.fails(_pin(path, character=mine, faction="horde"), **as_a)
    assert "check constraint" in pg.fails(_pin(path, faction="neutral"), **as_a)
    pg.run(_pin(path, faction="horde"), **as_a)
    pg.run(_pin(path, character=mine), **as_a)
    assert "duplicate key" in pg.fails(_pin(path, faction="horde"), **as_a)
    assert "duplicate key" in pg.fails(_pin(path, character=mine), **as_a)


def test_deleting_a_character_or_the_account_removes_the_pins(pg: Postgres) -> None:
    a = _player(pg)
    path, mine = _object(pg, a), _character(pg, a)
    pg.run(_pin(path, faction="horde"), role="authenticated", uid=a)
    pg.run(_pin(path, character=mine), role="authenticated", uid=a)
    count = f"select count(*) from public.art_pins where player_id = '{a}';"
    pg.run(f"delete from public.characters where id = '{mine}';", role="authenticated", uid=a)
    assert pg.value(count) == "1"
    pg.run(f"delete from auth.users where id = '{a}';")
    assert pg.value(count) == "0"


def test_art_orphans_lists_a_deleted_accounts_objects_for_the_server_only(pg: Postgres) -> None:
    a, b = _player(pg), _player(pg)
    gone = sorted([_object(pg, a), _object(pg, a)])
    kept = _object(pg, b)
    orphans = "select public.art_orphans();"
    assert not set(gone) & set(pg.value(orphans, role="service_role").splitlines())
    pg.run(f"delete from auth.users where id = '{a}';")
    listed = pg.value(orphans, role="service_role").splitlines()
    assert [name for name in listed if name.startswith((a, b))] == gone
    assert kept not in listed
    assert "permission denied" in pg.fails(orphans, role="anon")
    assert "permission denied" in pg.fails(orphans, role="authenticated", uid=b)

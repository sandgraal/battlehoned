"""A read-only open of the crew database for its readers (M25-65).

CONSTRUCTED INPUT, every byte: the crew book from `parser/_crew_build.py`
with its invented keys, synced into a crew database built at run time under
a user data directory redirected into `tmp_path` (`test_crewdb.make`), and
for `char pvp` the install and real schema-5 Battlehoned.lua that
`test_cli_char_pvp.py` puts together. An older schema is made by dropping
what the later ones added, as the migration tests do; an empty file is a
zero-byte file. Nothing here reads a real install or the real data
directory.

What is graded: the readers (`crewdb.read`, the functions behind
`_read_with`, `crewdb.marks`, and `char pvp` over them) open the database
read-only (`mode=ro`), run no setting that writes, and on a current
database read as before; an empty or older-schema database is refused with
words to run `battlehoned crew sync` and is left byte for byte as it was, its
change time too, with nothing added beside it (no journal, no
`.before-schema-N` copy); no database is not created by a reader; a
writer's open and a sync still bring an older database up to date, after
the copy, as before.
"""

# ruff: noqa: F811 - `make` is test_crewdb's fixture, imported and requested by name

from __future__ import annotations

import hashlib
import sqlite3
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from battlehoned import crewdb

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import test_cli_char_pvp as charpvp
import test_crew_world as world
from _crew_build import ACCOUNT, FLAVOR, KEY_A, KEY_B, book, match, player
from test_crew_world import owner  # noqa: F401 - the fixture
from test_crewdb import Env, before_schema_11, make  # noqa: F401 - the fixture

READERS: dict[str, Callable[[], object]] = {
    "read": lambda: crewdb.read(FLAVOR, ACCOUNT),
    "matches": lambda: crewdb.matches(FLAVOR, ACCOUNT),
    "world_encounters": lambda: crewdb.world_encounters(FLAVOR, ACCOUNT),
    "battleground_kills": lambda: crewdb.battleground_kills(FLAVOR, ACCOUNT),
    "world_maps": lambda: crewdb.world_maps(FLAVOR, ACCOUNT),
    "holds": lambda: crewdb.holds(FLAVOR, ACCOUNT),
    "marks": lambda: crewdb.marks(FLAVOR, ACCOUNT, KEY_A),
}


def _book() -> bytes:
    return book(
        {KEY_A: player(rating="good", note="kind"), KEY_B: player()},
        schema=2,
        matches=[match([KEY_A], [KEY_B], won=True)],
    )


def _state(path: Path) -> tuple[str, int, list[str]]:
    """The file's hash and change time, and every name in its folder."""
    return (
        hashlib.sha256(path.read_bytes()).hexdigest(),
        path.stat().st_mtime_ns,
        sorted(p.name for p in path.parent.iterdir()),
    )


def _as_schema_10(env: Env) -> None:
    conn = sqlite3.connect(env.db(), isolation_level=None)
    try:
        conn.execute("BEGIN")
        before_schema_11(conn)
        conn.execute("PRAGMA user_version = 10")
        conn.execute("COMMIT")
    finally:
        conn.close()


def _old(make: Any) -> Env:
    env: Env = make(_book())
    assert env.sync().state == "synced"
    _as_schema_10(env)
    return env


def _empty(make: Any) -> Env:
    env: Env = make(_book())
    path = env.db()
    path.parent.mkdir(parents=True, mode=0o700)
    path.write_bytes(b"")
    return env


# ─── a current database ──────────────────────────────────────────────────────


def test_readers_read_a_current_database_and_change_nothing_constructed(make: Any) -> None:
    env: Env = make(_book())
    assert env.sync().state == "synced"
    before = _state(env.db())
    assert {r.key for r in crewdb.read(FLAVOR, ACCOUNT)} == {KEY_A, KEY_B}
    (m,) = crewdb.matches(FLAVOR, ACCOUNT)
    assert m.won is True
    assert crewdb.marks(FLAVOR, ACCOUNT, KEY_A) == ("good", "kind")
    assert crewdb.marks(FLAVOR, ACCOUNT, "Nobody-Realm") is None
    for reader in READERS.values():
        reader()
    assert _state(env.db()) == before


def test_the_reader_connection_refuses_a_write_constructed(make: Any) -> None:
    env: Env = make(_book())
    env.sync()
    conn = crewdb._open_read(env.db())
    assert conn is not None
    try:
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("DELETE FROM players")
        assert conn.execute("PRAGMA query_only").fetchone()[0] == 1
    finally:
        conn.close()
    assert {r.key for r in crewdb.read(FLAVOR, ACCOUNT)} == {KEY_A, KEY_B}


def test_the_reader_open_runs_no_setting_that_writes_constructed(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env: Env = make(_book())
    env.sync()
    seen: list[str] = []
    real = crewdb._settings
    monkeypatch.setattr(crewdb, "_settings", lambda conn: (seen.append("x"), real(conn))[1])
    monkeypatch.setattr(crewdb, "_migrate", lambda *a: seen.append("migrate"))
    monkeypatch.setattr(crewdb, "_create", lambda *a: seen.append("create"))
    for reader in READERS.values():
        reader()
    assert seen == []


# ─── refused: older, empty; none is not made ─────────────────────────────────


@pytest.mark.parametrize("name", sorted(READERS))
def test_an_older_database_is_refused_and_left_as_it_was_constructed(make: Any, name: str) -> None:
    env = _old(make)
    before = _state(env.db())
    with pytest.raises(crewdb.CrewDbError) as caught:
        READERS[name]()
    words = str(caught.value)
    assert "older version (10" in words and "battlehoned crew sync" in words
    assert _state(env.db()) == before
    assert not env.db().with_name(env.db().name + ".before-schema-10").exists()
    conn = sqlite3.connect(env.db())
    try:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == 10
    finally:
        conn.close()


@pytest.mark.parametrize("name", sorted(READERS))
def test_an_empty_database_is_refused_and_left_empty_constructed(make: Any, name: str) -> None:
    env = _empty(make)
    before = _state(env.db())
    with pytest.raises(crewdb.CrewDbError) as caught:
        READERS[name]()
    assert "is empty" in str(caught.value) and "battlehoned crew sync" in str(caught.value)
    assert _state(env.db()) == before
    assert env.db().read_bytes() == b""


@pytest.mark.parametrize("name", sorted(READERS))
def test_no_database_is_not_made_by_a_reader_constructed(make: Any, name: str) -> None:
    env: Env = make(_book())
    assert not env.db().exists()
    READERS[name]()
    assert not env.db().exists()
    assert not env.db().parent.exists()


# ─── char pvp ────────────────────────────────────────────────────────────────


def test_char_pvp_on_an_older_database_asks_for_a_sync_and_changes_nothing_cross_capture(
    make: Any,
) -> None:
    env = charpvp._built(make)
    _as_schema_10(env)
    before = _state(env.db())
    report = charpvp._json(env)
    assert report["database"] == "unreadable" and report["matches"] == []
    assert "battlehoned crew sync" in report["database_words"]
    text = charpvp._run(env)
    assert text.exit_code == 0, text.output
    assert "battlehoned crew sync" in text.output
    assert _state(env.db()) == before


def test_char_pvp_on_an_empty_database_asks_for_a_sync_cross_capture(make: Any) -> None:
    env: Env = make(None)
    charpvp._schema5(env)
    path = env.db()
    path.parent.mkdir(parents=True, mode=0o700)
    path.write_bytes(b"")
    before = _state(path)
    report = charpvp._json(env)
    assert report["database"] == "unreadable"
    assert "is empty" in report["database_words"]
    assert "battlehoned crew sync" in report["database_words"]
    assert _state(path) == before


def test_char_pvp_without_a_database_asks_for_a_sync_cross_capture(make: Any) -> None:
    env: Env = make(None)
    charpvp._schema5(env)
    report = charpvp._json(env)
    assert report["database"] == "none"
    assert "battlehoned crew sync" in report["database_words"]
    assert not env.db().exists()


# ─── writers are unchanged ───────────────────────────────────────────────────


def test_a_sync_still_brings_an_older_database_up_to_date_constructed(make: Any) -> None:
    env = _old(make)
    with pytest.raises(crewdb.CrewDbError):
        crewdb.matches(FLAVOR, ACCOUNT)
    env.sync()
    copy = env.db().with_name(env.db().name + ".before-schema-10")
    assert copy.exists()
    conn = sqlite3.connect(env.db())
    try:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == crewdb.SCHEMA
    finally:
        conn.close()
    (m,) = crewdb.matches(FLAVOR, ACCOUNT)
    assert m.won is True


def test_a_sync_still_fills_an_empty_database_constructed(make: Any) -> None:
    env = _empty(make)
    assert env.sync().state == "synced"
    assert {r.key for r in crewdb.read(FLAVOR, ACCOUNT)} == {KEY_A, KEY_B}


def test_the_writer_open_still_migrates_constructed(make: Any) -> None:
    env = _old(make)
    conn = crewdb._open(env.db(), create=False)
    assert conn is not None
    try:
        assert conn.execute("PRAGMA user_version").fetchone()[0] == crewdb.SCHEMA
    finally:
        conn.close()
    assert env.db().with_name(env.db().name + ".before-schema-10").exists()


# ─── review fixes (security review, 2026-12-14) ──────────────────────────────


def _as_wal(env: Env) -> None:
    """The database switched to WAL by another program, then closed (which
    removes its `-wal` and `-shm`)."""
    conn = sqlite3.connect(env.db(), isolation_level=None)
    try:
        assert conn.execute("PRAGMA journal_mode = WAL").fetchone()[0] == "wal"
    finally:
        conn.close()


@pytest.mark.parametrize("name", sorted(READERS))
def test_a_wal_database_is_refused_and_nothing_is_left_beside_it_constructed(
    make: Any, name: str
) -> None:
    env: Env = make(_book())
    env.sync()
    _as_wal(env)
    before = _state(env.db())
    assert not [n for n in before[2] if n.endswith(("-wal", "-shm"))]
    with pytest.raises(crewdb.CrewDbError) as caught:
        READERS[name]()
    words = str(caught.value)
    assert (
        "journal mode this battlehoned does not read" in words and "battlehoned crew sync" in words
    )
    assert _state(env.db()) == before


def _with_hot_journal(env: Env, scratch: Path) -> None:
    """A crashed writer's journal beside the database: a copy is changed in
    a transaction large enough to spill to the file, and the copy and its
    journal are taken while it is still open."""
    copy = scratch / "copy.sqlite"
    copy.write_bytes(env.db().read_bytes())
    conn = sqlite3.connect(copy, isolation_level=None)
    try:
        conn.execute("PRAGMA cache_size = 1")
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("CREATE TABLE filler (x BLOB)")
        for _ in range(64):
            conn.execute("INSERT INTO filler VALUES (zeroblob(4000))")
        conn.execute("UPDATE players SET met = met + 1")
        journal = copy.with_name(copy.name + "-journal").read_bytes()
        data = copy.read_bytes()
    finally:
        conn.close()
    assert journal
    env.db().write_bytes(data)
    env.db().with_name(env.db().name + "-journal").write_bytes(journal)


def test_a_hot_journal_asks_for_a_sync_and_changes_nothing_constructed(
    make: Any, tmp_path: Path
) -> None:
    env: Env = make(_book())
    env.sync()
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    _with_hot_journal(env, scratch)
    before = _state(env.db())
    journal = env.db().with_name(env.db().name + "-journal")
    journal_before = journal.read_bytes()
    with pytest.raises(crewdb.CrewDbError) as caught:
        crewdb.read(FLAVOR, ACCOUNT)
    words = str(caught.value)
    assert "cannot be read now" in words and "battlehoned crew sync" in words
    assert "is not a crew database" not in words
    assert _state(env.db()) == before
    assert journal.read_bytes() == journal_before
    # A sync, a writer, rolls the journal back and reads it again.
    env.sync()
    assert {r.key for r in crewdb.read(FLAVOR, ACCOUNT)} == {KEY_A, KEY_B}


# ─── review fix (code review, 2026-12-14): the book off ──────────────────────

BOOK_OFF: dict[str, Callable[[], bytes | None]] = {
    "off": lambda: book({KEY_A: player(), KEY_B: player()}, on=False),
    "not_turned_on": lambda: None,
}


def _version(env: Env) -> int:
    conn = sqlite3.connect(env.db())
    try:
        return int(conn.execute("PRAGMA user_version").fetchone()[0])
    finally:
        conn.close()


def _old_book_off(make: Any, off: str) -> Env:
    env = _old(make)
    env.save(BOOK_OFF[off]())
    return env


def _migrated(env: Env) -> None:
    assert _version(env) == crewdb.SCHEMA
    assert env.db().with_name(env.db().name + ".before-schema-10").exists()


@pytest.mark.parametrize("off", sorted(BOOK_OFF))
def test_crew_list_with_the_book_off_brings_an_older_database_up_to_date_constructed(
    make: Any, off: str
) -> None:
    env = _old_book_off(make, off)
    done = env.run("crew", "list")
    assert done.exit_code == 0, done.output
    _migrated(env)
    assert KEY_A in done.stdout
    shown = env.run("crew", "show", KEY_A)
    assert shown.exit_code == 0, shown.output


@pytest.mark.parametrize("off", sorted(BOOK_OFF))
def test_crew_sync_with_the_book_off_brings_an_older_database_up_to_date_constructed(
    make: Any, off: str
) -> None:
    env = _old_book_off(make, off)
    done = env.run("crew", "sync")
    assert done.exit_code == 0, done.output
    _migrated(env)
    assert {r.key for r in crewdb.read(FLAVOR, ACCOUNT)} == {KEY_A, KEY_B}


@pytest.mark.parametrize("off", sorted(BOOK_OFF))
def test_scan_log_with_the_book_off_brings_an_older_database_up_to_date_constructed(
    make: Any, owner: Any, off: str
) -> None:
    env = _old_book_off(make, off)
    world._write_log(env, world._fight())
    done = world._scan(env)
    assert done.exit_code == 0, done.output
    _migrated(env)
    assert len(crewdb.world_encounters(FLAVOR, ACCOUNT)) == 1


# ─── a writer brings an older database up to date (constructed) ──────────────

WRITERS = {
    "forget": ("crew", "forget", KEY_B, "--yes"),
    "rate": ("crew", "rate", KEY_B, "bad", "--yes"),
    "note": ("crew", "note", KEY_B, "owes me a kill", "--yes"),
}


@pytest.mark.parametrize("name", sorted(WRITERS))
def test_forget_rate_and_note_bring_an_older_database_up_to_date_constructed(
    make: Any, name: str
) -> None:
    env = _old(make)
    assert _version(env) == 10
    done = env.run(*WRITERS[name])
    assert done.exit_code == 0, done.output
    assert "older version" not in done.output
    _migrated(env)


def test_a_database_emptied_in_place_reads_as_nothing_kept_constructed(make: Any) -> None:
    """What `_wipe` leaves (a header, no tables, application_id and
    user_version 0) is a forget of everyone, not an unsynced file."""
    env: Env = make(_book())
    assert env.sync().state == "synced"
    conn = sqlite3.connect(env.db(), isolation_level=None)
    try:
        crewdb._wipe(conn, env.db())
    finally:
        conn.close()
    assert env.db().stat().st_size > 0
    assert crewdb.read(FLAVOR, ACCOUNT) == []
    assert crewdb.holds(FLAVOR, ACCOUNT) == []


def test_a_locked_database_says_to_try_again_in_a_moment_constructed(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env: Env = make(_book())
    assert env.sync().state == "synced"
    monkeypatch.setattr(crewdb, "LOCK_WAIT_SECONDS", 0.05)
    holder = sqlite3.connect(env.db(), isolation_level=None)
    try:
        holder.execute("BEGIN EXCLUSIVE")
        with pytest.raises(crewdb.CrewDbError) as caught:
            crewdb.read(FLAVOR, ACCOUNT)
        words = str(caught.value)
        assert "locked" in words and "try again in a moment" in words
        assert "run battlehoned crew sync" not in words
        done = env.run("crew", "show", KEY_A)
        assert "try again in a moment" in done.output
        assert "run battlehoned crew sync" not in done.output
    finally:
        holder.close()

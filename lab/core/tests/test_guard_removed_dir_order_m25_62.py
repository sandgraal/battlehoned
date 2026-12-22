"""Graders for the order rules M25-62 added to `guard` beyond M25-62T's graders.

Written by an independent session (ADR-0013: the session that wrote
`guard.py` does not write its graders) from docs/LAB_PLAN.md §6.10 as amended
2026-12-14 ("Removing an emptied folder") and the coordinator's statement of
the behaviour, not from the implementation. The rules graded here:

- "a transaction never writes into a folder it removed or at its name, and
  never makes a folder at the name of a file it changed (each refused with
  `GuardError`, nothing journaled), so that order always holds" (the order
  being: a rollback puts files back, then removed folders outer first, then
  removes the folders it created; `undo()` puts removed folders back before
  the files);
- a refusal "comes before anything is journaled and leaves the transaction
  usable";
- "`undo()` of that undo removes those folders again with `remove_dir`'s
  rules, strictly ..., never best-effort as other created folders are"; a
  folder of the original record's `removed_dirs` that is already absent is
  skipped.

Each refusal is checked for its type (`GuardError`, not `ClientRunningError`),
for leaving the open journal record without the refused path, and for a
positive control in the same transaction that commits. These are live tests:
M25-62 is implemented on the branch they land on.

Everything is constructed: the synthetic install, fixtures and helpers are
`test_guard.py`'s (loaded, not copied, as the other guard grader files do),
and the process table is injected. No test needs or touches a real install.
"""

from __future__ import annotations

import importlib.util
import json
import os
import sys
import types
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from battlehoned.snapshot import SnapshotStore


def _load_m10_11t_graders() -> types.ModuleType:
    """`test_guard.py` as a module of its own, for its synthetic install,
    fixtures and helpers."""
    path = Path(__file__).resolve().parent / "test_guard.py"
    spec = importlib.util.spec_from_file_location("_m25_62_order_base_graders", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


G = _load_m10_11t_graders()

_user_data_redirected = G._user_data_redirected
_real_process_table_is_never_listed = G._real_process_table_is_never_listed
guard = G.guard
world = G.world
install_root = G.install_root
flavor = G.flavor
store = G.store
idle = G.idle

Flavor = G.Flavor
content = G.content
strict_state = G.strict_state
record_for = G.record_for

# The removed folder, and a name inside it, under WTF/ (allowlisted).
GONE = "WTF/Gone"
INSIDE = f"{GONE}/inside.txt"
# An existing file the transactions delete, and a name under it.
DELETED = "WTF/Deleted.txt"
DELETED_DATA = b"constructed: a file the transaction deletes\n"
UNDER_DELETED = f"{DELETED}/x.txt"

PAYLOAD = b"constructed: refused payload\n"


class _BoomError(Exception):
    """Raised inside a transaction so that it rolls back."""


# ─── helpers ─────────────────────────────────────────────────────────────────


def _empty(flavor: Flavor, rel: str) -> Path:
    path = flavor.path / rel
    path.mkdir(parents=True, exist_ok=False)
    return path


def _open_records(store: SnapshotStore) -> list[dict[str, Any]]:
    out = []
    for file in sorted((store.path / "journal").glob("*.json")):
        raw = json.loads(file.read_bytes())
        if isinstance(raw, dict) and raw.get("state") == "open":
            out.append(raw)
    return out


def _journaled_names(raw: dict[str, Any]) -> set[str]:
    """Every file or created folder an open record names (its removals aside)."""
    names = {item["path"] for item in raw.get("paths") or []}
    names |= set(raw.get("created_dirs") or [])
    return names


def _same_name(flavor: Flavor, a: str, b: str) -> bool:
    """Whether `a` and `b` are one name on this volume (probed with a file)."""
    probe = flavor.path / a
    probe.parent.mkdir(parents=True, exist_ok=True)
    probe.write_bytes(b"")
    try:
        return (flavor.path / b).exists()
    finally:
        probe.unlink()


def _assert_refused(
    exc: BaseException, guard: Any, store: SnapshotStore, refused: str, tx: Any
) -> None:
    """A `GuardError`, not a client refusal, and nothing journaled for it."""
    assert isinstance(exc, guard.GuardError), f"{type(exc).__name__}: {exc}"
    assert not isinstance(exc, guard.ClientRunningError), f"not a client refusal: {exc}"
    open_records = _open_records(store)
    assert len(open_records) == 1, f"one open record during the transaction: {open_records!r}"
    named = _journaled_names(open_records[0])
    assert refused not in named, f"the refused {refused!r} is not journaled: {named}"
    assert all(item.path != refused for item in tx.plan), "nor planned"


# ─── (a) a write at the name of a folder the transaction removed ─────────────

NFC_NAME = unicodedata.normalize("NFC", "WTF/Café")
NFD_NAME = unicodedata.normalize("NFD", "WTF/Café")

AT_THE_NAME = (
    ("exact", GONE, GONE),
    ("case-variant", GONE, "WTF/gone"),
    ("unicode-variant", NFC_NAME, NFD_NAME),
)


@pytest.mark.parametrize(
    ("removed", "written"),
    [pytest.param(r, w, id=f"constructed-{name}") for name, r, w in AT_THE_NAME],
)
def test_constructed_a_write_at_a_removed_folders_name_is_refused_and_undo_puts_it_back(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    removed: str,
    written: str,
) -> None:
    if written != removed and not _same_name(flavor, removed, written):
        pytest.skip(f"this volume treats {written!r} and {removed!r} as two names")
    _empty(flavor, removed)
    before = content(world)

    with guard.transaction(flavor, label="at the name", store=store.path) as tx:
        tx.remove_dir(removed)
        with pytest.raises(Exception) as caught:
            tx.write(written, PAYLOAD)
        _assert_refused(caught.value, guard, store, written, tx)
        assert not os.path.lexists(flavor.path / removed), "nothing written at the name"
        tx.write(G.CONFIG, G.NEW_CONFIG)  # positive control: the transaction is usable

    record = record_for(guard, store, "at the name")
    assert record.state == "committed"
    assert tuple(record.removed_dirs) == (removed,)
    assert {p.path for p in record.paths} == {G.CONFIG}, "only the control is journaled"
    assert not os.path.lexists(flavor.path / removed)
    assert (flavor.path / G.CONFIG).read_bytes() == G.NEW_CONFIG

    guard.undo(store=store.path, expected_id=record.id)
    path = flavor.path / removed
    assert path.is_dir() and not path.is_symlink(), "undo puts the folder back"
    assert content(world) == before, "and the tree is as it was"


# ─── (b) a write under a folder the transaction removed ──────────────────────


@pytest.mark.parametrize(
    ("removed", "written"),
    [
        pytest.param(GONE, INSIDE, id="constructed-inside"),
        pytest.param(GONE, f"{GONE}/Sub/deeper.txt", id="constructed-deeper"),
        pytest.param(GONE, "WTF/gone/inside.txt", id="constructed-case-variant-parent"),
    ],
)
def test_constructed_a_write_under_a_removed_folder_is_refused_and_undo_puts_it_back(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    removed: str,
    written: str,
) -> None:
    parent = written.rsplit("/", 1)[0].split("/Sub")[0]
    if parent != removed and not _same_name(flavor, removed, parent):
        pytest.skip(f"this volume treats {parent!r} and {removed!r} as two names")
    _empty(flavor, removed)
    before = content(world)

    with guard.transaction(flavor, label="under it", store=store.path) as tx:
        tx.remove_dir(removed)
        with pytest.raises(Exception) as caught:
            tx.write(written, PAYLOAD)
        _assert_refused(caught.value, guard, store, written, tx)
        assert not os.path.lexists(flavor.path / removed), "the folder is not made again"
        tx.write(G.CONFIG, G.NEW_CONFIG)

    record = record_for(guard, store, "under it")
    assert record.state == "committed"
    assert tuple(record.removed_dirs) == (removed,)
    assert {p.path for p in record.paths} == {G.CONFIG}
    assert tuple(record.created_dirs) == (), "no folder made under the removed one"

    guard.undo(store=store.path, expected_id=record.id)
    assert (flavor.path / removed).is_dir()
    assert content(world) == before


# ─── (c) a folder at the name of a file the transaction changed ──────────────

FILE_CHANGES = (
    pytest.param("delete-existing", id="constructed-deleted-existing-file"),
    pytest.param("write-then-delete-new", id="constructed-new-file-written-then-deleted"),
)


def _change_the_file(flavor: Flavor, tx: Any, how: str) -> None:
    if how == "delete-existing":
        tx.delete(DELETED)
    else:
        tx.write(DELETED, PAYLOAD)
        tx.delete(DELETED)


def _arrange_file(flavor: Flavor, how: str) -> None:
    if how == "delete-existing":
        G._put(flavor.path, {DELETED: DELETED_DATA})


@pytest.mark.parametrize("how", FILE_CHANGES)
def test_constructed_a_write_under_a_changed_files_name_is_refused_and_rollback_is_clean(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, how: str
) -> None:
    _arrange_file(flavor, how)
    before = content(world)

    with (
        pytest.raises(_BoomError),
        guard.transaction(flavor, label="file then folder", store=store.path) as tx,
    ):
        _change_the_file(flavor, tx, how)
        with pytest.raises(Exception) as caught:
            tx.write(UNDER_DELETED, PAYLOAD)
        _assert_refused(caught.value, guard, store, UNDER_DELETED, tx)
        open_raw = _open_records(store)[0]
        assert not (set(open_raw.get("created_dirs") or []) & {DELETED}), (
            "no folder at the file's name is journaled"
        )
        assert not (flavor.path / DELETED).is_dir(), "no folder made at the file's name"
        tx.write(G.CONFIG, G.NEW_CONFIG)  # still usable
        raise _BoomError

    record = record_for(guard, store, "file then folder")
    assert record.state == "rolled_back", record.state
    assert record.rolled_back is True
    assert content(world) == before, "the disk is as it was"


@pytest.mark.parametrize("how", FILE_CHANGES)
def test_constructed_a_write_under_a_changed_files_name_is_refused_and_undo_is_clean(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, how: str
) -> None:
    _arrange_file(flavor, how)
    before = content(world)

    with guard.transaction(flavor, label="file then folder", store=store.path) as tx:
        _change_the_file(flavor, tx, how)
        with pytest.raises(Exception) as caught:
            tx.write(UNDER_DELETED, PAYLOAD)
        _assert_refused(caught.value, guard, store, UNDER_DELETED, tx)
        tx.write(G.CONFIG, G.NEW_CONFIG)

    record = record_for(guard, store, "file then folder")
    assert record.state == "committed"
    assert tuple(record.created_dirs) == ()
    assert not os.path.lexists(flavor.path / DELETED)

    guard.undo(store=store.path, expected_id=record.id)
    assert content(world) == before


@pytest.mark.parametrize("how", FILE_CHANGES)
def test_constructed_a_write_under_a_changed_files_name_is_refused_in_a_dry_run(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, how: str
) -> None:
    _arrange_file(flavor, how)
    with guard.transaction(flavor, label="setup", store=store.path) as tx:
        tx.write(G.TOC, G.ALLOWLISTED_FILES[G.TOC] + b"## setup\n")
    records = guard.history(store=store.path)
    before = strict_state(world)

    with guard.transaction(flavor, label="dry", store=store.path, dry_run=True) as tx:
        _change_the_file(flavor, tx, how)
        with pytest.raises(Exception) as caught:
            tx.write(UNDER_DELETED, PAYLOAD)
        assert isinstance(caught.value, guard.GuardError), f"{type(caught.value).__name__}"
        assert not isinstance(caught.value, guard.ClientRunningError)
        assert all(item.path != UNDER_DELETED for item in tx.plan), "not planned"
        tx.write(G.CONFIG, G.NEW_CONFIG)  # still usable
        assert any(item.path == G.CONFIG for item in tx.plan)

    assert strict_state(world) == before, "a dry run changes nothing"
    assert guard.history(store=store.path) == records, "and records nothing"


def test_constructed_a_write_under_a_removed_folder_is_refused_in_a_dry_run(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    _empty(flavor, GONE)
    before = strict_state(world)
    with guard.transaction(flavor, label="dry", store=store.path, dry_run=True) as tx:
        tx.remove_dir(GONE)
        for rel in (GONE, INSIDE):
            with pytest.raises(Exception) as caught:
                tx.write(rel, PAYLOAD)
            assert isinstance(caught.value, guard.GuardError), f"{type(caught.value).__name__}"
            assert not isinstance(caught.value, guard.ClientRunningError)
        assert tx.removed_dirs == (GONE,)
        assert all(item.path not in (GONE, INSIDE) for item in tx.plan)
    assert strict_state(world) == before


def test_constructed_positive_control_a_write_beside_a_deleted_file_is_allowed(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """Same shape, another name: the refusal is about the name, not the order."""
    G._put(flavor.path, {DELETED: DELETED_DATA})
    before = content(world)
    beside = "WTF/Beside/x.txt"
    with guard.transaction(flavor, label="beside", store=store.path) as tx:
        tx.delete(DELETED)
        tx.write(beside, PAYLOAD)
    assert (flavor.path / beside).read_bytes() == PAYLOAD
    guard.undo(store=store.path)
    assert content(world) == before


# ─── (d) a new folder written, emptied and removed in one transaction ────────

NEW_TREES = (
    pytest.param(("WTF/NewX",), ("WTF/NewX/a.txt",), id="constructed-one-level"),
    pytest.param(
        ("WTF/NewX/Inner", "WTF/NewX"),
        ("WTF/NewX/Inner/a.txt", "WTF/NewX/b.txt"),
        id="constructed-two-levels",
    ),
)


def _make_and_unmake(tx: Any, dirs: tuple[str, ...], files: tuple[str, ...]) -> None:
    for rel in files:
        tx.write(rel, PAYLOAD)
    for rel in files:
        tx.delete(rel)
    for rel in dirs:  # inner first
        tx.remove_dir(rel)


@pytest.mark.parametrize(("dirs", "files"), NEW_TREES)
def test_constructed_a_new_folder_written_emptied_and_removed_rolls_back_cleanly(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    dirs: tuple[str, ...],
    files: tuple[str, ...],
) -> None:
    assert not os.path.lexists(flavor.path / dirs[-1]), "arranged: the folder is new"
    before = content(world)

    with (
        pytest.raises(_BoomError),
        guard.transaction(flavor, label="new and gone", store=store.path) as tx,
    ):
        _make_and_unmake(tx, dirs, files)
        assert not os.path.lexists(flavor.path / dirs[-1])
        raise _BoomError

    record = record_for(guard, store, "new and gone")
    assert record.state == "rolled_back", record.state
    assert record.rolled_back is True
    assert content(world) == before, "the pre-change tree"


@pytest.mark.parametrize(("dirs", "files"), NEW_TREES)
def test_constructed_a_new_folder_written_emptied_and_removed_is_undone_cleanly(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    dirs: tuple[str, ...],
    files: tuple[str, ...],
) -> None:
    before = content(world)

    with guard.transaction(flavor, label="new and gone", store=store.path) as tx:
        _make_and_unmake(tx, dirs, files)

    record = record_for(guard, store, "new and gone")
    assert record.state == "committed"
    assert content(world) == before, "made and unmade: the tree reads as before"

    guard.undo(store=store.path, expected_id=record.id)
    assert content(world) == before, "undo gives the pre-change tree"
    undo_record = guard.history(store=store.path)[-1]
    assert undo_record.undoes == record.id
    assert undo_record.state == "committed"


# ─── (e) undo of an undo re-removes the original removals, strictly ──────────

FIRST = "WTF/GoneA"
SECOND = "Interface/AddOns/GoneB"


def _remove_both_and_undo(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore
) -> tuple[Any, dict[str, Any]]:
    _empty(flavor, FIRST)
    _empty(flavor, SECOND)
    with guard.transaction(flavor, label="remove both", store=store.path) as tx:
        tx.remove_dir(FIRST)
        tx.remove_dir(SECOND)
    removed_tree = content(world)
    guard.undo(store=store.path)
    assert (flavor.path / FIRST).is_dir() and (flavor.path / SECOND).is_dir(), (
        "positive control: undo put both back"
    )
    return guard.history(store=store.path)[-1], removed_tree


def test_constructed_undo_of_an_undo_re_removes_and_skips_one_already_absent(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    undo_record, removed_tree = _remove_both_and_undo(guard, world, flavor, store)
    (flavor.path / FIRST).rmdir()  # the player removed it by hand

    guard.undo(store=store.path, expected_id=undo_record.id)

    assert not os.path.lexists(flavor.path / SECOND), "the one still there is removed again"
    assert not os.path.lexists(flavor.path / FIRST), "the absent one is skipped, not made"
    assert content(world) == removed_tree
    redo = guard.history(store=store.path)[-1]
    assert redo.undoes == undo_record.id
    assert redo.state == "committed"


def test_constructed_undo_of_an_undo_removes_both_when_both_are_there(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    undo_record, removed_tree = _remove_both_and_undo(guard, world, flavor, store)
    guard.undo(store=store.path, expected_id=undo_record.id)
    assert content(world) == removed_tree


def test_constructed_undo_of_an_undo_is_strict_even_beside_an_absent_folder(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """Skipping an absent folder does not make the redo best-effort: a folder
    the game has written into refuses it, and nothing is removed."""
    undo_record, _ = _remove_both_and_undo(guard, world, flavor, store)
    (flavor.path / FIRST).rmdir()
    saved = flavor.path / SECOND / "saved.lua"
    saved.write_bytes(b"-- the game saved this\n")
    before = content(world)
    records = len(guard.history(store=store.path))

    with pytest.raises(guard.GuardError) as caught:
        guard.undo(store=store.path, expected_id=undo_record.id)

    assert not isinstance(caught.value, guard.ClientRunningError)
    assert SECOND in str(caught.value), f"the refusal names the folder: {caught.value}"
    assert saved.read_bytes() == b"-- the game saved this\n"
    assert content(world) == before, "nothing removed"
    after = guard.history(store=store.path)
    assert all(r.state != "committed" for r in after[records:]), (
        f"no committed redo: {[(r.label, r.state) for r in after[records:]]}"
    )


def test_constructed_undo_of_an_undo_never_removes_a_folder_the_original_did_not(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """Only the original record's removed folders are re-removed: an empty
    folder beside them that the game made stays."""
    undo_record, _ = _remove_both_and_undo(guard, world, flavor, store)
    bystander = _empty(flavor, "WTF/Bystander")
    guard.undo(store=store.path, expected_id=undo_record.id)
    assert bystander.is_dir()
    assert not os.path.lexists(flavor.path / FIRST)
    assert not os.path.lexists(flavor.path / SECOND)


# ─── a dry run agrees with the real run (M25-62 at 8fdf5434) ─────────────────
#
# §6.10: "In a dry run, files the transaction plans to delete and folders it
# plans to remove count as gone"; the folders its planned writes would make
# count as there. Each case runs both ways with the same outcome; a dry run
# changes nothing on disk and records nothing.

RUNS = (
    pytest.param(True, id="constructed-dry-run"),
    pytest.param(False, id="constructed-real-run"),
)


def _refused_naming(exc: BaseException, guard: Any, rel: str) -> None:
    assert isinstance(exc, guard.GuardError), f"{type(exc).__name__}: {exc}"
    assert not isinstance(exc, guard.ClientRunningError), f"not a client refusal: {exc}"
    assert rel in str(exc), f"the refusal names {rel!r}: {exc}"


def _settle(
    guard: Any,
    world: Path,
    store: SnapshotStore,
    dry_run: bool,
    label: str,
    before_strict: dict[str, Any],
    records: list[Any],
) -> Any:
    """In a dry run: nothing changed, nothing recorded. Otherwise: the record."""
    if dry_run:
        assert strict_state(world) == before_strict, "a dry run changes nothing"
        assert list(guard.history(store=store.path)) == records, "and records nothing"
        return None
    record = record_for(guard, store, label)
    assert record.state == "committed"
    return record


def _seed_history(guard: Any, flavor: Flavor, store: SnapshotStore) -> list[Any]:
    with guard.transaction(flavor, label="setup", store=store.path) as tx:
        tx.write(G.CONFIG, G.NEW_CONFIG)
    return list(guard.history(store=store.path))


@pytest.mark.parametrize("dry_run", RUNS)
def test_constructed_a_folder_a_planned_write_makes_is_removed_once_emptied(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, dry_run: bool
) -> None:
    """D absent: write D/f, delete D/f, remove_dir(D) succeeds."""
    folder, file = "WTF/Planned", "WTF/Planned/f.txt"
    records = _seed_history(guard, flavor, store)
    before, before_strict = content(world), strict_state(world)

    with guard.transaction(flavor, label="planned", store=store.path, dry_run=dry_run) as tx:
        tx.write(file, PAYLOAD)
        tx.delete(file)
        tx.remove_dir(folder)
        assert tx.removed_dirs == (folder,)

    record = _settle(guard, world, store, dry_run, "planned", before_strict, records)
    assert not os.path.lexists(flavor.path / folder)
    if record is not None:
        assert tuple(record.removed_dirs) == (folder,)
        assert content(world) == before


@pytest.mark.parametrize("dry_run", RUNS)
def test_constructed_a_planned_subfolder_keeps_its_parent_until_it_is_removed(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, dry_run: bool
) -> None:
    """A exists empty: write A/B/f, delete it; remove_dir(A) is refused (B is
    there), then remove_dir(A/B) and remove_dir(A) succeed."""
    outer, inner, file = "WTF/Outer", "WTF/Outer/Inner", "WTF/Outer/Inner/f.txt"
    _empty(flavor, outer)
    records = _seed_history(guard, flavor, store)
    before_strict = strict_state(world)

    with guard.transaction(flavor, label="nested", store=store.path, dry_run=dry_run) as tx:
        tx.write(file, PAYLOAD)
        tx.delete(file)
        with pytest.raises(Exception) as caught:
            tx.remove_dir(outer)
        _refused_naming(caught.value, guard, outer)
        assert tx.removed_dirs == ()
        tx.remove_dir(inner)
        tx.remove_dir(outer)
        assert tx.removed_dirs == (inner, outer)

    record = _settle(guard, world, store, dry_run, "nested", before_strict, records)
    if dry_run:
        assert (flavor.path / outer).is_dir(), "a dry run removes nothing"
    else:
        assert not os.path.lexists(flavor.path / outer)
        assert tuple(record.removed_dirs) == (inner, outer)


@pytest.mark.parametrize("dry_run", RUNS)
def test_constructed_a_folder_a_planned_write_fills_is_refused_as_not_empty(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, dry_run: bool
) -> None:
    """D absent: write D/f only; remove_dir(D) is refused, the file stays."""
    folder, file = "WTF/Filled", "WTF/Filled/f.txt"
    records = _seed_history(guard, flavor, store)
    before_strict = strict_state(world)

    with guard.transaction(flavor, label="filled", store=store.path, dry_run=dry_run) as tx:
        tx.write(file, PAYLOAD)
        with pytest.raises(Exception) as caught:
            tx.remove_dir(folder)
        _refused_naming(caught.value, guard, folder)
        assert tx.removed_dirs == ()
        assert any(item.path == file for item in tx.plan), "the write stays planned"

    record = _settle(guard, world, store, dry_run, "filled", before_strict, records)
    if record is not None:
        assert (flavor.path / file).read_bytes() == PAYLOAD
        assert tuple(record.removed_dirs) == ()


@pytest.mark.parametrize("dry_run", RUNS)
def test_constructed_an_absent_folder_nobody_wrote_under_is_refused(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, dry_run: bool
) -> None:
    missing = "WTF/NeverThere"
    _empty(flavor, GONE)  # positive control in the same transaction
    records = _seed_history(guard, flavor, store)
    before_strict = strict_state(world)

    with guard.transaction(flavor, label="absent", store=store.path, dry_run=dry_run) as tx:
        with pytest.raises(Exception) as caught:
            tx.remove_dir(missing)
        _refused_naming(caught.value, guard, missing)
        assert tx.removed_dirs == ()
        tx.remove_dir(GONE)
        assert tx.removed_dirs == (GONE,)

    record = _settle(guard, world, store, dry_run, "absent", before_strict, records)
    assert not os.path.lexists(flavor.path / missing), "never created"
    if record is not None:
        assert tuple(record.removed_dirs) == (GONE,)
        assert not os.path.lexists(flavor.path / GONE)

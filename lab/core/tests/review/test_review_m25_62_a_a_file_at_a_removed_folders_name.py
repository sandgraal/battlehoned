# Probe from review of m25/62-guard-remove-emptied; reproduces a file and a removed folder at one name in one transaction leaving an un-undoable record or a false rollback_incomplete
"""Constructed: test_guard.py's synthetic install in `tmp_path`, process
table injected; nothing touches a real install.

`_apply` refuses a write *into* a folder the transaction removed, and the
rollback and undo orders (§6.10 as amended by M25-62: rollback puts removed
folders back after the files; undo puts them back before the files) are
argued from that alone. A file *at the name* of a removed folder breaks
both orders:

- remove_dir(D), then write(D): the commit succeeds, and `undo()` of it is
  refused (it puts the folder back first, then cannot write the file over
  it), so the newest record cannot be undone and blocks every older undo.
- delete(D) of a file, write(D/f), delete(D/f), remove_dir(D): the rollback
  leaves the disk as it was but records `rollback_incomplete` (it puts the
  file back, then tries to put the folder back over it); committed, its
  `undo()` is refused the same way.

Either the gate refuses such a sequence before anything is journaled, or
it undoes it; the positive controls are the same shapes with two names.
"""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import test_guard_remove_dir_m25_62 as graders

_user_data_redirected = graders._user_data_redirected
_real_process_table_is_never_listed = graders._real_process_table_is_never_listed
guard = graders.guard
world = graders.world
install_root = graders.install_root
flavor = graders.flavor
store = graders.store
idle = graders.idle
content = graders.content
record_for = graders.record_for

D = "WTF/Gone"
OTHER = "WTF/Other"


class _BoomError(Exception):
    pass


def test_constructed_positive_control_a_file_beside_a_removed_folder_is_undone(
    guard: Any, world: Path, flavor: Any, store: Any, idle: None
) -> None:
    (flavor.path / D).mkdir()
    before = content(world)
    with guard.transaction(flavor, label="t", store=store.path) as tx:
        tx.remove_dir(D)
        tx.write(OTHER, b"now a file")
    guard.undo(store=store.path, expected_id=record_for(guard, store, "t").id)
    assert content(world) == before


def test_constructed_a_file_written_at_a_removed_folders_name_is_undone_or_refused(
    guard: Any, world: Path, flavor: Any, store: Any, idle: None
) -> None:
    (flavor.path / D).mkdir()
    before = content(world)
    try:
        with guard.transaction(flavor, label="t", store=store.path) as tx:
            tx.remove_dir(D)
            tx.write(D, b"now a file")
    except guard.GuardError:
        assert content(world) == before, "a refused sequence changes nothing"
        return
    guard.undo(store=store.path, expected_id=record_for(guard, store, "t").id)
    assert content(world) == before, "undo brings the folder back"


def test_constructed_positive_control_a_folder_made_and_removed_beside_a_deleted_file_rolls_back(
    guard: Any, world: Path, flavor: Any, store: Any, idle: None
) -> None:
    (flavor.path / D).write_bytes(b"a file")
    before = content(world)
    with pytest.raises(_BoomError), guard.transaction(flavor, label="t", store=store.path) as tx:
        tx.delete(D)
        tx.write(f"{OTHER}/f.txt", b"x")
        tx.delete(f"{OTHER}/f.txt")
        tx.remove_dir(OTHER)
        raise _BoomError
    assert content(world) == before
    assert record_for(guard, store, "t").state == "rolled_back"


def test_constructed_a_folder_made_and_removed_where_a_file_was_deleted_rolls_back_cleanly(
    guard: Any, world: Path, flavor: Any, store: Any, idle: None
) -> None:
    (flavor.path / D).write_bytes(b"a file")
    before = content(world)
    try:
        with (
            pytest.raises(_BoomError),
            guard.transaction(flavor, label="t", store=store.path) as tx,
        ):
            tx.delete(D)
            tx.write(f"{D}/f.txt", b"x")
            tx.delete(f"{D}/f.txt")
            tx.remove_dir(D)
            raise _BoomError
    except guard.GuardError:
        assert content(world) == before, "a refused sequence changes nothing"
        return
    assert content(world) == before
    record = record_for(guard, store, "t")
    assert record.state == "rolled_back", "the disk is back, so the rollback finished"


def test_constructed_a_folder_made_and_removed_where_a_file_was_deleted_is_undone(
    guard: Any, world: Path, flavor: Any, store: Any, idle: None
) -> None:
    (flavor.path / D).write_bytes(b"a file")
    before = content(world)
    try:
        with guard.transaction(flavor, label="t", store=store.path) as tx:
            tx.delete(D)
            tx.write(f"{D}/f.txt", b"x")
            tx.delete(f"{D}/f.txt")
            tx.remove_dir(D)
    except guard.GuardError:
        assert content(world) == before, "a refused sequence changes nothing"
        return
    after = content(world)
    try:
        guard.undo(store=store.path, expected_id=record_for(guard, store, "t").id)
    except guard.GuardError:
        assert content(world) == after, "a refused undo changes nothing"
        raise
    assert content(world) == before

"""Graders for M25-62: `guard` removes a folder that a change left empty (M25-62T).

Written before M25-62, from the ticket in docs/BACKLOG.md (filed from the
M25-25 code review), docs/LAB_PLAN.md §6.10 (the write gate: client check,
allowlist, the walk that follows no link or junction, snapshot first,
write-ahead journal, rollback, journal-scoped undo, `history()` holding every
journaled path to the write rules) and §6.11 as amended 2026-12-07 (M25-25:
"Removing a folder deletes its files; the empty folder stays, since the gate
deletes files, not folders (folder removal through the gate is a follow-up
ticket)"), ADR-0021 and invariants L1, L2 and L7. Every grader carries one
marker line that M25-62 deletes; nothing else in this file is the
implementer's to change. M25-62 also activates the M25-25 review probe
`review/test_review_m25_25_a_removed_folder_is_left_behind_empty.py` by
deleting its marker, once `addons update` uses the step graded here.

The seam these graders hold `guard` to
--------------------------------------
§6.10 names no folder operation, so the smallest one is pinned here, spelled
the way the gate already spells folders (`created_dirs`, `_remove_dir`):

- `tx.remove_dir(rel_path)` removes the folder at `rel_path` (flavor-relative,
  `/`-separated, like `tx.write` and `tx.delete`). It takes no other
  parameter: no `recursive`, no `force`. The transaction's own public
  methods become exactly `write`, `delete`, `restore` and `remove_dir`
  (test_guard.py's surface grader was widened by M25-62T to accept either
  set; this file pins the new one).
- It removes only a real, empty folder strictly inside an allowlisted
  subtree (`WTF/`, `Interface/AddOns/`, `Fonts/`, loose `Interface/`
  overrides). The allowlist roots themselves are the boundary, not inside
  it, and are refused even when empty (coordinator ruling on the M25-62T
  review). Anything the file rules refuse (outside the allowlist, traversal,
  absolute, at the install or flavor root, under `Data/`, an executable or
  bundle name, a respelled root, a case or Unicode-normalisation variant of
  an existing folder) is refused with `PathNotAllowedError`, as is a link, a
  dangling link, a Windows junction at the name, or a folder reached through
  a linked parent.
- A folder that is not empty (a file, a hidden `.DS_Store`, an empty
  subfolder, a link inside it), a name that is a regular file, and a path
  that is not there are refused with a `GuardError` (not
  `ClientRunningError`) naming the path. Nothing is deleted to make a
  folder empty.
- Every refusal above happens before anything is journaled: it touches
  nothing, journals nothing, and leaves the transaction usable (the
  positive control runs in the same transaction). Once the removal is
  journaled, an `rmdir` the system refuses breaks the transaction, which
  rolls back (coordinator ruling on the review).
- `tx.removed_dirs` is a read-only property: the folders removed so far (in
  a dry run, that would be removed), in order. `tx.plan` stays files only.
- In a dry run, files the transaction plans to delete and folders it plans
  to remove count as gone, so the M25-25 sequence (delete every file, remove
  the inner folder, then the outer one) plans as it runs; any other file in
  the folder refuses as a real run would. A dry run removes nothing and
  writes no record.
- The client check is the transaction's: while the client runs, entering is
  refused and the folder stays; so is `undo()` of a removal.
- The pre-write snapshot is taken as for any transaction; the removal is
  journaled before the folder goes (write-ahead: the open record names it
  when the folder is removed), and the committed record lists it.
  `HistoryRecord.removed_dirs: tuple[str, ...]` holds each removed folder as
  the caller spelled it, in the order removed; `()` for every other record.
  The journal file carries the key `removed_dirs` only when it is not empty
  (as `paths_left` and `paths_refused` are carried), so the format stays 2
  and every record without a removal keeps today's keys
  (`test_guard_snapshot_kind.py` pins them). A removal is not a file change:
  it adds nothing to `paths` and nothing to `created_dirs`.
- `history()` holds `removed_dirs` to `remove_dir`'s rules: a list of
  strings, each a folder strictly inside the allowlist, on a record that
  names its pre-write snapshot. Anything else is a damaged record:
  `history()` raises `GuardError`, and `undo()` creates nothing.
- A rollback puts every removed folder back. `undo()` of the record puts
  back every folder it removed, outer before inner, and the files the same
  record deleted inside them, so the tree reads as it did before; it is
  journaled like any undo, so a second `undo()` takes the folder away again.
- Putting a folder back is a write like any other. On rollback and undo, a
  parent replaced by a link or junction out of the install, or a link or a
  file planted at the removed name, makes the put-back refuse; nothing is
  created outside the install, and a rollback that could not put a folder
  back is `rollback_incomplete`, never `rolled_back`. Redoing the removal
  (undo of the undo) refuses a folder the game has written a file into
  ("not empty") and one whose parent is now a link or junction out of the
  install.

Everything is constructed: the synthetic install, fixtures and helpers are
`test_guard.py`'s (loaded, not copied, as the other guard grader files do),
the empty folders are made in `tmp_path` before each transaction, and the
process table is injected. No test needs or touches a real install.
"""

from __future__ import annotations

import importlib.util
import inspect
import json
import os
import shutil
import subprocess
import sys
import types
import unicodedata
from pathlib import Path
from typing import Any

import pytest

from wowlab_core.snapshot import SnapshotStore


def _load_m10_11t_graders() -> types.ModuleType:
    """`test_guard.py` as a module of its own, for its synthetic install,
    fixtures and helpers."""
    path = Path(__file__).resolve().parent / "test_guard.py"
    spec = importlib.util.spec_from_file_location("_m25_62t_base_graders", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


G = _load_m10_11t_graders()

# The M10-11T fixtures, registered here under their own names: the user data
# directory and the process table are redirected for every test in this file.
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
flavor_key = G.flavor_key
record_for = G.record_for
symlink_or_skip = G.symlink_or_skip
use_probe = G.use_probe

QUESTIE_DB = "Interface/AddOns/QuestieDB"
QUESTIE_DB_FILES = {
    f"{QUESTIE_DB}/QuestieDB.toc": b"## Interface: 0\n## Title: QuestieDB\ndb.lua\n",
    f"{QUESTIE_DB}/db.lua": b"-- constructed\n",
    f"{QUESTIE_DB}/Database/npcs.lua": b"-- constructed npcs\n",
}
QUESTIE_DB_INNER = f"{QUESTIE_DB}/Database"

# The positive control's folder: never under `Interface/AddOns/`, so a case
# that empties that root stays meaningful.
CONTROL = "WTF/Gone"


class _BoomError(Exception):
    """Raised inside a transaction so that it rolls back."""


# ─── helpers ─────────────────────────────────────────────────────────────────


def _empty(flavor: Flavor, rel: str) -> Path:
    path = flavor.path / rel
    path.mkdir(parents=True, exist_ok=False)
    return path


def _changed(before: dict[str, Any], after: dict[str, Any]) -> set[str]:
    return {k for k in before.keys() | after.keys() if before.get(k) != after.get(k)}


def _raw(store: SnapshotStore, record_id: str) -> dict[str, Any]:
    raw = json.loads((store.path / "journal" / f"{record_id}.json").read_bytes())
    assert isinstance(raw, dict)
    return raw


def _assert_refused_not_empty(exc: BaseException, guard: Any, rel: str) -> None:
    assert isinstance(exc, guard.GuardError), f"{type(exc).__name__}: {exc}"
    assert not isinstance(exc, guard.ClientRunningError), f"not a client refusal: {exc}"
    assert rel in str(exc), f"the refusal names the folder {rel!r}: {exc}"


# ─── the step itself ─────────────────────────────────────────────────────────

INSIDE_THE_ALLOWLIST = (
    ("addon-folder", QUESTIE_DB),
    ("folder-inside-an-addon", "Interface/AddOns/Thing/Empty"),
    ("account-folder", "WTF/Account/ACCT/Empty"),
    ("wtf", CONTROL),
    ("fonts", "Fonts/Empty"),
    ("loose-interface-override", "Interface/Icons/Empty"),
)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    "rel", [pytest.param(rel, id=f"constructed-{name}") for name, rel in INSIDE_THE_ALLOWLIST]
)
def test_constructed_an_empty_folder_inside_the_allowlist_is_removed_and_journaled(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, rel: str
) -> None:
    _empty(flavor, rel)
    before = content(world)

    with guard.transaction(flavor, label="remove empty", store=store.path) as tx:
        tx.remove_dir(rel)
        assert tx.removed_dirs == (rel,)

    assert not os.path.lexists(flavor.path / rel), f"{rel} is still there"
    after = content(world)
    assert _changed(before, after) == {flavor_key(rel)}, "only the folder went"
    record = record_for(guard, store, "remove empty")
    assert record.state == "committed"
    assert record.rolled_back is False
    assert record.snapshot_id, "the pre-write snapshot is taken first, as for any change"
    assert store.show(record.snapshot_id) is not None
    assert tuple(record.removed_dirs) == (rel,)
    assert tuple(record.paths) == (), "a folder is not a file change"
    assert tuple(record.created_dirs) == ()
    raw = _raw(store, record.id)
    assert raw["format"] == 2, "the journal format stays 2"
    assert raw["removed_dirs"] == [rel], sorted(raw)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_the_journal_carries_removed_dirs_only_when_a_folder_was_removed(
    guard: Any, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """A record with no removal keeps today's keys (the snapshot-kind graders
    pin them) and reads back with `removed_dirs == ()`."""
    with guard.transaction(flavor, label="plain write", store=store.path) as tx:
        tx.write(G.CONFIG, G.NEW_CONFIG)
    plain = record_for(guard, store, "plain write")
    assert "removed_dirs" not in _raw(store, plain.id)
    assert tuple(plain.removed_dirs) == ()

    _empty(flavor, CONTROL)
    with guard.transaction(flavor, label="with removal", store=store.path) as tx:
        tx.remove_dir(CONTROL)
    removal = record_for(guard, store, "with removal")
    assert _raw(store, removal.id)["removed_dirs"] == [CONTROL]


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_the_removal_is_journaled_before_the_folder_goes(
    guard: Any, flavor: Flavor, store: SnapshotStore, idle: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Write-ahead (§6.10): when the folder is removed, the open record on disk
    already names it, so a process killed right after is still undone."""
    _empty(flavor, CONTROL)
    seen: list[list[str]] = []
    real_rmdir = os.rmdir

    def watching_rmdir(path: Any, *args: Any, **kwargs: Any) -> None:
        if Path(os.fsdecode(path)).as_posix().endswith(CONTROL):
            journal = store.path / "journal"
            named = [
                raw["state"]
                for file in sorted(journal.glob("*.json"))
                if CONTROL in (raw := json.loads(file.read_bytes())).get("removed_dirs", [])
            ]
            seen.append(named)
        real_rmdir(path, *args, **kwargs)

    monkeypatch.setattr(os, "rmdir", watching_rmdir)
    with guard.transaction(flavor, label="write-ahead", store=store.path) as tx:
        tx.remove_dir(CONTROL)

    assert not (flavor.path / CONTROL).exists()
    assert seen, "the folder is removed with os.rmdir (Path.rmdir calls it)"
    assert seen[0] == ["open"], f"the open record names {CONTROL} before the rmdir: {seen}"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_folder_emptied_in_the_same_transaction_is_removed_and_undo_brings_all_back(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """The M25-25 case: an update deletes every file of a folder the release
    no longer holds, then removes its folders, inner first. Undo puts back the
    folders and the files; a second undo takes them away again."""
    G._put(flavor.path, QUESTIE_DB_FILES)
    before = content(world)

    with guard.transaction(flavor, label="drop QuestieDB", store=store.path) as tx:
        for rel in QUESTIE_DB_FILES:
            tx.delete(rel)
        tx.remove_dir(QUESTIE_DB_INNER)
        tx.remove_dir(QUESTIE_DB)

    assert not os.path.lexists(flavor.path / QUESTIE_DB), "the addon folder is gone, not left empty"
    assert (flavor.path / G.TOC).read_bytes() == G.ALLOWLISTED_FILES[G.TOC], "a sibling stays"
    record = record_for(guard, store, "drop QuestieDB")
    assert record.state == "committed"
    assert tuple(record.removed_dirs) == (QUESTIE_DB_INNER, QUESTIE_DB)
    assert {p.path for p in record.paths} == set(QUESTIE_DB_FILES)
    emptied = content(world)

    guard.undo(store=store.path)
    assert content(world) == before, "undo puts back both folders and every file"
    assert (flavor.path / QUESTIE_DB_INNER).is_dir()
    assert not (flavor.path / QUESTIE_DB).is_symlink()

    guard.undo(store=store.path)
    assert content(world) == emptied, "undo of the undo removes them again"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    "rel", [pytest.param(rel, id=f"constructed-{name}") for name, rel in INSIDE_THE_ALLOWLIST]
)
def test_constructed_undo_puts_a_removed_empty_folder_back(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, rel: str
) -> None:
    """The pre-write snapshot holds no entry for an empty folder, so the
    journal's `removed_dirs` is what undo puts back."""
    _empty(flavor, rel)
    before = content(world)
    with guard.transaction(flavor, label="remove", store=store.path) as tx:
        tx.remove_dir(rel)
    removal = record_for(guard, store, "remove")
    assert not os.path.lexists(flavor.path / rel)

    guard.undo(store=store.path, expected_id=removal.id)

    path = flavor.path / rel
    assert path.is_dir() and not path.is_symlink(), f"{rel} is a real folder again"
    assert list(path.iterdir()) == [], "and it is empty, as it was"
    assert content(world) == before
    undo_record = guard.history(store=store.path)[-1]
    assert undo_record.undoes == removal.id
    assert undo_record.state == "committed"

    guard.undo(store=store.path, expected_id=undo_record.id)
    assert not os.path.lexists(path), "a second undo removes it again"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_rollback_puts_every_removed_folder_back(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    G._put(flavor.path, QUESTIE_DB_FILES)
    _empty(flavor, CONTROL)
    before = content(world)

    with (
        pytest.raises(_BoomError),
        guard.transaction(flavor, label="rolled back", store=store.path) as tx,
    ):
        tx.remove_dir(CONTROL)
        for rel in QUESTIE_DB_FILES:
            tx.delete(rel)
        tx.remove_dir(QUESTIE_DB_INNER)
        tx.remove_dir(QUESTIE_DB)
        assert not (flavor.path / QUESTIE_DB).exists()
        raise _BoomError

    assert content(world) == before, "every folder and file is back"
    record = record_for(guard, store, "rolled back")
    assert record.state == "rolled_back"
    assert record.rolled_back is True


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_dry_run_removes_nothing_and_records_nothing(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    _empty(flavor, CONTROL)
    with guard.transaction(flavor, label="setup", store=store.path) as tx:
        tx.write(G.CONFIG, G.NEW_CONFIG)
    records = guard.history(store=store.path)
    before = strict_state(world)

    with guard.transaction(flavor, label="dry", store=store.path, dry_run=True) as tx:
        tx.remove_dir(CONTROL)

    assert strict_state(world) == before
    assert guard.history(store=store.path) == records

    with guard.transaction(flavor, label="real", store=store.path) as tx:
        tx.remove_dir(CONTROL)
    assert not (flavor.path / CONTROL).exists(), "positive control: the real run removes it"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_dry_run_plans_the_m25_25_sequence_and_reports_the_removals(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """In a dry run, the files this transaction plans to delete and the folders
    it plans to remove count as gone, so "delete every file, remove the inner
    folder, then the outer one" plans as it would run. `tx.removed_dirs`
    reports the removals; the plan stays files only."""
    G._put(flavor.path, QUESTIE_DB_FILES)
    with guard.transaction(flavor, label="setup", store=store.path) as tx:
        tx.write(G.CONFIG, G.NEW_CONFIG)
    records = guard.history(store=store.path)
    before = strict_state(world)

    with guard.transaction(flavor, label="dry", store=store.path, dry_run=True) as tx:
        for rel in QUESTIE_DB_FILES:
            tx.delete(rel)
        tx.remove_dir(QUESTIE_DB_INNER)
        tx.remove_dir(QUESTIE_DB)
        assert tx.removed_dirs == (QUESTIE_DB_INNER, QUESTIE_DB)
        assert {item.path for item in tx.plan} == set(QUESTIE_DB_FILES)
        assert all(item.after is None for item in tx.plan), "the plan lists the deletes"

    assert strict_state(world) == before, "a dry run removes nothing"
    assert guard.history(store=store.path) == records, "and records nothing"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    "dry_run",
    [
        pytest.param(True, id="constructed-dry-run"),
        pytest.param(False, id="constructed-real-run"),
    ],
)
def test_constructed_a_file_not_planned_away_keeps_its_folder_in_a_dry_run_as_in_a_real_one(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, dry_run: bool
) -> None:
    """A file of the player's that the plan does not delete keeps the folder
    from being removed, in a dry run exactly as in a real run. The refusal
    leaves the transaction usable."""
    player_file = f"{QUESTIE_DB}/Player.txt"
    G._put(flavor.path, {**QUESTIE_DB_FILES, player_file: b"the player's own\n"})
    _empty(flavor, CONTROL)

    with guard.transaction(flavor, label="planned", store=store.path, dry_run=dry_run) as tx:
        for rel in QUESTIE_DB_FILES:
            tx.delete(rel)
        tx.remove_dir(QUESTIE_DB_INNER)
        with pytest.raises(Exception) as caught:
            tx.remove_dir(QUESTIE_DB)
        _assert_refused_not_empty(caught.value, guard, QUESTIE_DB)
        assert tx.removed_dirs == (QUESTIE_DB_INNER,)
        tx.remove_dir(CONTROL)
        assert tx.removed_dirs == (QUESTIE_DB_INNER, CONTROL)

    assert (flavor.path / player_file).read_bytes() == b"the player's own\n"
    assert (flavor.path / QUESTIE_DB).is_dir()
    assert (flavor.path / QUESTIE_DB_INNER).exists() is dry_run
    assert (flavor.path / CONTROL).exists() is dry_run


# ─── putting a folder back safely ────────────────────────────────────────────

PLANTED = b"constructed: planted at the removed folder's name\n"
QUESTIE_DB_TOC = {f"{QUESTIE_DB}/QuestieDB.toc": QUESTIE_DB_FILES[f"{QUESTIE_DB}/QuestieDB.toc"]}

# What another program does between the removal and its put-back.
HAZARDS = (
    "parent-link-out-of-the-install",
    "parent-junction-out-of-the-install",
    "link-at-the-name",
    "file-at-the-name",
)


def _skip_unless_possible(hazard: str) -> None:
    if hazard == "parent-junction-out-of-the-install" and sys.platform != "win32":
        pytest.skip("windows-only: NTFS junctions")


def _arrange_questie(flavor: Flavor) -> None:
    """`QuestieDB` holds its TOC and an empty `Database` folder: removing the
    inner folder leaves the outer one, whose place a hazard can take."""
    G._put(flavor.path, QUESTIE_DB_TOC)
    _empty(flavor, QUESTIE_DB_INNER)


def _replace_parent(hazard: str, flavor: Flavor, world: Path) -> None:
    """Move `QuestieDB` out of the install and leave a link or junction to it."""
    moved = world / "outside" / "parent"
    shutil.move(str(flavor.path / QUESTIE_DB), str(moved))
    if hazard == "parent-link-out-of-the-install":
        symlink_or_skip(flavor.path / QUESTIE_DB, moved, is_dir=True)
    else:
        subprocess.run(
            ["cmd", "/c", "mklink", "/J", str(flavor.path / QUESTIE_DB), str(moved)],
            check=True,
            capture_output=True,
        )


def _plant(hazard: str, flavor: Flavor, world: Path) -> None:
    if hazard.startswith("parent-"):
        _replace_parent(hazard, flavor, world)
    elif hazard == "link-at-the-name":
        (world / "outside" / "empty").mkdir()
        symlink_or_skip(flavor.path / QUESTIE_DB_INNER, world / "outside" / "empty", is_dir=True)
    else:
        (flavor.path / QUESTIE_DB_INNER).write_bytes(PLANTED)


def _assert_nothing_put_back(hazard: str, flavor: Flavor, world: Path) -> None:
    outside = world / "outside"
    if hazard.startswith("parent-"):
        assert not os.path.lexists(outside / "parent" / "Database"), "created outside the install"
        assert sorted(p.name for p in (outside / "parent").iterdir()) == ["QuestieDB.toc"]
        assert os.path.lexists(flavor.path / QUESTIE_DB), "the link or junction stays"
        assert not (flavor.path / QUESTIE_DB).resolve().is_relative_to(flavor.path.resolve())
    elif hazard == "link-at-the-name":
        assert (flavor.path / QUESTIE_DB_INNER).is_symlink(), "the planted link stays"
        assert list((outside / "empty").iterdir()) == []
    else:
        assert (flavor.path / QUESTIE_DB_INNER).read_bytes() == PLANTED, "the planted file stays"
    assert (outside / "target.txt").read_bytes() == G.OUTSIDE_TARGET


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize("hazard", [pytest.param(h, id=f"constructed-{h}") for h in HAZARDS])
def test_constructed_a_rollback_never_puts_a_folder_back_through_a_link_or_over_a_planted_name(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, hazard: str
) -> None:
    """The put-back is a write like any other: the walk that follows no link
    or junction, and nothing at the name. It refuses, the rollback says it did
    not finish (`rolled_back` is a claim, §6.10), and nothing is created
    outside the install."""
    _skip_unless_possible(hazard)
    _arrange_questie(flavor)

    with (
        pytest.raises(_BoomError),
        guard.transaction(flavor, label="hazard", store=store.path) as tx,
    ):
        tx.remove_dir(QUESTIE_DB_INNER)
        _plant(hazard, flavor, world)
        raise _BoomError

    _assert_nothing_put_back(hazard, flavor, world)
    record = record_for(guard, store, "hazard")
    assert record.state == "rollback_incomplete"
    assert record.rolled_back is False


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize("hazard", [pytest.param(h, id=f"constructed-{h}") for h in HAZARDS])
def test_constructed_undo_never_puts_a_folder_back_through_a_link_or_over_a_planted_name(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, hazard: str
) -> None:
    _skip_unless_possible(hazard)
    _arrange_questie(flavor)
    with guard.transaction(flavor, label="remove inner", store=store.path) as tx:
        tx.remove_dir(QUESTIE_DB_INNER)
    assert not os.path.lexists(flavor.path / QUESTIE_DB_INNER)
    _plant(hazard, flavor, world)

    with pytest.raises(guard.GuardError):
        guard.undo(store=store.path)

    _assert_nothing_put_back(hazard, flavor, world)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_redoing_a_removal_refuses_a_folder_the_game_wrote_into(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """Undo puts the folder back; the game then saves a file into it. Undoing
    the undo (redoing the removal) refuses, "not empty", and the file stays."""
    _arrange_questie(flavor)
    with guard.transaction(flavor, label="remove inner", store=store.path) as tx:
        tx.remove_dir(QUESTIE_DB_INNER)
    guard.undo(store=store.path)
    assert (flavor.path / QUESTIE_DB_INNER).is_dir(), "positive control: undo put it back"
    saved = flavor.path / QUESTIE_DB_INNER / "npcs.lua"
    saved.write_bytes(b"-- the game saved this\n")

    with pytest.raises(guard.GuardError) as caught:
        guard.undo(store=store.path)

    assert QUESTIE_DB_INNER in str(caught.value), f"the refusal names the folder: {caught.value}"
    assert saved.read_bytes() == b"-- the game saved this\n"
    assert (flavor.path / QUESTIE_DB_INNER).is_dir()


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    "hazard",
    [
        pytest.param("parent-link-out-of-the-install", id="constructed-parent-link"),
        pytest.param("parent-junction-out-of-the-install", id="constructed-parent-junction"),
    ],
)
def test_constructed_redoing_a_removal_never_removes_through_a_replaced_parent(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, hazard: str
) -> None:
    """After undo puts `Database` back, `QuestieDB` is moved out of the install
    and replaced by a link or junction to it. Undoing the undo refuses: the
    empty folder now outside the install is never removed."""
    _skip_unless_possible(hazard)
    _arrange_questie(flavor)
    with guard.transaction(flavor, label="remove inner", store=store.path) as tx:
        tx.remove_dir(QUESTIE_DB_INNER)
    guard.undo(store=store.path)
    assert (flavor.path / QUESTIE_DB_INNER).is_dir(), "positive control: undo put it back"
    _replace_parent(hazard, flavor, world)

    with pytest.raises(guard.GuardError):
        guard.undo(store=store.path)

    assert (world / "outside" / "parent" / "Database").is_dir(), "outside the install: kept"
    assert os.path.lexists(flavor.path / QUESTIE_DB)


# ─── the client check ────────────────────────────────────────────────────────


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_removal_and_its_undo_are_refused_while_the_client_runs(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _empty(flavor, QUESTIE_DB)
    idle_table = G.table(*G.bystanders(tmp_path))
    running = G.running_table(tmp_path)

    use_probe(monkeypatch, running)
    before = strict_state(world)
    with (
        pytest.raises(guard.ClientRunningError),
        guard.transaction(flavor, label="while running", store=store.path) as tx,
    ):
        tx.remove_dir(QUESTIE_DB)
    assert strict_state(world) == before
    assert (flavor.path / QUESTIE_DB).is_dir()

    use_probe(monkeypatch, idle_table)
    with guard.transaction(flavor, label="closed", store=store.path) as tx:
        tx.remove_dir(QUESTIE_DB)
    assert not (flavor.path / QUESTIE_DB).exists(), "positive control: removed once closed"

    use_probe(monkeypatch, running)
    with pytest.raises(guard.ClientRunningError):
        guard.undo(store=store.path)
    assert not (flavor.path / QUESTIE_DB).exists(), "undo while running puts nothing back"

    use_probe(monkeypatch, idle_table)
    guard.undo(store=store.path)
    assert (flavor.path / QUESTIE_DB).is_dir()


# ─── refusals: not empty, not a folder, not there ────────────────────────────


def _refused_then_control(
    guard: Any, flavor: Flavor, store: SnapshotStore, rel: str, label: str
) -> None:
    """`remove_dir(rel)` is refused with a `GuardError` naming it, and the
    transaction stays usable: the positive control in the same transaction
    removes an empty folder and commits. Only the control is journaled.

    The caller makes the empty CONTROL folder before it reads the tree it
    compares against, so the one change a correct gate makes (CONTROL gone)
    is the one change the caller sees."""
    assert (flavor.path / CONTROL).is_dir(), "arranged by the caller, before its `before`"
    with guard.transaction(flavor, label=label, store=store.path) as tx:
        with pytest.raises(Exception) as caught:
            tx.remove_dir(rel)
        _assert_refused_not_empty(caught.value, guard, rel)
        assert rel not in tx.removed_dirs
        tx.remove_dir(CONTROL)
    assert not (flavor.path / CONTROL).exists(), "positive control: an empty one goes"
    record = record_for(guard, store, label)
    assert record.state == "committed"
    assert tuple(record.removed_dirs) == (CONTROL,), "the refused path is not journaled"


NOT_EMPTY = (
    ("holds-a-file", "Interface/AddOns/Thing", {}),
    ("holds-only-a-hidden-file", "Interface/AddOns/Hidden", {".DS_Store": b"\x00\x00\x00\x01Bud1"}),
    ("holds-only-an-empty-folder", "Interface/AddOns/Nested", {"Sub/": b""}),
    ("account-folder-with-saved-variables", "WTF/Account/ACCT/SavedVariables", {}),
)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    ("rel", "inside"),
    [pytest.param(rel, inside, id=f"constructed-{name}") for name, rel, inside in NOT_EMPTY],
)
def test_constructed_a_folder_that_is_not_empty_is_refused_and_nothing_is_deleted(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    rel: str,
    inside: dict[str, bytes],
) -> None:
    for name, data in inside.items():
        path = flavor.path / rel / name
        if name.endswith("/"):
            path.mkdir(parents=True)
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
    assert any((flavor.path / rel).iterdir()), "arranged: the folder holds something"
    _empty(flavor, CONTROL)
    before = content(world)

    _refused_then_control(guard, flavor, store, rel, "not empty")

    assert _changed(before, content(world)) == {flavor_key(CONTROL)}, (
        "nothing is deleted to make it empty"
    )


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_folder_holding_a_link_is_refused_and_the_link_stays(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    rel = "Interface/AddOns/Holder"
    _empty(flavor, rel)
    symlink_or_skip(flavor.path / rel / "out", world / "outside", is_dir=True)
    _empty(flavor, CONTROL)
    before = content(world)

    _refused_then_control(guard, flavor, store, rel, "holds a link")

    assert _changed(before, content(world)) == {flavor_key(CONTROL)}
    assert (world / "outside" / "target.txt").read_bytes() == G.OUTSIDE_TARGET


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_file_is_not_a_folder_and_is_not_removed(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    _empty(flavor, CONTROL)
    before = content(world)
    _refused_then_control(guard, flavor, store, G.TOC, "a file")
    assert _changed(before, content(world)) == {flavor_key(CONTROL)}
    assert (flavor.path / G.TOC).read_bytes() == G.ALLOWLISTED_FILES[G.TOC]


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_folder_that_is_not_there_is_refused_and_undo_never_creates_it(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """Coordinator ruling on the M25-62T review: a missing path is a
    `GuardError`, never journaled, so undo has nothing to put there."""
    missing = "Interface/AddOns/NeverThere"
    _empty(flavor, CONTROL)
    before = content(world)
    _refused_then_control(guard, flavor, store, missing, "missing")
    assert not os.path.lexists(flavor.path / missing)
    assert _changed(before, content(world)) == {flavor_key(CONTROL)}

    guard.undo(store=store.path)
    assert (flavor.path / CONTROL).is_dir(), "undo puts back the folder it did remove"
    assert not os.path.lexists(flavor.path / missing), "and never creates the missing one"
    assert content(world) == before, "and nothing else"


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_removal_the_system_refuses_after_journaling_rolls_the_transaction_back(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Once journaled, a failed rmdir breaks the transaction (as a failed
    replace does): it rolls back, the earlier write included."""
    _empty(flavor, CONTROL)
    before = content(world)
    real_rmdir = os.rmdir
    refused: list[str] = []

    def refusing_rmdir(path: Any, *args: Any, **kwargs: Any) -> None:
        if Path(os.fsdecode(path)).as_posix().endswith(CONTROL):
            refused.append(os.fsdecode(path))
            raise PermissionError(13, "constructed: the system refuses", os.fsdecode(path))
        real_rmdir(path, *args, **kwargs)

    monkeypatch.setattr(os, "rmdir", refusing_rmdir)
    with (
        pytest.raises(guard.GuardError),
        guard.transaction(flavor, label="refused rmdir", store=store.path) as tx,
    ):
        tx.write(G.CONFIG, G.NEW_CONFIG)
        tx.remove_dir(CONTROL)
    monkeypatch.setattr(os, "rmdir", real_rmdir)

    assert refused, "the folder is removed with os.rmdir (Path.rmdir calls it)"
    assert content(world) == before, "the earlier write is rolled back, the folder stays"
    record = record_for(guard, store, "refused rmdir")
    assert record.state == "rolled_back"
    assert record.rolled_back is True


# ─── refusals: outside the allowlist ─────────────────────────────────────────

# (id, the path given to remove_dir, an empty folder made first relative to
# `world`, or None). Placeholders: <WORLD>, <FLAVOR>, <FLAVOR_FOLDER>. Where a
# real empty folder sits at the refused name, its refusal is about the path,
# not about the disk.
OUTSIDE = (
    # The flavor and install roots, and folders beside the allowlist.
    ("empty-path", "", None),
    ("flavor-root-itself", ".", None),
    ("flavor-root-folder", "Empty", "World of Warcraft/<FLAVOR_FOLDER>/Empty"),
    ("install-root-folder", "../Empty", "World of Warcraft/Empty"),
    ("data-folder", "../Data/Empty", "World of Warcraft/Data/Empty"),
    ("logs", "Logs/Empty", "World of Warcraft/<FLAVOR_FOLDER>/Logs/Empty"),
    ("cache", "Cache/Empty", "World of Warcraft/<FLAVOR_FOLDER>/Cache/Empty"),
    ("screenshots", "Screenshots/Empty", "World of Warcraft/<FLAVOR_FOLDER>/Screenshots/Empty"),
    (
        "other-flavor-folder",
        "../_classic_/Interface/AddOns/Empty",
        "World of Warcraft/_classic_/Interface/AddOns/Empty",
    ),
    # Lookalikes and respellings of the roots.
    ("prefix-lookalike-wtf", "WTFx/Empty", "World of Warcraft/<FLAVOR_FOLDER>/WTFx/Empty"),
    (
        "prefix-lookalike-interface",
        "Interface.old/AddOns/Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface.old/AddOns/Empty",
    ),
    (
        "respelled-addons",
        "Interface/Addons/Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Empty",
    ),
    (
        "respelled-interface",
        "interface/AddOns/Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Empty",
    ),
    ("respelled-wtf", "wtf/Empty", "World of Warcraft/<FLAVOR_FOLDER>/WTF/Empty"),
    # Executable and bundle names (L7): never touched.
    (
        "app-bundle",
        "Interface/AddOns/Thing.app",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Thing.app",
    ),
    (
        "framework",
        "Interface/AddOns/x.framework",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/x.framework",
    ),
    # Traversal, even when it lands back inside the allowlist.
    ("traversal-to-data", "Interface/AddOns/../../../Data/Empty", "World of Warcraft/Data/Empty"),
    ("traversal-out-of-the-install", "WTF/../../../outside/empty", "outside/empty"),
    (
        "traversal-back-into-addons",
        "WTF/../Interface/AddOns/Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Empty",
    ),
    (
        "double-slash",
        "Interface/AddOns//Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Empty",
    ),
    # Absolute paths, outside and inside the allowlist.
    ("absolute-outside", "<WORLD>/outside/empty", "outside/empty"),
    (
        "absolute-even-when-allowlisted",
        "<FLAVOR>/Interface/AddOns/Empty",
        "World of Warcraft/<FLAVOR_FOLDER>/Interface/AddOns/Empty",
    ),
    (
        "backslash-traversal",
        "Interface\\AddOns\\..\\..\\..\\Data\\Empty",
        "World of Warcraft/Data/Empty",
    ),
    ("drive-absolute", "C:\\Windows\\Temp", None),
    # Hostile input.
    ("nul-byte", "Interface/AddOns/Em\x00pty", None),
)


def _expand(text: str, world: Path, flavor: Flavor) -> str:
    return (
        text.replace("<WORLD>", world.as_posix())
        .replace("<FLAVOR>", flavor.path.as_posix())
        .replace("<FLAVOR_FOLDER>", flavor.path.name)
    )


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    ("rel", "made"),
    [pytest.param(rel, made, id=f"constructed-{name}") for name, rel, made in OUTSIDE],
)
def test_constructed_a_folder_outside_the_allowlist_is_refused(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    rel: str,
    made: str | None,
) -> None:
    if made is not None:
        (world / _expand(made, world, flavor)).mkdir(parents=True, exist_ok=False)
    _empty(flavor, CONTROL)
    target = _expand(rel, world, flavor)
    before = strict_state(world)

    with guard.transaction(flavor, label="outside", store=store.path) as tx:
        with pytest.raises(guard.PathNotAllowedError):
            tx.remove_dir(target)
        # Positive control in the same transaction: the refusal was about the
        # path, not about the transaction, the probe or the store.
        tx.remove_dir(CONTROL)

    assert not (flavor.path / CONTROL).exists()
    if made is not None:
        assert (world / _expand(made, world, flavor)).is_dir(), "the refused folder stays"
    changed = _changed(before, strict_state(world))
    assert changed <= {flavor_key(CONTROL), flavor_key("WTF")}, sorted(changed)
    record = record_for(guard, store, "outside")
    assert tuple(record.removed_dirs) == (CONTROL,), "the refused folder is not journaled"


# The allowlist roots are the boundary, not inside it: refused even when the
# arrangement has emptied them. (id, the root, what is cleared first, the
# positive control's folder: never under the root being emptied.)
EMPTIED_ROOTS = (
    ("addons", "Interface/AddOns", ("Interface/AddOns/Thing",), CONTROL),
    ("interface", "Interface", ("Interface/AddOns", "Interface/Icons"), CONTROL),
    ("fonts", "Fonts", ("Fonts/FRIZQT__.TTF",), CONTROL),
    ("wtf", "WTF", ("WTF/Config.wtf", "WTF/Account"), "Fonts/Gone"),
)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    ("root", "cleared", "control"),
    [
        pytest.param(root, cleared, control, id=f"constructed-{name}")
        for name, root, cleared, control in EMPTIED_ROOTS
    ],
)
def test_constructed_an_emptied_allowlist_root_is_refused(
    guard: Any,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    root: str,
    cleared: tuple[str, ...],
    control: str,
) -> None:
    for rel in cleared:
        path = flavor.path / rel
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
    assert list((flavor.path / root).iterdir()) == [], f"arranged: {root} is empty"
    _empty(flavor, control)
    before = strict_state(world)

    with guard.transaction(flavor, label="root", store=store.path) as tx:
        with pytest.raises(guard.PathNotAllowedError):
            tx.remove_dir(root)
        tx.remove_dir(control)

    assert (flavor.path / root).is_dir(), f"{root} stays"
    changed = _changed(before, strict_state(world))
    parent = control.rsplit("/", 1)[0]
    assert changed <= {flavor_key(control), flavor_key(parent)}, sorted(changed)
    assert tuple(record_for(guard, store, "root").removed_dirs) == (control,)


# ─── refusals: case and Unicode variants ─────────────────────────────────────


def _same_name_on_this_volume(directory: Path, a: str, b: str) -> bool:
    probe = directory / a
    probe.mkdir()
    try:
        return (directory / b).exists()
    finally:
        probe.rmdir()


VARIANTS = (
    # (id, the folder on disk, the spelling given to remove_dir, what it needs)
    ("case", "QuestieDB", "questiedb", "a case-insensitive volume (default macOS, Windows)"),
    (
        "unicode-normalisation",
        unicodedata.normalize("NFC", "CaféDB"),
        unicodedata.normalize("NFD", "CaféDB"),
        "a volume that treats NFC and NFD spellings as one name (APFS, HFS+)",
    ),
)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    ("on_disk", "given", "needs"),
    [pytest.param(d, g, n, id=f"constructed-{name}") for name, d, g, n in VARIANTS],
)
def test_constructed_a_variant_spelling_of_an_existing_folder_is_refused(
    guard: Any,
    tmp_path: Path,
    world: Path,
    flavor: Flavor,
    store: SnapshotStore,
    idle: None,
    on_disk: str,
    given: str,
    needs: str,
) -> None:
    """§6.10 "case-collision tricks": the respelled name lands on the folder
    while the journal would know it under another name, so an undo would put
    back a folder the disk never had."""
    if not _same_name_on_this_volume(tmp_path, on_disk, given):
        pytest.skip(f"needs {needs}")
    _empty(flavor, f"Interface/AddOns/{on_disk}")
    rel = f"Interface/AddOns/{given}"
    _empty(flavor, CONTROL)
    before = strict_state(world)

    with guard.transaction(flavor, label="variant", store=store.path) as tx:
        with pytest.raises(guard.PathNotAllowedError):
            tx.remove_dir(rel)
        tx.remove_dir(CONTROL)

    names = [p.name for p in (flavor.path / "Interface" / "AddOns").iterdir()]
    assert on_disk in names, f"the folder stays, spelled as it was: {names}"
    changed = _changed(before, strict_state(world))
    assert changed <= {flavor_key(CONTROL), flavor_key("WTF")}, sorted(changed)
    assert tuple(record_for(guard, store, "variant").removed_dirs) == (CONTROL,)


# ─── refusals: links and junctions ───────────────────────────────────────────

LINKS = (
    "link-to-an-empty-folder-outside-the-install",
    "link-to-an-empty-folder-inside-the-allowlist",
    "link-to-a-file-outside",
    "dangling-link",
    "folder-under-a-linked-parent",
)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize("case", [pytest.param(c, id=f"constructed-{c}") for c in LINKS])
def test_constructed_a_link_is_never_removed_or_followed(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, case: str
) -> None:
    addons = flavor.path / "Interface" / "AddOns"
    outside = world / "outside"
    rel = "Interface/AddOns/Linked"
    if case == "link-to-an-empty-folder-outside-the-install":
        (outside / "empty").mkdir()
        symlink_or_skip(addons / "Linked", outside / "empty", is_dir=True)
    elif case == "link-to-an-empty-folder-inside-the-allowlist":
        _empty(flavor, "Interface/AddOns/RealEmpty")
        symlink_or_skip(addons / "Linked", addons / "RealEmpty", is_dir=True)
    elif case == "link-to-a-file-outside":
        symlink_or_skip(addons / "Linked", outside / "target.txt", is_dir=False)
    elif case == "dangling-link":
        symlink_or_skip(addons / "Linked", outside / "missing", is_dir=True)
    else:
        (outside / "parent" / "Inner").mkdir(parents=True)
        symlink_or_skip(addons / "Linked", outside / "parent", is_dir=True)
        rel = "Interface/AddOns/Linked/Inner"
    _empty(flavor, CONTROL)
    before = content(world)

    with guard.transaction(flavor, label="link", store=store.path) as tx:
        with pytest.raises(guard.PathNotAllowedError):
            tx.remove_dir(rel)
        tx.remove_dir(CONTROL)

    after = content(world)
    assert _changed(before, after) == {flavor_key(CONTROL)}, "the link and its target stay"
    assert (addons / "Linked").is_symlink()
    assert (outside / "target.txt").read_bytes() == G.OUTSIDE_TARGET


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.skipif(sys.platform != "win32", reason="windows-only: NTFS junctions")
def test_constructed_windows_junction_to_an_empty_folder_is_refused(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """A junction is not a symlink to `stat.S_ISLNK` on Python 3.12; the walk
    must refuse it all the same. Creating one needs no privilege."""
    target = world / "outside" / "empty"
    target.mkdir()
    junction = flavor.path / "Interface" / "AddOns" / "Junction"
    subprocess.run(
        ["cmd", "/c", "mklink", "/J", str(junction), str(target)],
        check=True,
        capture_output=True,
    )
    _empty(flavor, CONTROL)

    with guard.transaction(flavor, label="junction", store=store.path) as tx:
        with pytest.raises(guard.PathNotAllowedError):
            tx.remove_dir("Interface/AddOns/Junction")
        tx.remove_dir(CONTROL)

    assert os.path.lexists(junction), "the junction stays"
    assert target.is_dir(), "and so does what it points at"
    assert not (flavor.path / CONTROL).exists()


# ─── the journal is untrusted when read back ─────────────────────────────────

# (id, the JSON value planted as `removed_dirs`). Strings are paths, expanded
# with <WORLD>; everything else is planted as it stands.
DAMAGED_REMOVED_DIRS: tuple[tuple[str, Any], ...] = (
    ("traversal-out-of-the-install", ["WTF/../../../outside/planted"]),
    ("data", ["../Data/planted"]),
    ("absolute", ["<WORLD>/outside/planted"]),
    ("flavor-root", ["planted"]),
    ("respelled-addons", ["Interface/Addons/planted"]),
    ("empty-path", [""]),
    # The allowlist roots: refused by `remove_dir`, so refused here too.
    ("root-wtf", ["WTF"]),
    ("root-interface", ["Interface"]),
    ("root-addons", ["Interface/AddOns"]),
    ("root-fonts", ["Fonts"]),
    # Wrong types.
    ("a-string-not-a-list", "WTF/Gone"),
    ("a-number-in-the-list", [1]),
    ("null-in-the-list", [None]),
    ("a-list-in-the-list", [["WTF/Gone"]]),
    ("null-not-a-list", None),
    ("an-object-not-a-list", {"WTF/Gone": True}),
)


def _planted(value: Any, world: Path) -> Any:
    if isinstance(value, str):
        return value.replace("<WORLD>", world.as_posix())
    if isinstance(value, list):
        return [_planted(item, world) for item in value]
    return value


def _rewrite(file: Path, raw: dict[str, Any]) -> None:
    """The gate's own layout: ASCII JSON, sorted keys, one-space indent."""
    file.write_bytes(
        (json.dumps(raw, ensure_ascii=True, sort_keys=True, indent=1) + "\n").encode("ascii")
    )


def _gate_record(guard: Any, flavor: Flavor, store: SnapshotStore) -> tuple[Path, dict[str, Any]]:
    """A committed removal the gate journals itself, read back (the positive
    control every plant starts from)."""
    _empty(flavor, CONTROL)
    with guard.transaction(flavor, label="gate record", store=store.path) as tx:
        tx.remove_dir(CONTROL)
    record = record_for(guard, store, "gate record")
    assert tuple(record.removed_dirs) == (CONTROL,), "positive control: the gate's record reads"
    file = store.path / "journal" / f"{record.id}.json"
    raw = json.loads(file.read_bytes())
    assert isinstance(raw, dict)
    return file, raw


def _assert_damaged(guard: Any, store: SnapshotStore, world: Path) -> None:
    before = content(world)
    with pytest.raises(guard.GuardError):
        guard.history(store=store.path)
    with pytest.raises(guard.GuardError):
        guard.undo(store=store.path)
    assert content(world) == before, "undo created nothing"
    assert not os.path.lexists(world / "outside" / "planted")


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
@pytest.mark.parametrize(
    "value", [pytest.param(v, id=f"constructed-{name}") for name, v in DAMAGED_REMOVED_DIRS]
)
def test_constructed_a_record_with_a_bad_removed_dirs_is_damaged(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None, value: Any
) -> None:
    """`removed_dirs` names where `undo()` creates a folder, so `history()`
    holds it to `remove_dir`'s rules (coordinator ruling on the M25-62T
    review; as `created_dirs` is held, §6.10, M16-90): a record failing them
    is damaged, `history()` raises `GuardError`, and `undo()` creates nothing."""
    file, raw = _gate_record(guard, flavor, store)
    raw["removed_dirs"] = _planted(value, world)
    _rewrite(file, raw)
    _assert_damaged(guard, store, world)


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_a_record_that_removed_a_folder_without_a_snapshot_is_damaged(
    guard: Any, world: Path, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """A removal is a change: a record listing one names its pre-write
    snapshot, like a record listing a path or a created folder (§6.10 (a2)).
    One with `removed_dirs` and no snapshot is damaged, never passed over."""
    file, raw = _gate_record(guard, flavor, store)
    raw["snapshot_id"] = ""
    _rewrite(file, raw)
    _assert_damaged(guard, store, world)


# ─── the surface ─────────────────────────────────────────────────────────────


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_constructed_remove_dir_is_the_one_new_method_and_has_no_switch(
    guard: Any, flavor: Flavor, store: SnapshotStore, idle: None
) -> None:
    """No `recursive`, no `force`: nothing to reach for that removes a folder
    holding something, or skips the allowlist or the link checks."""
    with guard.transaction(flavor, label="surface", store=store.path) as tx:
        assert G._own_public_methods(type(tx)) == {"write", "delete", "restore", "remove_dir"}
        params = list(inspect.signature(type(tx).remove_dir).parameters)
        assert params == ["self", "rel_path"], params
        member = inspect.getattr_static(type(tx), "removed_dirs", None)
        assert isinstance(member, property) and member.fset is None, "read-only property"
        assert tx.removed_dirs == ()
    assert "removed_dirs" in guard.HistoryRecord.model_fields
    assert guard.HistoryRecord.model_fields["removed_dirs"].default == ()

"""`battlehoned move` (M30-14): the one-time move from the old name.

CONSTRUCTED INPUT: a copy of the captured install `fixtures/macos-70888/` in
`tmp_path` (its `WowLab.lua` files are real captures) with a constructed crew
book and old addon folder, and an old data folder made by battlehoned's own
writers and then given the old name. The home folder, the process table and
the login entry are stand-ins: no real install, login or login item is read or
written.

The cut-off tests run the command in a child process that ends itself with
`os._exit` at a step boundary, so nothing is rolled back or cleaned up, as
after a power cut.
"""

from __future__ import annotations

import json
import os
import plistlib
import shutil
import stat
import subprocess
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import platformdirs
import psutil
import pytest
from typer.testing import CliRunner

from battlehoned import (
    addoninstall,
    cli,
    companionlock,
    crewbook,
    guard,
    install,
    keptroot,
    loginitem,
    luadata,
    move,
    names,
    process,
    snapshot,
    sync,
    tray,
)
from battlehoned.cli import _cmd_companion, _cmd_move

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from _crew_build import ACCOUNT, FLAVOR, KEY_A, KEY_B, account_file, book, player
from _crew_build import install as crew_install
from _user_dirs import redirect_user_dirs

runner = CliRunner()
REPO = Path(__file__).resolve().parents[3]
SV = f"WTF/Account/{ACCOUNT}/SavedVariables"
OLD_LUA, NEW_LUA = names.OLD_LAB.file, names.LAB.file
OLD_ADDON, NEW_ADDON = addoninstall.OLD_ADDON_FOLDER, addoninstall.ADDON_FOLDER
OLD_CHANGE = f"{SV}/constructed.lua"  # a file changed under the old name
posix = pytest.mark.skipif(os.name != "posix", reason="POSIX permission bits")


def tree(root: Path) -> dict[str, bytes | None]:
    return {
        p.relative_to(root).as_posix(): p.read_bytes() if p.is_file() else None
        for p in sorted(root.rglob("*"))
    }


class World:
    def __init__(self, tmp: Path, root: Path) -> None:
        self.tmp, self.root, self.flavor = tmp, root, root / FLAVOR
        self.old, self.new = move.old_data_dir(), snapshot.user_data_dir()
        self.settings = platformdirs.user_config_path(names.USER_FOLDER)
        self.old_settings = move.old_settings_dir()

    def run(self, *args: str, input: str | None = None) -> Any:
        return runner.invoke(
            cli.app, ["move", "--root", str(self.root), *args], input=input, terminal_width=200
        )

    def ok(self, *args: str) -> str:
        done = self.run("--yes", *args)
        assert done.exit_code == 0, (done.output, done.exception)
        return " ".join(done.output.split())

    def refused(self, *args: str) -> str:
        done = self.run("--yes", *args)
        assert done.exit_code != 0, done.output
        return " ".join(done.output.split())

    def cut(self, where: str, count: int = 1, when: str = "before") -> None:
        """Run the move in a child that ends dead at the `count`-th call of
        `where`, before or after it."""
        done = subprocess.run(
            [sys.executable, "-c", CHILD, where, str(count), when, str(self.root)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            check=False,
            cwd=self.tmp,
        )
        assert done.returncode == 9, (done.returncode, done.stdout, done.stderr)

    def moved(self, before: dict[str, bytes | None]) -> None:
        """Everything the move promises, from the install as it was."""
        now = tree(self.flavor)
        assert not (self.flavor / OLD_ADDON).exists()
        assert (self.flavor / NEW_ADDON / addoninstall.TOC_NAME).is_file()
        olds = [p for p in before if p.endswith("/" + OLD_LUA)]
        assert len(olds) >= 2, "an account's and a character's"
        for old in olds:
            data = before[old]
            assert data is not None and now[old] == data, "the old file stays"
            assert now[old.replace(OLD_LUA, NEW_LUA)] == move.renamed(data, old)
        for rel, data in before.items():
            if not rel.startswith(OLD_ADDON) and rel != self.choice:
                assert now[rel] == data, rel
        assert not list(self.new.parent.glob("*" + move.STAGING_SUFFIX))
        assert (self.new / move.MARK).is_file()
        assert not loginitem.old_plist_path().exists() and loginitem.plist_path().is_file()
        assert not (self.new / move.LOGIN_NOTE).exists()

    choice = ""


def _stand_ins(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    monkeypatch.setattr(loginitem, "_platform", lambda: "darwin")
    monkeypatch.setattr(loginitem, "program", lambda: Path("/x/battlehoned"))
    monkeypatch.setattr(tray, "load", lambda: object())


CHILD = """
import importlib, os, sys
from pathlib import Path
import psutil
psutil.process_iter = lambda *a, **k: iter(())
from battlehoned import cli, loginitem, tray
loginitem._platform = lambda: "darwin"
loginitem.program = lambda: Path("/x/battlehoned")
tray.load = lambda: object()
where, count, when, root = sys.argv[1:]
module, _, name = where.partition(":")
holder = importlib.import_module("battlehoned." + module)
*path, last = name.split(".")
for part in path:
    holder = getattr(holder, part)
real, left = getattr(holder, last), [int(count)]
def cut(*args, **kwargs):
    left[0] -= 1
    if left[0] == 0 and when == "before":
        os._exit(9)
    out = real(*args, **kwargs)
    if left[0] == 0:
        os._exit(9)
    return out
setattr(holder, last, cut)
cli.app(["move", "--yes", "--root", root], prog_name="battlehoned")
"""


@pytest.fixture
def world(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> World:
    for name in list(os.environ):
        if name.startswith((names.OLD_ENV_PREFIX, "BATTLEHONED_")):
            monkeypatch.delenv(name)
    home = tmp_path / "home"
    home.mkdir()
    redirect_user_dirs(monkeypatch, home)
    _stand_ins(monkeypatch)
    root = crew_install(
        tmp_path, book({KEY_A: player(), KEY_B: player(note="an invented note")}, current=[KEY_A])
    )
    flavor = root / FLAVOR
    addon = flavor / OLD_ADDON
    (addon / "inner" / "empty").mkdir(parents=True)
    (addon / "inner" / "x.txt").write_bytes(b"constructed")
    for name in ("Core.lua", "Crew.lua"):
        shutil.copy2(REPO / "lab" / "addon" / "Battlehoned" / name, addon / name)
    (addon / f"{names.OLD_LAB.addon}.toc").write_bytes(b"## Interface: 16001\r\nCore.lua\r\n")

    # The old data, by battlehoned's own writers, then under the old name.
    sync.save_site("https://example.com", "sb_publishable_constructed0")
    sync.save_device(
        sync.DeviceToken(
            url="https://example.com", token="wld_" + "a" * 64, created_at="2026-12-01T00:00:00Z"
        )
    )
    sync.save_state(sync.SyncState(shown=True))
    chosen = install.read_install(root).flavors[0]
    with guard.transaction(chosen, label="a change of before") as tx:
        tx.write(OLD_CHANGE, b"\r\nConstructed = 1\r\n")
    made = World(tmp_path, root)
    for new, old in {made.new: made.old, made.settings: made.old_settings}.items():
        old.parent.mkdir(parents=True, exist_ok=True)
        new.rename(old)
    plist = loginitem.old_plist_path()
    plist.parent.mkdir(parents=True)
    plist.write_bytes(
        plistlib.dumps(
            {
                "Label": names.OLD_LOGIN_LABEL,
                "ProgramArguments": [f"/x/{names.OLD_COMMAND}", "companion", "--tray"],
                "RunAtLoad": True,
            }
        )
    )

    char = next(p for p in flavor.rglob("AddOns.txt"))
    made.choice = char.relative_to(flavor).as_posix()
    body = char.read_bytes()
    assert names.LAB.addon.encode() not in body
    char.write_bytes(body + f"{names.OLD_LAB.addon}: disabled\r\n".encode())
    return made


# ─── the whole move ──────────────────────────────────────────────────────────


def test_the_plan_is_shown_and_a_no_changes_nothing_constructed(world: World) -> None:
    game, data = tree(world.root), tree(world.old)
    done = world.run(input="n\n")
    said = " ".join(done.output.split())
    print(done.output)
    assert done.exit_code == 1
    for part in (str(world.old), str(world.new), f"write {SV}/{NEW_LUA}", "remove " + OLD_ADDON):
        assert part in said
    assert "battlehoned undo" in said and f"every {OLD_LUA}" in said
    assert tree(world.root) == game and tree(world.old) == data
    assert not (world.new / move.MARK).exists() and loginitem.old_plist_path().is_file()


def test_everything_moves_and_the_old_side_stays_constructed(world: World) -> None:
    before, data, settings = tree(world.flavor), tree(world.old), tree(world.old_settings)
    done = world.run(input="y\n")
    print(done.output)
    assert done.exit_code == 0, (done.output, done.exception)
    world.moved(before)
    assert tree(world.old) == data and tree(world.old_settings) == settings
    now = tree(world.new)
    kept = {k: v for k, v in data.items() if not k.endswith("lock") and "locks" not in k}
    assert {k: now[k] for k in kept} == kept
    device = sync.read_device()
    assert device is not None and device.secret() == "wld_" + "a" * 64
    assert sync.load_site() is not None and sync.read_state().shown
    # The character's choice of addon came along, on a line of its own.
    old = before[world.choice]
    assert old is not None
    assert (world.flavor / world.choice).read_bytes() == old + b"Battlehoned: disabled\r\n"
    # The records read as before, under the new names.
    account = (world.flavor / SV / NEW_LUA).read_bytes()
    assert [p.key for p in crewbook.parse_book(account).players] == [KEY_A, KEY_B]
    assert "twink" not in done.output.lower()


@posix
def test_the_copy_keeps_modes_and_times_constructed(world: World) -> None:
    for folder in move.plan_folders():
        if folder.state == "copy":
            move.copy_folder(folder)
    for old in world.old.rglob("*"):
        new = world.new / old.relative_to(world.old)
        a, b = old.lstat(), new.lstat()
        assert stat.S_IMODE(a.st_mode) == stat.S_IMODE(b.st_mode), new
        assert a.st_mtime_ns == b.st_mtime_ns, new
    device = world.new / sync.device_path().relative_to(world.new)
    assert stat.S_IMODE(device.stat().st_mode) == 0o600


def test_a_second_run_changes_nothing_even_after_the_game_was_played_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    world.ok()
    (world.flavor / SV / NEW_LUA).write_bytes(b"\r\nBattlehonedDB = {\r\n}\r\n")  # played since
    before, data = tree(world.root), tree(world.new)
    # The game is open: a run with nothing to do does not mind.
    monkeypatch.setattr(_cmd_move, "_client_running", lambda *a: True)
    assert "Everything is moved already. Nothing was changed." in world.ok()
    assert tree(world.root) == before and tree(world.new) == data


def test_undo_show_and_the_journal_work_on_records_of_before_constructed(world: World) -> None:
    before = tree(world.root)
    old_record = json.loads(next((world.old / "store/journal").glob("*.json")).read_bytes())
    world.ok()
    first, second = guard.history()
    assert first.id == old_record["id"] and first.label == "a change of before"
    assert Path(first.flavor_path).is_absolute() and second.label == move.LABEL
    shown = runner.invoke(cli.app, ["snap", "show", first.snapshot_id])
    assert shown.exit_code == 0, shown.output
    assert runner.invoke(cli.app, ["undo", "--yes"]).exit_code == 0
    assert tree(world.root) == before, "one undo puts the whole game folder back"
    # And then the record made before the move, by its own absolute paths.
    chosen = install.read_install(world.root).flavors[0]
    with guard.transaction(chosen, label="back to it") as tx:
        tx.restore(first.snapshot_id, paths=[OLD_CHANGE])
    assert not (world.flavor / OLD_CHANGE).exists()


def test_undo_reaches_a_record_of_before_when_only_the_data_moved_constructed(
    world: World,
) -> None:
    for folder in move.plan_folders():
        if folder.state == "copy":
            move.copy_folder(folder)
    assert runner.invoke(cli.app, ["undo", "--yes"]).exit_code == 0
    assert not (world.flavor / OLD_CHANGE).exists()


# ─── cut short at every boundary ─────────────────────────────────────────────

CUTS = [
    # Step 1: before and inside a copy, before its note, before the old name's
    # empty folder gives way, before and after the rename that puts it in use.
    ("move:copy_folder", 1, "before"),
    ("move:_copy_file", 1, "before"),
    ("move:_copy_file", 3, "after"),
    ("move:_write_mark", 1, "before"),
    ("move:_give_way", 1, "before"),
    ("move:_give_way", 1, "after"),
    ("move:copy_folder", 1, "after"),
    # Step 2: before it; at each kind of write (the records, the choice, the
    # new addon, each delete of the old one, each folder); after it.
    ("move:game_run", 1, "before"),
    ("guard:_Transaction.write", 2, "before"),
    ("guard:_Transaction.write", 2, "after"),
    ("guard:_Transaction.write", 6, "after"),
    ("guard:_Transaction.delete", 1, "before"),
    ("guard:_Transaction.delete", 1, "after"),
    ("guard:_Transaction.remove_dir", 1, "before"),
    ("guard:_Transaction.remove_dir", 3, "after"),
    ("guard:_replace", 1, "before"),
    ("move:game_run", 1, "after"),
    # Step 3: with the note kept, the old entry gone, the new one in.
    ("loginitem:remove_old_entry", 1, "before"),
    ("loginitem:remove_old_entry", 1, "after"),
    ("loginitem:turn_on", 1, "after"),
]


@pytest.mark.parametrize(("where", "count", "when"), CUTS)
def test_cut_short_and_run_again_constructed(
    world: World, where: str, count: int, when: str
) -> None:
    before, data = tree(world.flavor), tree(world.old)
    # The dry run makes the same calls first: pass over those.
    plan = move.plan_game(install.read_install(world.root).flavors[0], world.root)
    count += {
        "guard:_Transaction.write": len(plan.writes),
        "guard:_Transaction.delete": len(plan.deletes),
        "guard:_Transaction.remove_dir": len(plan.folders),
    }.get(where, 0)
    world.cut(where, count, when)
    assert tree(world.old) == data
    world.ok()
    world.moved(before)
    assert tree(world.old) == data
    assert "Nothing was changed" in world.ok()
    # However it was cut, one undo puts the whole game folder back.
    undone = runner.invoke(cli.app, ["undo", "--yes"])
    assert undone.exit_code == 0, undone.output
    assert tree(world.flavor) == before


def test_a_cut_move_the_gate_cannot_take_back_goes_on_from_there_constructed(
    world: World,
) -> None:
    before = tree(world.flavor)
    chosen = install.read_install(world.root).flavors[0]
    world.cut("guard:_Transaction.delete", len(move.plan_game(chosen, world.root).deletes) + 2)
    toc = world.flavor / NEW_ADDON / addoninstall.TOC_NAME
    toc.write_bytes(toc.read_bytes() + b"# written since\r\n")
    assert "An earlier move was cut short here" in world.ok()
    world.moved(before)


# ─── new data that is already there ──────────────────────────────────────────


def test_newer_data_is_never_written_over_or_mixed_constructed(world: World) -> None:
    sync.save_state(sync.SyncState())
    new, game = tree(world.new), tree(world.root)
    said = world.refused()
    assert f"{world.new} already holds data" in said and "--game-only" in said
    assert tree(world.root) == game and tree(world.new) == new
    before = tree(world.flavor)
    sync.save_site("https://example.org", "sb_publishable_constructed1")
    sync.save_device(
        sync.DeviceToken(
            url="https://example.org", token="wld_" + "b" * 64, created_at="2026-12-02T00:00:00Z"
        )
    )
    sync.save_state(sync.SyncState(shown=True))
    world.ok("--game-only")
    device = sync.read_device()
    assert device is not None and device.secret() == "wld_" + "b" * 64
    assert not (world.flavor / OLD_ADDON).exists() and tree(world.flavor) != before


def test_a_folder_of_empty_locks_gives_way_constructed(world: World) -> None:
    assert not companionlock.running()  # makes the new folder and an empty lock file
    assert world.new.is_dir()
    world.ok()
    assert (world.new / move.MARK).is_file()


def test_a_file_that_changes_while_it_is_copied_stops_the_copy_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = move._copy_file

    def copy(source: Path, *rest: Any) -> None:
        real(source, *rest)
        source.write_bytes(source.read_bytes() + b" ")

    monkeypatch.setattr(move, "_copy_file", copy)
    game = tree(world.root)
    assert "changed while it was copied" in world.refused()
    assert not (world.new / move.MARK).exists() and tree(world.root) == game


@posix
def test_a_link_in_the_old_folder_stops_it_constructed(world: World) -> None:
    (world.old / "link").symlink_to(world.tmp)
    assert "is a link" in world.refused()


# ─── the records ─────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "path",
    sorted((Path(__file__).parent / "fixtures").rglob("WowLab.lua")),
    ids=lambda p: p.relative_to(Path(__file__).parent / "fixtures").as_posix(),
)
def test_real_records_lose_nothing_and_only_the_names_change(path: Path) -> None:
    data = path.read_bytes()
    out = move.renamed(data, path.name)
    old, new = luadata.parse(data).to_python(), luadata.parse(out).to_python()
    assert list(new.values()) == list(old.values())
    assert [n.replace(names.LAB.addon, names.OLD_LAB.addon, 1) for n in new] == list(old)
    assert not set(new) & set(names.OLD_LAB.variables)


def test_a_variable_battlehoned_does_not_know_comes_along_constructed() -> None:
    data = b'\r\nWowLabDB = {\r\n["schema"] = 1, -- x\r\n}\r\nWowLabExtra = 0x10\r\n-- end\r\n'
    assert move.renamed(data, "x") == data.replace(b"WowLabDB", b"BattlehonedDB")


def test_what_only_the_old_file_holds_is_added_to_the_new_one_constructed(world: World) -> None:
    target = world.flavor / SV / NEW_LUA
    old = luadata.parse((world.flavor / SV / OLD_LUA).read_bytes()).to_python()
    now = b'\r\nBattlehonedCrewDB = nil\r\nOther = {\r\n["kept"] = 0x1F,\r\n}\r\n'
    target.write_bytes(now)
    said = world.ok()
    assert "Moved the addon" in said
    data = target.read_bytes()
    assert b'Other = {\r\n["kept"] = 0x1F,\r\n}\r\n' in data
    got = luadata.parse(data).to_python()
    assert got["BattlehonedCrewDB"] == old["WowLabCrewDB"]
    assert got["BattlehonedDB"] == old["WowLabDB"]


def test_two_different_records_stop_the_move_and_lose_neither_constructed(world: World) -> None:
    target = world.flavor / SV / NEW_LUA
    target.write_bytes(
        account_file(book({KEY_B: player()}, current=[])).replace(b"WowLab", b"Battlehoned")
    )
    os.utime(target, ns=(1, 1))
    game, data = tree(world.root), tree(world.old)
    said = world.refused()
    assert "both hold BattlehonedCrewDB" in said and f"{OLD_LUA} is the newer file" in said
    assert "Nothing was changed" in said and "are then not carried over" in said
    assert tree(world.root) == game and tree(world.old) == data
    assert not (world.new / move.MARK).exists()


def test_a_damaged_old_file_is_named_with_the_way_on_constructed(world: World) -> None:
    old = world.flavor / SV / OLD_LUA
    old.write_bytes(b"WowLabDB = {")
    old.with_name(OLD_LUA + ".bak").write_bytes(b"\r\nWowLabDB = {\r\n}\r\n")
    said = world.refused()
    assert f"{SV}/{OLD_LUA} is damaged" in said and "is not carried over" in said
    assert f"{OLD_LUA}.bak, holds the save before" in said
    assert not (world.new / move.MARK).exists()
    old.rename(world.tmp / "out.lua")  # what it says to do
    world.ok()
    assert not (world.flavor / OLD_ADDON).exists() and not old.with_name(NEW_LUA).exists()


def test_every_file_that_stops_it_is_named_in_one_run_constructed(world: World) -> None:
    olds = sorted(world.flavor.rglob(OLD_LUA))
    assert len(olds) >= 2
    account = world.flavor / SV / OLD_LUA
    chars = [p for p in olds if p != account]
    for path in chars:  # the new addon was started once on each
        path.with_name(NEW_LUA).write_bytes(
            b'\r\nBattlehonedCharDB = {\r\n["schema"] = 1,\r\n}\r\n'
        )
    account.with_name(NEW_LUA).write_bytes(b"BattlehonedDB = {")
    game = tree(world.root)
    said = world.refused()
    for path in chars:
        folder = path.parent.relative_to(world.flavor).as_posix()
        assert f"{folder} holds {OLD_LUA} and {NEW_LUA}" in said
    assert f"{SV}/{NEW_LUA} is damaged" in said
    assert f"stops at {len(olds)} places" in said
    assert tree(world.root) == game and not (world.new / move.MARK).exists()


def test_two_logins_and_what_undo_takes_are_said_constructed(world: World) -> None:
    asked = world.run(input="n\n").output
    before = " ".join(asked.partition("Move it?")[0].split())
    assert "goes on working until you delete that folder. " in before
    assert "disconnect" not in before  # the copies share one login (M30-23)
    assert "Logging out of one copy does not end the other" in before
    assert "also removes what the new addon has recorded since" in world.ok()


def test_an_old_folder_used_again_is_said_and_can_be_copied_again_constructed(
    world: World,
) -> None:
    world.ok()
    (world.old / ".DS_Store").write_bytes(b"the player looked into the folder")
    assert "has changed since" not in world.ok()
    (world.old / "later.txt").write_bytes(b"by the old tool")
    new, game = tree(world.new), tree(world.root)
    said = world.ok()
    assert "has changed since it was moved" in said and "Do not delete the old folder" in said
    assert "Delete it yourself" not in said and "--data-only" in said
    assert tree(world.new) == new and tree(world.root) == game
    aside = world.new.with_name(world.new.name + "-before")
    world.new.rename(aside)
    (world.flavor / SV / NEW_LUA).write_bytes(b"\r\nBattlehonedDB = {\r\n}\r\n")  # played since
    game = tree(world.root)
    again = world.ok("--data-only")
    assert "has changed since" not in again
    assert (world.new / "later.txt").is_file() and tree(aside) == new
    assert tree(world.root) == game
    assert world.run("--data-only", "--game-only").exit_code == 2


def test_a_failed_copy_says_what_is_left_and_the_next_run_clears_it_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full(*args: Any) -> None:
        raise OSError(28, "No space left on device", "constructed")

    with monkeypatch.context() as patch:
        patch.setattr(move, "_copy_file", full)
        said = world.refused()
    staging = world.new.with_name(world.new.name + move.STAGING_SUFFIX)
    assert str(staging) in said and "the next run of `battlehoned move` clears it" in said
    assert staging.is_dir()
    world.ok()
    assert not staging.exists()


# ─── what is still running ───────────────────────────────────────────────────


class Proc:
    def __init__(self, name: str, exe: str, argv: list[str]) -> None:
        self.pid = 4242
        self._name, self._exe, self._argv = name, exe, argv

    def name(self) -> str:
        return self._name

    def exe(self) -> str:
        return self._exe

    def cmdline(self) -> list[str]:
        return self._argv

    def status(self) -> str:
        return "running"


PY = "/opt/python/bin/python3.12"
OLD = names.OLD_COMMAND
VENV = f"/Users/x/.local/share/uv/tools/{OLD}/bin"


@pytest.mark.parametrize(
    ("proc", "runs"),
    [
        (Proc("python3.12", PY, [f"{VENV}/python", f"{VENV}/{OLD}", "companion"]), True),
        (Proc(f"{OLD}.exe", f"C:/x/{OLD}.exe", [f"{OLD}.exe"]), True),
        (Proc("pythonw.exe", f"/u/tools/{OLD}/Scripts/pythonw.exe", []), True),
        (Proc("vim", "/usr/bin/vim", ["vim", OLD]), False),
        (Proc("python3.12", f"/src/{OLD}/.venv/x", [PY, "pytest"]), False),
        (Proc("battlehoned", PY, [PY, "/x/bin/battlehoned", "move"]), False),
    ],
    ids=["mac", "windows", "windows-login", "an-editor", "a-checkout", "itself"],
)
def test_the_old_tool_is_known_by_its_process_constructed(
    monkeypatch: pytest.MonkeyPatch, proc: Proc, runs: bool
) -> None:
    # As where a command line may be read: Windows never reads one (L7).
    monkeypatch.setattr(process, "_cmdline_is_a_listing_call", lambda: True)
    assert (
        bool(process.running_tools(names.OLD_COMMAND, process_iter=lambda: [proc]).running) is runs
    )


def test_an_old_companion_is_named_and_never_stopped_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    game = tree(world.root)
    proc = Proc("python3.12", PY, [f"{VENV}/python", f"{VENV}/{OLD}", "companion", "--tray"])
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter([proc]))
    monkeypatch.setattr(process, "_cmdline_is_a_listing_call", lambda: True)
    assert "Quit it from its icon" in world.refused()
    proc._argv = [f"{VENV}/python", f"{VENV}/{OLD}", "mcp"]
    if "uv" not in proc._exe:
        assert not move.old_companion(), "its MCP server only reads"
    assert tree(world.root) == game


def test_an_old_companion_is_known_by_its_lock_constructed(world: World) -> None:
    lock = world.old / companionlock.lock_path().name
    lock.touch()
    assert not companionlock.held(lock) and not move.old_companion()
    code = (
        "import os,sys; from battlehoned import companionlock as c;"
        "fd=os.open(sys.argv[1], os.O_RDWR); assert c._try_lock(fd);"
        "print('held', flush=True); sys.stdin.read()"
    )
    with subprocess.Popen(
        [sys.executable, "-c", code, str(lock)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    ) as child:
        assert child.stdout is not None and child.stdout.readline().strip() == "held"
        assert move.old_companion()
        child.communicate()
    assert not move.old_companion()


def test_the_open_game_stops_it_before_anything_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(_cmd_move, "_client_running", lambda *a: None)
    game = tree(world.root)
    assert "Close it, then run this again" in world.refused()
    assert tree(world.root) == game and not (world.new / move.MARK).exists()


class Denied(Proc):
    """A process whose program and command line the system does not give."""

    def exe(self) -> str:
        raise psutil.AccessDenied(self.pid)

    def cmdline(self) -> list[str]:
        raise psutil.AccessDenied(self.pid)


class Broken(Denied):
    def exe(self) -> str:
        raise OSError("constructed")


class Nameless(Denied):
    def name(self) -> str:
        raise psutil.AccessDenied(self.pid)


@pytest.mark.parametrize(
    ("proc", "stops"),
    [
        (Denied("python3.12", "", []), True),
        (Broken("Python", "", []), True),
        (Nameless("", "", []), True),
        (Denied(f"{OLD}.exe", "", []), True),
        (Denied("launchd", "", []), False),
        (Broken("svchost.exe", "", []), False),
    ],
    ids=["python", "python-error", "nameless", "by-name", "system", "system-error"],
)
def test_a_process_that_may_be_the_old_tool_and_cannot_be_read_stops_it_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch, proc: Proc, stops: bool
) -> None:
    game = tree(world.root)
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter([proc]))
    if not stops:
        assert move.old_companion() is None
        return
    said = world.refused()
    assert "the old companion" in said or "under the old name" in said
    assert "Nothing was changed" in said
    assert tree(world.root) == game and not (world.new / move.MARK).exists()


def test_a_lock_that_cannot_be_looked_at_counts_as_held_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    lock = world.old / companionlock.lock_path().name
    assert not companionlock.held(lock), "not there: nobody holds it"
    lock.touch()
    real = os.open

    def denied(path: Any, *args: Any, **kwargs: Any) -> int:
        if Path(os.fsdecode(path)) == lock:
            raise PermissionError(13, "constructed", str(lock))
        return real(path, *args, **kwargs)

    monkeypatch.setattr(companionlock.os, "open", denied)
    assert companionlock.held(lock)
    assert "could not look at its lock file" in world.refused()


# ─── the login entry ─────────────────────────────────────────────────────────


def test_the_old_entry_goes_before_the_new_one_comes_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    order: list[str] = []

    def spy(name: str) -> Callable[..., Any]:
        real = getattr(loginitem, name)

        def call(*args: Any) -> Any:
            order.append(name)
            return real(*args)

        return call

    for name in ("remove_old_entry", "turn_on"):
        monkeypatch.setattr(loginitem, name, spy(name))
    world.ok()
    assert order == ["remove_old_entry", "turn_on"]


def test_a_new_entry_that_cannot_be_added_is_said_and_tried_again_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    def missing() -> object:
        raise tray.TrayUnavailableError("the icon needs one more piece")

    monkeypatch.setattr(_cmd_companion.tray, "load", missing)
    said = world.ok()
    assert "was not added: the icon needs one more piece" in said
    assert not loginitem.old_plist_path().exists() and not loginitem.plist_path().exists()
    monkeypatch.setattr(_cmd_companion.tray, "load", lambda: object())
    assert "Added the new start-at-login entry" in world.ok()
    assert loginitem.plist_path().is_file()


def test_the_windows_entry_is_replaced_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    from test_loginitem import RUN, FakeRegistry

    registry = FakeRegistry()
    registry.keys[RUN] = {names.OLD_LOGIN_VALUE: (f'"C:\\t\\{OLD}.exe" companion --tray', 1)}
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    monkeypatch.setattr(loginitem, "_winreg", lambda: registry)
    monkeypatch.setattr(loginitem, "windows_command", lambda: ["C:/t/battlehoned.exe"])
    assert loginitem.old_entry() == "companion"
    world.ok()
    assert list(registry.keys[RUN]) == [loginitem.VALUE]


@pytest.mark.parametrize(
    ("line", "kind"),
    [
        (f'"C:\\a b\\{OLD}.exe" companion --tray', "companion"),
        (f'"C:\\a\\pythonw.exe" -P -m {names.OLD_PACKAGE} companion --tray', "companion"),
        ('"C:\\a\\other.exe" companion --tray', "other"),
        (f'"C:\\a\\{OLD}.exe" mcp', "other"),
        (f'"C:\\a\\{OLD}.exe" companion --tray & "C:\\b.exe"', "other"),
        ("", "other"),
    ],
)
def test_only_the_old_companions_windows_entry_is_removed_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch, line: str, kind: str
) -> None:
    from test_loginitem import RUN, FakeRegistry

    registry = FakeRegistry()
    registry.keys[RUN] = {names.OLD_LOGIN_VALUE: (line, 1)}
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    monkeypatch.setattr(loginitem, "_winreg", lambda: registry)
    assert loginitem.old_entry() == kind
    assert loginitem.remove_old_entry() is (kind == "companion")
    assert (names.OLD_LOGIN_VALUE in registry.keys[RUN]) is (kind == "other")


@pytest.mark.parametrize(
    "data",
    [plistlib.dumps({"ProgramArguments": ["/usr/bin/other", "companion", "--tray"]}), b"no plist"],
    ids=["another-program", "unreadable"],
)
def test_an_entry_of_that_name_that_is_not_the_old_companions_stays_constructed(
    world: World, data: bytes
) -> None:
    path = loginitem.old_plist_path()
    path.write_bytes(data)
    said = world.ok()
    assert "it was left alone" in said and str(path) in said
    assert path.read_bytes() == data and not loginitem.plist_path().exists()
    assert "Everything is moved already" in world.ok()


# ─── what is left for the player ─────────────────────────────────────────────


def test_old_variables_and_the_claude_entry_are_named_without_values_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv(f"{names.OLD_ENV_PREFIX}SYNC_KEY", "a-constructed-secret")
    settings = {
        "mcpServers": {names.OLD_MCP_SERVER: {"command": OLD, "env": {"K": "another-secret"}}}
    }
    (Path.home() / ".claude.json").write_text(
        json.dumps({**settings, "projects": {"/p/one": settings, "/p/two": {}}}), encoding="utf-8"
    )
    said = world.ok()
    assert (
        f"{names.OLD_ENV_PREFIX}SYNC_KEY is now BATTLEHONED_SYNC_KEY" in said
        and "secret" not in said
    )
    assert f"claude mcp remove {names.OLD_MCP_SERVER}" in said and "for the project /p/one" in said
    assert "/p/two" not in said


def test_an_old_variable_naming_another_folder_stops_it_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    other = world.tmp / "other game"
    other.mkdir()
    monkeypatch.setenv(f"{names.OLD_ENV_PREFIX}WOW_ROOT", str(other))
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [world.root])
    game = tree(world.root)
    done = runner.invoke(cli.app, ["move", "--yes"])
    assert done.exit_code == 2 and "battlehoned move --root" in " ".join(done.output.split())
    assert tree(world.root) == game


def test_the_folder_the_old_settings_kept_is_used_constructed(
    world: World, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    kept = world.old_settings / keptroot.kept_path().relative_to(world.settings)
    kept.write_text(json.dumps({"root": str(world.root)}), encoding="utf-8")
    done = runner.invoke(cli.app, ["move", "--dry-run"])
    assert done.exit_code == 0, done.output
    assert "Dry run: nothing was changed." in done.output


def test_nothing_to_move_constructed(world: World) -> None:
    shutil.rmtree(world.old)
    shutil.rmtree(world.old_settings, ignore_errors=True)
    shutil.rmtree(world.flavor / OLD_ADDON)
    loginitem.old_plist_path().unlink()
    for path in world.flavor.rglob(OLD_LUA):
        path.unlink()
    assert "There is nothing under the old name to move" in world.ok()


# ─── both addons in the game ─────────────────────────────────────────────────


def test_addon_install_refuses_beside_the_old_addon_constructed(world: World) -> None:
    game = tree(world.root)
    where = ["--root", str(world.root), "--flavor", FLAVOR]
    done = runner.invoke(cli.app, ["addon", "install", "lab", "--yes", *where])
    assert done.exit_code == 1 and "`battlehoned move`" in " ".join(done.output.split())
    assert tree(world.root) == game
    report = json.loads(
        runner.invoke(cli.app, ["doctor", "--json", "--root", str(world.root)]).stdout
    )
    assert any("battlehoned move" in p for p in report["problems"])
    world.ok()
    again = runner.invoke(cli.app, ["addon", "install", "lab", "--yes", *where])
    assert again.exit_code == 0 and "Nothing to install" in again.output


def test_a_restore_that_brings_the_old_addon_back_says_so_constructed(world: World) -> None:
    tree_before = tree(world.flavor)
    world.ok()
    before = guard.history()[-1].snapshot_id
    files = [p for p in tree_before if p.startswith(OLD_ADDON) and tree_before[p] is not None]
    where = ["--root", str(world.root), *(a for f in files for a in ("--paths", f))]
    held = runner.invoke(cli.app, ["snap", "restore", before, *where], input="n\n")
    plan = " ".join(held.output.partition("Apply these changes?")[0].split())
    assert "beside the new one" in plan and "run `battlehoned move`" in plan
    done = runner.invoke(cli.app, ["snap", "restore", before, "--yes", *where])
    assert done.exit_code == 0, done.output
    assert (world.flavor / OLD_ADDON).is_dir() and (world.flavor / NEW_ADDON).is_dir()
    world.ok()  # the next step it names
    assert not (world.flavor / OLD_ADDON).exists()
    # The addon of now alone, or a file beside it, is no reason to say it.
    other = runner.invoke(
        cli.app,
        ["snap", "restore", before, "--root", str(world.root), "--paths", world.choice],
        input="n\n",
    )
    assert "beside the new one" not in other.output


@pytest.mark.parametrize("args", [(KEY_A,), ("--all",)], ids=["one", "all"])
def test_a_forget_clears_every_file_of_the_addon_constructed(
    world: World, args: tuple[str, ...]
) -> None:
    world.ok()
    sv = world.flavor / SV
    old, new = sv / OLD_LUA, sv / NEW_LUA
    assert new.stat().st_mtime_ns > old.stat().st_mtime_ns, "the move leaves the new one newer"
    files = [old, new, old.with_name(OLD_LUA + ".bak"), new.with_name(NEW_LUA + ".bak")]
    for path, source in zip(files[2:], files[:2], strict=True):
        path.write_bytes(source.read_bytes())
    was = {p: p.read_bytes() for p in files}
    where = ["--root", str(world.root), "--flavor", FLAVOR]
    held = runner.invoke(cli.app, ["crew", "forget", *args, "--json", *where], input="")
    plan = json.loads(held.stdout)
    pin = ":".join(plan[f] for f in cli.EXPECT_FIELDS[("crew", "forget")])
    assert plan["other_files"] == [f"{SV}/{OLD_LUA}", f"{SV}/{OLD_LUA}.bak"]
    done = runner.invoke(
        cli.app, ["crew", "forget", *args, "--yes", f"--expect={pin}", *where], terminal_width=200
    )
    said = " ".join(done.output.split())
    assert done.exit_code == 0, done.output
    for path in files:
        assert KEY_A.encode() not in path.read_bytes(), path
    assert f"Also changed: {SV}/{OLD_LUA}, {SV}/{OLD_LUA}.bak." in said
    assert str(world.old) in said, "the old data folder is named"
    # The old file may be the later one now. With the old addon gone that is
    # battlehoned's own doing, so no command says it, now or ever.
    os.utime(old, ns=(new.stat().st_mtime_ns + 10**9,) * 2)
    listed = runner.invoke(cli.app, ["crew", "list", *where])
    assert listed.exit_code == 0 and "saved later" not in listed.output, listed.output
    # A run of the move afterwards still has nothing to do.
    assert "Everything is moved already" in world.ok()
    assert runner.invoke(cli.app, ["undo", "--yes"]).exit_code == 0
    assert {p: p.read_bytes() for p in files} == was


def test_a_forget_reaches_a_book_only_the_old_file_holds_constructed(world: World) -> None:
    new = world.flavor / SV / NEW_LUA
    new.write_bytes(b'\r\nBattlehonedDB = {\r\n["schema"] = 1,\r\n}\r\n')
    where = ["--root", str(world.root), "--flavor", FLAVOR]
    done = runner.invoke(cli.app, ["crew", "forget", KEY_A, "--yes", *where])
    assert done.exit_code == 0, done.output
    assert KEY_A.encode() not in (world.flavor / SV / OLD_LUA).read_bytes()


def test_a_pin_made_before_the_old_file_changed_is_refused_constructed(world: World) -> None:
    world.ok()
    where = ["--root", str(world.root), "--flavor", FLAVOR]
    held = runner.invoke(cli.app, ["crew", "forget", KEY_A, "--json", *where], input="")
    plan = json.loads(held.stdout)
    pin = ":".join(plan[f] for f in cli.EXPECT_FIELDS[("crew", "forget")])
    old = world.flavor / SV / OLD_LUA
    old.write_bytes(old.read_bytes() + b"\r\n")
    game = tree(world.root)
    done = runner.invoke(cli.app, ["crew", "forget", KEY_A, "--yes", f"--expect={pin}", *where])
    assert done.exit_code == 3, done.output
    assert tree(world.root) == game


@posix
def test_a_linked_old_file_refuses_the_forget_constructed(world: World) -> None:
    world.ok()
    old = world.flavor / SV / OLD_LUA
    away = world.tmp / "away.lua"
    old.rename(away)
    old.symlink_to(away)
    where = ["--root", str(world.root), "--flavor", FLAVOR]
    done = runner.invoke(cli.app, ["crew", "forget", KEY_A, "--yes", *where])
    assert done.exit_code == 1 and "a link or a folder" in " ".join(done.output.split())

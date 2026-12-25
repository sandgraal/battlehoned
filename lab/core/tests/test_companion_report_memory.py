# ruff: noqa: F811
"""What the companion does not do again when nothing changed (M31-29): the
reports of `reportmemory`, each input in turn, every doubt, and the one look a
tick takes. The constructed site and report runs of `test_cli_sync`; the
second character and every changed file are constructed."""

from __future__ import annotations

import json
import os
import shutil
import stat
from collections.abc import Callable
from importlib import metadata
from pathlib import Path
from typing import Any

import platformdirs
import psutil
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CHARACTER,
    FOREVER,
    REPORTS,
    TOKEN,
    Site,
    login,
    opt_in,
    reports,
    root,
    run,
    site,
    tree,
    user_data,
)

import battlehoned
from battlehoned import (
    addonsource,
    cli,
    companion,
    doctorredact,
    gamedata,
    layout,
    process,
    reportmemory,
    sync,
)
from battlehoned.cli import _cmd_companion, _cmd_sync

ACCOUNT = "LABACCOUNTA"
OTHER = "1/Otherone-Rizzen"


@pytest.fixture(autouse=True)
def shown_login(site: Site, user_data: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})
    # The owner may be playing: the probe must not see the real game.
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    # The addon managers' folders, never this computer's own.
    managers = user_data.parent.parent / "managers"
    monkeypatch.setattr(addonsource, "wowup_folder", lambda *a: managers / "WowUp")
    monkeypatch.setattr(addonsource, "curseforge_folder", lambda *a: managers / "CurseForge")
    login()
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))


@pytest.fixture
def said(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    lines: list[str] = []
    monkeypatch.setattr(
        _cmd_sync, "_note", lambda line, *values: lines.append(line.format(*values))
    )
    return lines


@pytest.fixture
def built(site: Site, reports: dict[str, Any]) -> dict[str, Any]:
    """One character opted into reports, built and sent by a first start."""
    opt_in("--on", "gear_talents", "--on", "reports")
    assert start().sent
    assert reports["argv"]
    reports["argv"].clear()
    return reports


def start(failed: dict[str, float] | None = None) -> companion.PassResult:
    """A full pass the companion starts by itself."""
    return _cmd_companion._full_pass(None, None, None, failed, rebuild=False)


# Every report but those built every time.
EVERY = len(_cmd_sync._REPORT_RUN) - len(reportmemory.ALWAYS)


def again(reports: dict[str, Any]) -> list[list[str]]:
    """The reports a start builds now, but for those built every time."""
    reports["argv"].clear()
    start()
    return [a for a in reports["argv"] if a[0] not in reportmemory.ALWAYS]


def account_dir(root: Path) -> Path:
    return root / FOREVER / "WTF" / "Account" / ACCOUNT


def record(root: Path, character: str = CHARACTER) -> Path:
    return account_dir(root) / character / "SavedVariables" / "WowLab.lua"


def add_character(root: Path) -> None:
    folder = account_dir(root) / OTHER
    shutil.copytree(account_dir(root) / CHARACTER, folder)
    lua = record(root, OTHER)
    lua.write_bytes(
        lua.read_bytes()
        .replace(b'["name"] = "Sandgraal",', b'["name"] = "Otherone",')
        .replace(b"Player-9999-00000001", b"Player-9999-00000002")
    )
    done = run("scopes", "--character", OTHER, "--on", "reports")
    assert done.exit_code == 0, done.output


def write(path: Path, data: bytes = b"\n") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("ab") as handle:
        handle.write(data)


def data_dir() -> Path:
    return platformdirs.user_data_path("battlehoned")


def config_dir() -> Path:
    return platformdirs.user_config_path("battlehoned")


# ─── nothing changed ─────────────────────────────────────────────────────────


def test_a_start_with_nothing_changed_builds_no_report_constructed(
    built: dict[str, Any], site: Site, said: list[str]
) -> None:
    sends = len(site.requests)
    said.clear()
    assert again(built) == []
    assert len(site.requests) == sends
    assert (
        "Reports: nothing has changed since they were last sent, so only the health check was "
        "built again."
    ) in said
    assert not any(line.startswith(("Reports for", "Built the reports")) for line in said)
    assert [a[0] for a in built["argv"]] == ["doctor"]
    assert again(built) == []  # and the next one


def test_the_memory_holds_no_name_and_is_private_constructed(
    built: dict[str, Any], root: Path
) -> None:
    path = reportmemory.memory_path()
    text = path.read_text(encoding="utf-8")
    for private in ("Sandgraal", "Rizzen", ACCOUNT, str(root), TOKEN, "doctor"):
        assert private not in text
    if os.name == "posix":
        assert stat.S_IMODE(path.stat().st_mode) == stat.S_IMODE(sync.state_path().stat().st_mode)


def test_the_install_is_only_read_constructed(built: dict[str, Any], root: Path) -> None:
    before = tree(root)
    again(built)
    assert tree(root) == before


# ─── each input ──────────────────────────────────────────────────────────────

Change = Callable[[Path, pytest.MonkeyPatch], None]


def _game(*parts: str) -> Change:
    return lambda root, _m: write(root.joinpath(*parts))


def _in_data(*parts: str) -> Change:
    return lambda _r, _m: write(data_dir().joinpath(*parts))


def _in_config(*parts: str) -> Change:
    return lambda _r, _m: write(config_dir().joinpath(*parts))


def _manager(*parts: str) -> Change:
    """A file of an addon manager, not there at the first start."""
    return lambda _r, _m: write(data_dir().parent.parent.joinpath("managers", *parts), b"{}")


def _account(*parts: str) -> Change:
    return lambda root, _m: write(account_dir(root).joinpath(*parts))


def _touched(root: Path, _m: pytest.MonkeyPatch) -> None:
    held = record(root).stat()
    os.utime(record(root), ns=(held.st_atime_ns, held.st_mtime_ns + 1_000_000_000))


def _same_size_and_time(root: Path, _m: pytest.MonkeyPatch) -> None:
    """Rewritten, with the size and modification time put back."""
    path = record(root)
    held = path.stat()
    spare = path.with_name("spare")
    spare.write_bytes(path.read_bytes())
    os.utime(spare, ns=(held.st_atime_ns, held.st_mtime_ns))
    spare.replace(path)


def _removed(root: Path, _m: pytest.MonkeyPatch) -> None:
    (root / FOREVER / "WTF" / "Config.wtf").unlink()


INPUTS: dict[str, Change] = {
    "the character's saved data": _account(CHARACTER, "SavedVariables", "WowLab.lua"),
    "a saved file only touched": _touched,
    "a saved file replaced": _same_size_and_time,
    "another saved file of the character": _account(CHARACTER, "SavedVariables", "Other.lua"),
    "the account's saved data": _account("SavedVariables", "Other.lua"),
    "the account's bindings": _account("bindings-cache.wtf"),
    "the character's macros": _account(CHARACTER, "macros-cache.txt"),
    "the config": _game(FOREVER, "WTF", "Config.wtf"),
    "a file gone": _removed,
    "an addon": _game(FOREVER, "Interface", "AddOns", "New", "New.toc"),
    "a combat log": _game(FOREVER, "Logs", "WoWCombatLog-010199_000000.txt"),
    "a crash report": _game(FOREVER, "Errors", "constructed.txt"),
    "a cache file": _game(FOREVER, "Cache", "constructed.wdb"),
    "the installed versions": _game(".build.info"),
    "game data": _in_data("gamedata", "1.2.3.4", "Item.csv"),
    "talent data": _in_data("talents", "constructed.db"),
    "kept Blizzard data": _in_data("bnet", "constructed.json"),
    "notes": _in_data("notes.json"),
    "links": _in_data("links.json"),
    "profiles": _in_data("profiles", "constructed.toml"),
    "a snapshot": _in_data("store", "manifests", "constructed.json"),
    "the market store": _in_data("market", "prices.json"),
    "the crew database": _in_data("crew", "constructed.db"),
    "the mcp log": _in_data("mcp", "constructed.log"),
    "the player's upgrades file": _in_config("upgrades.toml"),
    "an addon key": _in_config("addon-keys", "constructed"),
    "the kept game folder": _in_config("sync", "constructed-game.json"),
    "battlehoned's version": lambda _r, m: m.setattr(battlehoned, "__version__", "999.0"),
    "an environment variable": lambda _r, m: m.setenv("BATTLEHONED_CONSTRUCTED", "1"),
    "the time zone": lambda _r, m: m.setenv("TZ", "Etc/constructed"),
    "a package battlehoned runs on": lambda _r, m: m.setattr(
        metadata, "distributions", lambda: iter(())
    ),
    "the computer's name": lambda _r, m: m.setattr(
        doctorredact, "machine_names", lambda: (["constructed"], [])
    ),
    "WowUp's records": _manager("WowUp", "addons.json"),
    "WowUp's settings": _manager("WowUp", "preferences.json"),
    "CurseForge's records": _manager(
        "CurseForge", "agent", "GameInstances", "AddonGameInstance.json"
    ),
}


@pytest.mark.parametrize("name", INPUTS)
def test_each_changed_input_builds_again_constructed(
    name: str, built: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    INPUTS[name](root, monkeypatch)
    assert len(again(built)) == EVERY
    assert again(built) == []  # once


def test_a_changed_file_of_battlehoned_builds_again_constructed(
    built: dict[str, Any], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A development checkout changes with no new version."""
    package = tmp_path / "package"
    write(package / "module.py")
    monkeypatch.setattr(battlehoned, "__file__", str(package / "__init__.py"))
    assert again(built)
    assert again(built) == []
    write(package / "module.py")
    assert again(built)


def test_a_changed_memory_of_the_character_builds_again_constructed(
    built: dict[str, Any],
) -> None:
    """The character's ref: here its realm, as a log would change it."""
    real = _cmd_sync.syncpacket.character_ref

    def moved(**kwargs: Any) -> Any:
        made = real(**kwargs)
        return made if isinstance(made, str) else made.model_copy(update={"realm": "Elsewhere"})

    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(_cmd_sync.syncpacket, "character_ref", moved)
        assert len(again(built)) == EVERY


def test_another_login_builds_again_constructed(built: dict[str, Any], site: Site) -> None:
    other = "wld_" + "ef" * 32  # constructed
    text = sync.device_path().read_text(encoding="utf-8")
    sync.device_path().write_text(text.replace(TOKEN, other), encoding="utf-8")
    site.tokens.add(other)
    assert len(again(built)) == EVERY


def test_a_sent_record_that_is_gone_or_differs_builds_again_constructed(
    built: dict[str, Any],
) -> None:
    def drop(state: sync.SyncState) -> sync.SyncState:
        sent = {
            dest: {k: v for k, v in items.items() if '"snap list"' not in k}
            for dest, items in state.sent.items()
        }
        return state.model_copy(update={"sent": sent})

    sync.update_state(drop)
    assert [a[0] for a in again(built)] == ["snap"]

    def differ(state: sync.SyncState) -> sync.SyncState:
        sent = {
            dest: {
                k: v.model_copy(update={"sha256": "0" * 64}) if '"snap list"' in k else v
                for k, v in items.items()
            }
            for dest, items in state.sent.items()
        }
        return state.model_copy(update={"sent": sent})

    sync.update_state(differ)
    assert [a[0] for a in again(built)] == ["snap"]


def test_an_old_memory_builds_again_constructed(built: dict[str, Any]) -> None:
    path = reportmemory.memory_path()
    held = json.loads(path.read_text(encoding="utf-8"))
    for entry in held["entries"].values():
        entry["at"] -= reportmemory.MAX_AGE_S + 1
    path.write_text(json.dumps(held), encoding="utf-8")
    assert len(again(built)) == EVERY


# ─── only the changed character ──────────────────────────────────────────────


def test_one_changed_character_builds_only_its_own_reports_constructed(
    built: dict[str, Any], root: Path
) -> None:
    add_character(root)
    start()
    assert again(built) == []
    write(record(root, OTHER), b"\n")
    argv = again(built)
    named = [a for a in argv if any(x.startswith("--character") for x in a)]
    assert named
    assert all(any("Otherone" in x for x in a) for a in named)
    # A report naming no character reads every folder, and is run once.
    shared = [a for a in argv if a not in named]
    assert shared and len({tuple(a) for a in shared}) == len(shared)


def test_a_new_file_of_another_character_builds_both_constructed(
    built: dict[str, Any], root: Path
) -> None:
    add_character(root)
    start()
    write(account_dir(root) / OTHER / "SavedVariables" / "Fresh.lua")
    argv = again(built)
    assert any(any("Sandgraal" in x for x in a) for a in argv)


# ─── every doubt builds ──────────────────────────────────────────────────────


def test_a_failed_send_builds_again_constructed(
    built: dict[str, Any], root: Path, site: Site
) -> None:
    write(account_dir(root) / "SavedVariables" / "Other.lua")
    kept = json.loads((REPORTS / "doctor.json").read_text(encoding="utf-8"))["body"]
    kept["problems"] = ["constructed: a new problem"]
    built["over"]["doctor"] = (0, json.dumps(kept))
    site.down = True
    assert start().retry
    site.down = False
    assert len(again(built)) == EVERY


def test_a_send_that_failed_is_not_remembered_constructed(
    built: dict[str, Any], site: Site
) -> None:
    reportmemory.forget()
    site.refuse_packet = "constructed refusal"
    sync.update_state(lambda s: s.model_copy(update={"sent": {}}))
    assert start().retry
    site.refuse_packet = None
    assert len(again(built)) == EVERY


def test_a_failed_report_alone_is_built_again_constructed(
    built: dict[str, Any], root: Path
) -> None:
    built["over"]["snap list"] = (2, "")
    write(account_dir(root) / "SavedVariables" / "Other.lua")
    start()
    assert [a[:2] for a in again(built)] == [["snap", "list"]]


def test_a_change_during_the_build_builds_again_constructed(
    built: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = cli._run_report
    changed: list[bool] = []

    def meanwhile(argv: list[str]) -> tuple[int, str]:
        if not changed:
            changed.append(True)
            write(account_dir(root) / "SavedVariables" / "Meanwhile.lua")
        return fake(argv)

    write(account_dir(root) / "SavedVariables" / "Other.lua")
    monkeypatch.setattr(cli, "_run_report", meanwhile)
    start()
    monkeypatch.setattr(cli, "_run_report", fake)
    assert len(again(built)) == EVERY


@pytest.mark.parametrize(
    "content",
    [b"", b"{not json", b'{"version":0,"entries":{}}', b'{"version":1,"entries":{"a":1}}'],
)
def test_a_corrupt_or_older_memory_builds_and_stops_nothing_constructed(
    content: bytes, built: dict[str, Any]
) -> None:
    reportmemory.memory_path().write_bytes(content)
    built["argv"].clear()
    result = start()
    assert not result.retry and not result.stop
    assert len(built["argv"]) == len(_cmd_sync._REPORT_RUN)
    assert again(built) == []


def test_a_memory_that_cannot_be_written_stops_nothing_constructed(
    built: dict[str, Any],
) -> None:
    reportmemory.memory_path().unlink()
    reportmemory.memory_path().mkdir()
    built["argv"].clear()
    result = start()
    assert not result.retry and not result.stop and built["argv"]


def test_a_folder_that_cannot_be_looked_at_builds_constructed(
    built: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def refused(*_a: Any, **_k: Any) -> Any:
        raise PermissionError("constructed")

    monkeypatch.setattr(reportmemory, "_walk", refused)
    assert len(again(built)) == EVERY


def test_a_download_still_owed_builds_constructed(
    built: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(_cmd_sync, "_item_data_update", lambda *a, **k: False)
    monkeypatch.setattr(gamedata, "talent_data_told", lambda: True)
    built["argv"].clear()
    start({"1.2.3.4": 0.0})
    assert len(built["argv"]) == len(_cmd_sync._REPORT_RUN)
    built["argv"].clear()
    start({_cmd_sync._ICONS_FAILED + "1.2.3.4": 0.0})  # pictures are no retry
    assert [a[0] for a in built["argv"]] == ["doctor"]


def test_logout_removes_the_memory_constructed(built: dict[str, Any]) -> None:
    assert reportmemory.memory_path().exists()
    assert run("logout").exit_code == 0
    assert not reportmemory.memory_path().exists()


# ─── what the player runs or asks for ────────────────────────────────────────


def test_a_hand_run_sync_builds_everything_and_keeps_the_memory_constructed(
    built: dict[str, Any],
) -> None:
    held = reportmemory.memory_path().read_bytes()
    for args in (("--yes", "--json"), ("--dry-run", "--json"), ("--show", "--yes")):
        built["argv"].clear()
        done = run(*args)
        assert done.exit_code == 0, done.output
        assert len(built["argv"]) == len(_cmd_sync._REPORT_RUN), args
        assert reportmemory.memory_path().read_bytes() == held


def test_an_asked_full_pass_builds_everything_constructed(built: dict[str, Any]) -> None:
    built["argv"].clear()
    _cmd_companion._full_pass(None, None)
    assert len(built["argv"]) == len(_cmd_sync._REPORT_RUN)


def _loop(passes: list[str], **given: Any) -> companion.Companion:
    def done(name: str) -> Callable[[], companion.PassResult]:
        return lambda: (passes.append(name), companion.PassResult())[1]

    values: dict[str, Any] = {
        "watched": lambda: (),
        "sync_pass": lambda: companion.PassResult(),
        "paused": lambda: False,
        "set_paused": lambda _p: None,
        "saved_watched": lambda: ((), False),
        "full_pass": done("by itself"),
        "full_pass_asked": done("asked"),
        "clock": lambda: 1000.0,
    }
    return companion.Companion(**{**values, **given})


def test_sync_now_and_an_applied_plan_ask_for_everything_constructed() -> None:
    passes: list[str] = []
    loop = _loop(passes)
    loop.tick()
    loop.sync_now()
    loop.tick()
    assert passes == ["by itself", "asked"]
    plan = [companion.PassResult(applied=True)]
    passes.clear()
    loop = _loop(
        passes, plans_pass=lambda: plan.pop() if plan else companion.PassResult(), plans_every=0.0
    )
    loop.tick()
    assert passes == ["asked"]


def test_an_asked_pass_stays_asked_until_the_game_is_closed_constructed() -> None:
    passes: list[str] = []
    running = [True]
    loop = _loop(passes, saved_watched=lambda: ((), running[0]))
    loop.tick()
    loop.sync_now()
    loop.tick()
    running[0] = False
    loop.tick()
    assert passes == ["asked"]


# ─── one look ────────────────────────────────────────────────────────────────


def test_a_tick_walks_and_lists_once_per_game_version_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    opt_in("--on", "matches", "--on", "gear_talents")
    walks: list[int] = []
    lists: list[int] = []
    real_walk = layout.Layout.saved_variables

    def walk(self: layout.Layout, *a: Any, **k: Any) -> Any:
        walks.append(1)
        return real_walk(self, *a, **k)

    def listing() -> list[process.ProcessLike]:
        lists.append(1)
        return []

    monkeypatch.setattr(layout.Layout, "saved_variables", walk)
    monkeypatch.setattr(process, "_system_processes", listing)
    loops: list[companion.Companion] = []
    monkeypatch.setattr(companion.Companion, "run", lambda self: loops.append(self))
    _cmd_companion._companion_loop(None, None, None, False)
    (loop,) = loops
    loop.sync_pass = loop.full_pass = lambda: companion.PassResult()
    loop.plans_pass = loop.requests_pass = None
    for _ in range(3):
        walks.clear()
        lists.clear()
        loop.tick()
        assert (len(walks), len(lists)) == (1, 1)  # one game version; fresh each look


def test_a_look_after_the_plans_is_fresh_constructed() -> None:
    looks: list[str] = []
    loop = _loop(
        [],
        new_look=lambda: looks.append("new"),
        watched=lambda: (looks.append("watched"), ())[1],
        plans_pass=lambda: (looks.append("plans"), companion.PassResult())[1],
        saved_watched=lambda: (looks.append("saved"), ((), False))[1],
    )
    loop.tick()
    assert looks == ["new", "watched", "plans", "new", "saved"]


def test_a_plan_or_restore_pass_checks_the_client_itself_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    listed: list[int] = []

    def listing() -> list[process.ProcessLike]:
        listed.append(1)
        return []

    monkeypatch.setattr(process, "_system_processes", listing)
    look = _cmd_companion._LookOpened(None)
    assert look.running(FOREVER) is False
    assert look.running(FOREVER) is False and len(listed) == 1  # remembered
    inst, _, _ = look(FOREVER)
    assert _cmd_sync._plans_blocked(inst) is None
    assert len(listed) > 1  # its own


# ─── links and time ──────────────────────────────────────────────────────────


def link(path: Path, target: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        path.symlink_to(target, target_is_directory=target.is_dir())
    except OSError:
        pytest.skip("this computer does not let a test make a symbolic link")


def test_a_loop_or_a_link_to_a_compared_folder_is_not_followed_constructed(
    built: dict[str, Any], root: Path
) -> None:
    addons = root / FOREVER / "Interface" / "AddOns"
    link(addons / "Loop", addons / "Loop")
    link(addons / "Up", root)
    assert len(again(built)) == EVERY
    assert again(built) == []


def test_a_link_leading_outside_builds_everything_every_time_constructed(
    built: dict[str, Any], root: Path, tmp_path: Path, said: list[str]
) -> None:
    outside = tmp_path / "elsewhere"
    write(outside / "Linked" / "Linked.toc")
    link(root / FOREVER / "Interface" / "AddOns" / "Linked", outside / "Linked")
    for _ in range(2):
        assert len(again(built)) == EVERY
    write(outside / "Linked" / "Linked.toc")  # the target changed
    assert len(again(built)) == EVERY
    assert any("leads outside them" in line for line in said)


def test_a_look_that_takes_too_long_builds_everything_constructed(
    built: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    ticks = iter(range(0, 10_000_000, 10))
    monkeypatch.setattr(reportmemory, "_monotonic", lambda: float(next(ticks)))
    for _ in range(2):
        assert len(again(built)) == EVERY


def test_logout_says_when_the_memory_stays_constructed(
    built: dict[str, Any], monkeypatch: pytest.MonkeyPatch, said: list[str]
) -> None:
    monkeypatch.setattr(reportmemory, "forget", lambda: False)
    done = run("logout")
    assert done.exit_code == 0, done.output
    assert any("could not be removed" in line for line in said)

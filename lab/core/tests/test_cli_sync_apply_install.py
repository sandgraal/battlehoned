"""`battlehoned sync apply` for the plan kinds that change the install (M27-18).

The install, the site and the redirected folders are
`test_cli_sync_apply.py`'s (its fixtures, imported): the captured
launch-client tree in `tmp_path`, a **constructed** stand-in for the two RPC
functions, no network and no listening socket, and a fake process table.
The plans are constructed. GitHub is `test_cli_addons_install.py`'s
stand-in (the recorded release list with a constructed archive), reached
through urllib's https handler, never a socket, and a constructed `Questie`
folder whose TOC names its repository is added to the capture for the two
kinds that ask it. WowUp's and the CurseForge app's lists are an empty
folder in `tmp_path`.

The L2 graders, with no question asked here (ADR-0054): for every kind that
writes into the game folder, the plan writes through the write gate, one
committed journal record with a snapshot taken first, `battlehoned undo` puts
the files back, and the plan is marked applied with that snapshot; paused,
nothing is fetched or written; and with the game running nothing is fetched
(`test_cli_sync_apply.py` holds that for every kind, as the check comes
before the fetch). `addons_pin` writes only battlehoned's data folder, so its
grader is the data kinds' one. A plan naming an addon folder the game
folder does not have, or a path outside it, writes nothing and is refused.
"""

from __future__ import annotations

import json
import urllib.request
from pathlib import Path
from typing import Any

import pytest
from _user_dirs import no_wowup_list
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_addons_install import ASSET_URL, NEW, QUESTIE_URL, Server, _releases, _zip
from test_cli_sync_apply import (
    CHAR_DIR,
    SPEC,
    FakeProcess,
    Site,
    _use_table,
    make_plan,
    run,
    tree,
)
from test_cli_sync_apply import flavor as flavor
from test_cli_sync_apply import idle as idle
from test_cli_sync_apply import no_listening as no_listening
from test_cli_sync_apply import site as site
from test_cli_sync_apply import user_data as user_data

from battlehoned import addonmanager, guard, install

CONFIG = "WTF/Config.wtf"
PURIST = f"{CHAR_DIR}/SavedVariables/Purist.lua"
GODMACRO = f"{CHAR_DIR}/SavedVariables/GodMacro.lua"
QUESTIE = "Interface/AddOns/Questie"


def _ok(done: Any) -> None:
    assert done.exit_code == 0, (done.stdout, done.stderr)


@pytest.fixture(autouse=True)
def no_manager_lists(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    no_wowup_list(monkeypatch, tmp_path / "wowup")


@pytest.fixture
def questie(flavor: Path) -> Path:
    """A constructed Questie folder whose TOC names its GitHub repository."""
    folder = flavor / QUESTIE
    folder.mkdir()
    (folder / "Questie.toc").write_bytes(
        b"## Title: Questie\n## Version: 12.15.0\n"
        b"## X-Website: https://github.com/Questie/Questie\nQuestie.lua\n"
    )
    (folder / "Questie.lua").write_bytes(b"-- 12.15.0\n")
    return folder


@pytest.fixture
def github(monkeypatch: pytest.MonkeyPatch) -> Server:
    archive = _zip(NEW)
    server = Server({QUESTIE_URL: (200, _releases(archive)), ASSET_URL: (200, archive)})
    monkeypatch.setattr(
        urllib.request.HTTPSHandler, "https_open", lambda self, req: server.https_open(req)
    )
    return server


def _committed() -> guard.HistoryRecord:
    (record,) = guard.history()
    assert record.state == "committed"
    assert record.snapshot_id  # the snapshot is taken before the write
    return record


def _grade_applied(site: Site, flavor: Path, plan: dict[str, Any]) -> Any:
    """No question: one committed journal record with its snapshot, the plan
    marked applied with that snapshot, and `battlehoned undo` puts the game
    folder back."""
    before = tree(flavor)
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert "[y/N]" not in done.stderr
    assert tree(flavor) != before
    record = _committed()
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert "Plans: 1 applied, 0 refused, 0 left waiting." in done.stdout
    _ok(run("undo", "--yes"))
    assert tree(flavor) == before
    return done


def _grade_paused(site: Site, flavor: Path, plan: dict[str, Any]) -> Any:
    _ok(run("sync", "pause"))
    site.requests.clear()
    before = tree(flavor)
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.requests == []
    assert site.marks == []
    return done


# ─── the kinds that need nothing set up first ────────────────────────────────

SIMPLE: list[tuple[str, dict[str, Any]]] = [
    ("cvar_set", {"name": "checkAddonVersion", "value": "0"}),
    ("addon_lab", {"action": "install"}),
    ("sv_remove_orphans", {"character": SPEC, "addon": "Purist"}),
]


@pytest.mark.parametrize(("kind", "body"), SIMPLE, ids=[k for k, _ in SIMPLE])
def test_it_writes_through_the_gate_unasked_and_undo_reverses_it(
    site: Site, flavor: Path, kind: str, body: dict[str, Any]
) -> None:
    _grade_applied(site, flavor, make_plan(kind, body))


@pytest.mark.parametrize(("kind", "body"), SIMPLE, ids=[k for k, _ in SIMPLE])
def test_paused_writes_nothing_and_fetches_nothing(
    site: Site, flavor: Path, kind: str, body: dict[str, Any]
) -> None:
    _grade_paused(site, flavor, make_plan(kind, body))


def test_cvar_set_writes_the_one_line(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("cvar_set", {"name": "checkAddonVersion", "value": "0"})]
    done = run("sync", "apply")
    _ok(done)
    assert 'set checkAddonVersion to "0"' in done.stdout
    assert b'SET checkAddonVersion "0"' in (flavor / CONFIG).read_bytes()
    assert _committed().label.startswith("cvar set")


def test_sv_remove_orphans_removes_only_the_named_file(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    site.plans = [make_plan("sv_remove_orphans", {"character": SPEC, "addon": "Purist"})]
    _ok(run("sync", "apply"))
    after = tree(flavor)
    assert set(before) - set(after) == {PURIST}
    assert all(after[p] == h for p, h in before.items() if p != PURIST)


def test_addon_lab_installs_then_removes_the_lab_addon(site: Site, flavor: Path) -> None:
    site.plans = [make_plan("addon_lab", {"action": "install"})]
    _ok(run("sync", "apply"))
    folder = flavor / "Interface/AddOns/Battlehoned"
    assert (folder / "Battlehoned.toc").is_file()
    site.plans = [remove := make_plan("addon_lab", {"action": "remove"})]
    done = run("sync", "apply")
    _ok(done)
    assert "remove the lab-addon's files from the game" in done.stdout
    assert not (folder / "Battlehoned.toc").exists()
    assert [r.state for r in guard.history()] == ["committed", "committed"]
    assert site.marks[-1] == (remove["id"], "applied")


# ─── snapshots and undo ──────────────────────────────────────────────────────


def _snapshot_id(flavor: Path) -> str:
    done = run("snap", "create", "-m", "constructed")
    _ok(done)
    listed = run("snap", "list", "--json")
    _ok(listed)
    return str(json.loads(listed.stdout)["snapshots"][-1]["id"])


def test_snap_restore_puts_back_the_named_path(site: Site, flavor: Path) -> None:
    snap = _snapshot_id(flavor)
    config = flavor / CONFIG
    original = config.read_bytes()
    config.write_bytes(original + b'SET constructed "1"\n')  # a change made since
    changed = tree(flavor)
    plan = make_plan("snap_restore", {"snapshot": snap, "paths": [CONFIG]})
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert f"put back 1 path from snapshot {snap}" in done.stdout
    assert config.read_bytes() == original
    assert _committed().label.startswith("restore")
    assert site.marks == [(plan["id"], "applied")]
    _ok(run("undo", "--yes"))
    assert tree(flavor) == changed


def test_snap_restore_paused_writes_nothing(site: Site, flavor: Path) -> None:
    snap = _snapshot_id(flavor)
    (flavor / CONFIG).write_bytes(b'SET constructed "1"\n')
    _grade_paused(site, flavor, make_plan("snap_restore", {"snapshot": snap, "paths": None}))


def test_undo_reverses_the_last_change(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    _ok(run("cvar", "set", "checkAddonVersion", "0", "--yes"))
    (changed,) = guard.history()
    plan = make_plan("undo", {"expect": changed.id})
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert tree(flavor) == before
    records = guard.history()
    assert len(records) == 2 and records[-1].state == "committed"
    assert site.marks == [(plan["id"], "applied")]


def test_undo_of_another_change_than_expected_writes_nothing(site: Site, flavor: Path) -> None:
    _ok(run("cvar", "set", "checkAddonVersion", "0", "--yes"))
    after = tree(flavor)
    site.plans = [plan := make_plan("undo", {"expect": "00000099-0a1b2c3d"})]
    done = run("sync", "apply")
    _ok(done)
    assert tree(flavor) == after
    assert len(guard.history()) == 1
    assert site.marks == [(plan["id"], "refused")]  # the local check refused, told once
    assert "1 refused" in done.stdout


def test_sv_merge_from_a_snapshot_through_the_gate(site: Site, flavor: Path) -> None:
    snap = _snapshot_id(flavor)
    path = flavor / GODMACRO
    original = path.read_bytes()
    assert b'["sessions"] = 1,' in original
    path.write_bytes(original.replace(b'["sessions"] = 1,', b'["sessions"] = 5,'))
    changed = tree(flavor)
    body = {
        "character": SPEC,
        "file": "GodMacro.lua",
        "source_character": None,
        "source_snapshot": snap,
        "base": None,
        "keys": ["GodMacroCharDB.sessions"],
        "replace": False,
        "take": "theirs",
    }
    yes = make_plan("sv_merge", body)
    site.plans = [yes]
    done = run("sync", "apply")
    _ok(done)
    assert "merge GodMacro.lua into 1/Sandgraal-Rizzen from snapshot" in done.stdout
    assert path.read_bytes() == original
    _committed()
    assert site.marks[-1] == (yes["id"], "applied")
    _ok(run("undo", "--yes"))
    assert tree(flavor) == changed


# ─── addons: pin, install, update ────────────────────────────────────────────


def test_addons_pin_writes_only_battlehoneds_data_folder(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    plan = make_plan("addons_pin", {"addon": "Auctionator", "pinned": True})
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert "pin the addon Auctionator at its installed version" in done.stdout
    assert site.marks == [(plan["id"], "applied")]
    assert tree(flavor) == before
    assert guard.history() == ()
    chosen = install.discover().flavors[0]
    assert [p.folder for p in addonmanager.pins_of(chosen).values()] == ["Auctionator"]
    site.plans = [off := make_plan("addons_pin", {"addon": "Auctionator", "pinned": False})]
    _ok(run("sync", "apply"))
    assert addonmanager.pins_of(chosen) == {}
    assert site.marks[-1] == (off["id"], "applied")


def test_addons_pin_paused_pins_nothing(site: Site, flavor: Path) -> None:
    _grade_paused(site, flavor, make_plan("addons_pin", {"addon": "Auctionator", "pinned": True}))
    assert addonmanager.pins_of(install.discover().flavors[0]) == {}


INSTALL = {"addon": "Questie", "tag": None, "asset": None}
UPDATE = {"addons": ["Questie"], "all": False}


@pytest.mark.parametrize(("kind", "body"), [("addons_install", INSTALL), ("addons_update", UPDATE)])
def test_paused_github_is_not_asked(
    site: Site, flavor: Path, questie: Path, github: Server, kind: str, body: dict[str, Any]
) -> None:
    _grade_paused(site, flavor, make_plan(kind, body))
    assert github.seen == []


@pytest.mark.parametrize(("kind", "body"), [("addons_install", INSTALL), ("addons_update", UPDATE)])
def test_github_is_asked_unasked_and_the_release_installs_through_the_gate(
    site: Site, flavor: Path, questie: Path, github: Server, kind: str, body: dict[str, Any]
) -> None:
    """The site's button is the player's click for the fetch (ADR-0054
    amending ADR-0043 for plans): GitHub is asked with no question here."""
    done = _grade_applied(site, flavor, make_plan(kind, body))
    assert "asks GitHub for the release from this computer" in done.stdout
    assert "Ask GitHub now? yes, as you asked on the site." in done.stderr
    assert github.seen == [QUESTIE_URL, ASSET_URL]


@pytest.mark.parametrize(
    ("kind", "body"),
    [
        ("addons_pin", {"addon": "Constructednotinstalled", "pinned": True}),
        ("addons_install", {**INSTALL, "addon": "Constructednotinstalled"}),
        ("addons_update", {"addons": ["Questie", "Constructednotinstalled"], "all": False}),
    ],
    ids=["pin", "install", "update"],
)
def test_constructed_unknown_addon_is_refused_unasked(
    site: Site, flavor: Path, questie: Path, github: Server, kind: str, body: dict[str, Any]
) -> None:
    before = tree(flavor)
    site.plans = [plan := make_plan(kind, body)]
    done = run("sync", "apply")
    _ok(done)
    assert "no addon folder named Constructednotinstalled" in done.stderr
    assert "Ask GitHub now?" not in done.stderr
    assert github.seen == []
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "refused")]  # the local check refused, told once


# ─── hostile plans ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "path",
    ["../../etc/passwd", "/etc/passwd", "C:/Windows/win.ini", "WTF\\Config.wtf", "WTF/../.."],
    ids=["up", "absolute", "drive", "backslash", "inner-up"],
)
def test_constructed_path_outside_the_game_folder_is_refused_and_reported(
    site: Site, flavor: Path, path: str
) -> None:
    before = tree(flavor)
    plan = make_plan(
        "snap_restore", {"snapshot": "20261201T120000.123456Z-0123abcd", "paths": [path]}
    )
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert "Plan 1 of 1: refused, because" in done.stdout
    assert "passwd" not in done.stdout and "Windows" not in done.stdout
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "refused")]


def test_install_kinds_are_not_fetched_while_the_game_runs(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    site.plans = [make_plan("cvar_set", {"name": "checkAddonVersion", "value": "0"})]
    exe = flavor / "World of Warcraft Classic.app" / "Contents" / "MacOS" / "World of Warcraft"
    _use_table(monkeypatch, FakeProcess(7300, "World of Warcraft", str(exe)))
    before = tree(flavor)
    done = run("sync", "apply")
    assert done.exit_code == 3, (done.stdout, done.stderr)
    assert site.requests == []
    assert tree(flavor) == before


# ─── crew plans that write the game folder (#952 review) ─────────────────────


def _crew_writes(monkeypatch: pytest.MonkeyPatch, *, then_fail: bool) -> None:
    """`crew send` (and `crew rate|note|forget`) write the lab-addon's
    SavedVariables through the write gate, then battlehoned's crew database. Here
    the crew command is a constructed stand-in that makes one real gated
    write (a `cvar set` through its command) and then, with `then_fail`,
    fails as a crew database error would."""
    from battlehoned import cli

    def crew_command(body: Any, **kwargs: Any) -> None:
        cli.cvar_set(
            "checkAddonVersion",
            "0",
            expect=None,
            yes=True,
            root=None,
            flavor=None,
            json_out=False,
        )
        if then_fail:
            raise cli.CliError("the crew database could not be written (constructed)")

    monkeypatch.setattr(cli, "_run_crew_plan", crew_command)


def test_a_crew_plan_that_wrote_through_the_gate_reports_its_snapshot(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _crew_writes(monkeypatch, then_fail=False)
    plan = make_plan("crew_send", {})
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    record = _committed()
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert f"Applied. A snapshot ({record.snapshot_id})" in done.stdout


def test_a_crew_database_failure_after_a_committed_write_counts_as_applied(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The game folder was changed (and can be undone): the plan is applied,
    not refused, and the site hears its snapshot."""
    _crew_writes(monkeypatch, then_fail=True)
    plan = make_plan("crew_send", {})
    site.plans = [plan]
    done = run("sync", "apply")
    _ok(done)
    assert "the crew database could not be written" in done.stderr
    record = _committed()
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert "Plans: 1 applied, 0 refused, 0 left waiting." in done.stdout


def test_a_crew_plan_that_fails_before_any_write_is_refused(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from battlehoned import cli

    def fails(body: Any, **kwargs: Any) -> None:
        raise cli.CliError("no crew book (constructed)")

    monkeypatch.setattr(cli, "_run_crew_plan", fails)
    plan = make_plan("crew_send", {})
    site.plans = [plan]
    _ok(run("sync", "apply"))
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "refused")]
    assert site.snapshots == {}

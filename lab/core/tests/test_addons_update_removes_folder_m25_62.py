"""M25-62: `addons update` removes a dropped folder through the gate, and
`battlehoned undo` and `doctor` follow a record that removed folders.

Constructed: the captured tree copied into `tmp_path` with GitHub replayed,
through `test_cli_addons_install`'s fixtures (user data redirected, no
client in the process table, no socket). Nothing reads or writes a real
install.
"""

# ruff: noqa: F811  (fixtures imported by name)
from __future__ import annotations

from pathlib import Path

from test_cli import runner
from test_cli_addons_install import (
    ADDONS,
    NEW,
    Server,
    _flavor,
    _ok,
    _report,
    _serve,
    game,  # noqa: F401
    github,  # noqa: F401
    idle,  # noqa: F401
    no_network,  # noqa: F401
)

from battlehoned import cli, guard

WITH_INNER = {**NEW, "QuestieDB/Data/npcs.lua": b"-- constructed npcs\n"}


def _without_db() -> dict[str, bytes]:
    out = {k: v for k, v in WITH_INNER.items() if not k.startswith("QuestieDB")}
    out["Questie/Questie.lua"] = b"-- 12.16.1\n"
    return out


def _tree(folder: Path) -> list[str]:
    return sorted(p.relative_to(folder).as_posix() for p in folder.rglob("*"))


def test_constructed_a_dropped_folder_and_its_subfolders_go_and_undo_brings_them_back(
    game: Path, github: Server
) -> None:
    _serve(github, WITH_INNER)
    _ok("addons", "install", "Questie", "--yes")
    db = _flavor(game) / ADDONS / "QuestieDB"
    (db / "Empty").mkdir()  # an empty subfolder the plan does not list
    before = _tree(db)
    assert "Data/npcs.lua" in before and "Empty" in before

    _serve(github, _without_db())
    report = _report(_ok("addons", "install", "Questie", "--yes", "--json"))
    assert {f.folder: f.change for f in report.sources[0].folders}["QuestieDB"] == "remove"
    assert not db.exists(), "the folder and its subfolders are gone"
    record = guard.history()[-1]
    assert set(record.removed_dirs) == {
        f"{ADDONS}/QuestieDB/Data",
        f"{ADDONS}/QuestieDB/Empty",
        f"{ADDONS}/QuestieDB",
    }
    assert record.removed_dirs[-1] == f"{ADDONS}/QuestieDB", "the outer folder goes last"

    plan = runner.invoke(cli.app, ["undo"], input="n\n", terminal_width=200)
    assert "put back folder Interface/AddOns/QuestieDB " in plan.stdout, plan.stdout
    _ok("undo", "--yes")
    assert _tree(db) == before, "undo puts back the folders and the files"

    redo = runner.invoke(cli.app, ["undo"], input="n\n", terminal_width=200)
    assert "remove folder Interface/AddOns/QuestieDB " in redo.stdout, redo.stdout
    _ok("undo", "--yes")
    assert not db.exists(), "undo of the undo removes them again"


def test_constructed_a_plan_that_drops_a_folder_removes_nothing(game: Path, github: Server) -> None:
    _serve(github, WITH_INNER)
    _ok("addons", "install", "Questie", "--yes")
    db = _flavor(game) / ADDONS / "QuestieDB"
    before = _tree(db)
    records = guard.history()

    _serve(github, _without_db())
    shown = runner.invoke(cli.app, ["addons", "install", "Questie"], input="n\n")
    assert "QuestieDB" in shown.stdout, shown.stdout
    assert _tree(db) == before, "a declined plan removes nothing"
    assert guard.history() == records


def test_constructed_doctor_offers_undo_for_a_removal_whose_rollback_did_not_finish() -> None:
    problem = cli._rollback_unfinished("00000001-0123abcd", [], "_x_", paths=0, removed_dirs=1)
    assert "removed folders" in problem
    assert problem.endswith("battlehoned undo --expect 00000001-0123abcd")
    left = cli.LastTransaction(
        id="00000001-0123abcd",
        created_at="2026-12-14T00:00:00.000000Z",
        label="x",
        state="rollback_incomplete",
        paths=0,
        created_dirs=0,
        flavor_folder="_x_",
        paths_left=[],
    )
    assert not cli._offers_undo(left), "positive control: nothing to put back"
    left._removed_dirs = 1
    assert cli._offers_undo(left)
    assert "removed_dirs" not in left.model_dump(), "the doctor report's shape is unchanged"

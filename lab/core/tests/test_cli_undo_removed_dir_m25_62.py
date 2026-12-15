"""CLI grader for M25-62: `wowlab undo` reverses a change that only removed a
folder (M25-62T, from the code review of the guard graders).

`guard` journals a removed folder in `HistoryRecord.removed_dirs`
(`test_guard_remove_dir_m25_62.py`). Today `wowlab undo` reads only `paths`
and `created_dirs` (`cli/_cmd_restore.py`, the "changed no files" early
return and undo's plan text), so a removal-only record would be answered
"changed no files" and never undone. These graders hold the command to what
the gate does: the folder comes back, the plan says so, and the record is
undone like any other. Doctor's view of such a record (`cli/_cmd_doctor.py`)
is M25-62's to align and is not graded here.

Constructed: the captured install `fixtures/macos/` copied into `tmp_path`
through `test_cli_addons_install`'s `game` fixture (user data redirected, no
client in the process table, no socket). The removal is made through
`guard.transaction` against the default store the CLI also uses. Nothing
reads or writes a real install.
"""

# ruff: noqa: F811  (fixtures imported by name)
from __future__ import annotations

import types
from pathlib import Path

import pytest
from test_cli import runner
from test_cli_addons_install import (
    ADDONS,
    _flavor,
    _ok,
    game,  # noqa: F401
    idle,  # noqa: F401
    no_network,  # noqa: F401
)

from wowlab_core import cli, guard

GONE = f"{ADDONS}/QuestieDB"


def _remove_with_the_gate(game: Path) -> str:
    """An empty addon folder, removed through the gate on its own; the id of
    the record that removed it."""
    folder = _flavor(game) / GONE
    folder.mkdir()
    flavor = types.SimpleNamespace(path=_flavor(game), version=None)
    with guard.transaction(flavor, label="constructed: remove QuestieDB") as tx:
        tx.remove_dir(GONE)
    assert not folder.exists()
    record = guard.history()[-1]
    assert tuple(record.removed_dirs) == (GONE,)
    return record.id


@pytest.mark.xfail(strict=True, reason="M25-62 not implemented")
def test_undo_puts_back_a_folder_a_removal_only_change_took_away_constructed(game: Path) -> None:
    removal = _remove_with_the_gate(game)

    plan = runner.invoke(cli.app, ["undo"], input="n\n", terminal_width=200)
    shown = plan.stdout + plan.stderr
    assert "changed no files" not in shown, shown
    assert "QuestieDB" in shown, f"the plan names the folder it puts back: {shown}"
    assert not (_flavor(game) / GONE).exists(), "a declined plan puts nothing back"

    done = _ok("undo", "--yes", "--expect", removal)
    assert "changed no files" not in done.stdout, done.stdout
    folder = _flavor(game) / GONE
    assert folder.is_dir() and not folder.is_symlink()
    assert list(folder.iterdir()) == []
    assert guard.history()[-1].undoes == removal

    _ok("undo", "--yes")
    assert not folder.exists(), "undo of the undo removes it again"

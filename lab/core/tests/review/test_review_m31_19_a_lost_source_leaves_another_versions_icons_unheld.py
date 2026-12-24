# Probe from review of m31/19-talent-data (M31-19); reproduces a second version's icon tables asked again within the hour after the source went away
"""Constructed: `_item_data_behind`, the game check, the state and the
download are replaced, so only `_item_data_update`'s bookkeeping runs.

Two game versions. The source goes away while version A's item tables are
fetched. Version B lacks no item table, but lacks talent tables and icon
tables. Before M31-19 B was marked `failed[B]`, which holds its icons for
the hour. Now only `more:B` is marked (`if tables or not more`), so the
companion's next pass, minutes later, asks the source that was just found
down for B's icon tables: more than one try an hour.
"""

from __future__ import annotations

import types
from pathlib import Path
from typing import Any

import pytest

from battlehoned import sync
from battlehoned.cli import _cmd_sync


def _setup(
    monkeypatch: pytest.MonkeyPatch, behind: dict[str, tuple[list[str], list[str], list[str]]]
) -> list[dict[str, list[str]]]:
    calls: list[dict[str, list[str]]] = []

    def download(missing: dict[str, list[str]], **kw: Any) -> list[str]:
        calls.append(missing)
        stopped = kw.get("stopped")
        if stopped is not None and not stopped:
            stopped.append("down (constructed)")
        return [f"{t} (down)" for names in missing.values() for t in names]

    monkeypatch.setattr(_cmd_sync, "_item_data_behind", lambda root, rows: dict(behind))
    monkeypatch.setattr(_cmd_sync, "_game_closed", lambda root: True)
    monkeypatch.setattr(_cmd_sync, "_setup_download", download)
    monkeypatch.setattr(_cmd_sync, "_tell_talent_data", lambda: None)
    monkeypatch.setattr(sync, "read_state", lambda: types.SimpleNamespace(paused=False))
    return calls


def test_positive_control_without_talent_tables_b_is_held_constructed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls = _setup(monkeypatch, {"A": (["Item"], [], []), "B": ([], [], ["ItemAppearance"])})
    failed: dict[str, float] = {}
    _cmd_sync._item_data_update(None, [], failed)
    calls.clear()
    _cmd_sync._item_data_update(None, [], failed)
    assert calls == []


def test_b_icons_are_held_after_the_source_went_away_constructed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    calls = _setup(
        monkeypatch, {"A": (["Item"], [], []), "B": ([], ["TraitTree"], ["ItemAppearance"])}
    )
    failed: dict[str, float] = {}
    _cmd_sync._item_data_update(None, [], failed)
    calls.clear()
    _cmd_sync._item_data_update(None, [], failed)  # the next pass, within the hour
    assert calls == [], f"asked again within the hour: {calls}; failed = {sorted(failed)}"

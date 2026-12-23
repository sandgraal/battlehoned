# Probe from review of m26/42-level-unknown; reproduces a match already sent with its known level being sent again, level null, once a newer combat log starts.
# ruff: noqa: E402 - imports after the sys.path lines
"""Constructed: `test_recap`'s constructed match lines (CONSTRUCTED, labelled
there).

A match of the current session is summarised with the record's level (29)
and sent final. When the client opens a new combat log (the next session),
the same match now sits in an older log: M26-42 summarises it with level
None. Its `item_key` is the same and its SHA-256 differs, so
`SyncState.is_new` says it is new and sync sends it again. The site's ingest
(`20261215100500_sync_bounds.sql`: `on conflict (player_id, match_id) do
update set ... level = excluded.level ... where ... excluded.status = 'final'
and m.summary is distinct from excluded.summary`) then overwrites the known
level with null. The owner's decision sends unknown-level matches as unknown;
it does not erase a level the site already holds.
"""

from __future__ import annotations

import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS / "parser"))

from _world_lines import log
from test_recap import ME, OWNER_GUID, OWNERS, _match_lines, _write, _wsg

from battlehoned import recap, sync

DEST = "https://example.invalid"
AT = "2026-12-15T00:00:00Z"


def _sent_then_reread(tmp_path: Path, *, newer_log: bool) -> tuple[bool, int | None]:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    (first,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert first.summary is not None and first.summary.level == 29
    assert first.summary.status == "final"
    state = sync.SyncState().with_sent([first.summary], AT, DEST)
    logs = [path]
    if newer_log:
        logs.append(_write(tmp_path, "WoWCombatLog-040126_031630.txt", log()))
    (again,) = recap.matches(logs, OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert again.summary is not None
    assert sync.item_key(again.summary) == sync.item_key(first.summary)
    return state.is_new(again.summary, DEST), again.summary.level


def test_positive_control_same_session_is_not_resent(tmp_path: Path) -> None:
    assert _sent_then_reread(tmp_path, newer_log=False) == (False, 29)


def test_a_sent_known_level_is_not_resent_as_unknown(tmp_path: Path) -> None:
    resent, level = _sent_then_reread(tmp_path, newer_log=True)
    assert not (resent and level is None), (
        "a final match already sent with level 29 is sent again with level None "
        "after a newer log starts; the site's upsert overwrites the level with null"
    )

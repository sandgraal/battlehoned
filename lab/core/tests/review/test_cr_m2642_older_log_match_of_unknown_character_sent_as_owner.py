# Probe from review of m26/42-level-unknown; reproduces an older log's match played by a character with no lab-addon record being summarised (and so sent) as the one opted-in character.
# ruff: noqa: E402 - imports after the sys.path lines
"""Constructed: `test_recap`'s constructed match lines with the player's
GUID and name swapped for another character's (CONSTRUCTED).

`recap._owner` falls back to the only owner when no owner GUID appears in
the match (`len(owners) == 1`). Before M26-42 a match in an older log got no
summary, so that fallback could not send one. Now every older log's match
gets a summary under the record's name, with every figure 0: on an account
with one lab-addon record, the matches the player's other characters played
before the addon was installed are sent as the opted-in character
(ADR-0050: only what the player opted in is sent).
"""

from __future__ import annotations

import sys
from pathlib import Path

TESTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TESTS))
sys.path.insert(0, str(TESTS / "parser"))

from _world_lines import OWNER_NAME, log
from test_recap import ME, OWNER_GUID, OWNERS, _match_lines, _write, _wsg

from battlehoned import recap

OTHER = "Player-9999-0ABCDEF1"


def _older(tmp_path: Path, lines: list[str]) -> recap.RecapMatch:
    older = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    newer = _write(tmp_path, "WoWCombatLog-040126_031630.txt", log())
    (m,) = recap.matches(
        [older, newer], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us"
    )
    return m


def test_positive_control_the_owners_own_older_match_is_summarised(tmp_path: Path) -> None:
    m = _older(tmp_path, _match_lines())
    assert m.summary is not None and m.summary.level is None
    assert m.player.damage > 0


def test_another_characters_older_match_is_not_summarised_as_the_owner(tmp_path: Path) -> None:
    lines = [
        line.replace(OWNER_GUID, OTHER).replace(OWNER_NAME, "Otherchar-Labrealmb")
        for line in _match_lines()
    ]
    m = _older(tmp_path, lines)
    assert m.summary is None, (
        f"a match no owner GUID appears in is summarised as {m.summary.character!r} "
        f"(damage {m.player.damage})"
    )

# Probe from review of m30/08-boss-logging-tooltip; reproduces the oversized-log tail read reporting a rejoined match as a shorter "final" match with part of its figures
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`).

Round 1's fix reads the newest part of a combat log past the recap budget
(`live.tail_start`, `recap.cut(..., start)`). A match whose first zone line
is before the tail's start, and whose log was switched on again in it (a
header, then a zone line on the same battleground: the rejoin `live._stays`
continues), is read from the rejoin's zone line only. `recap.matches` then
gives it as a `final` match with a later start and part of its figures (one
killing blow of two here), where it should be left out or said to be cut.
`battlehoned sync` sends what `recap.matches` gives.

The positive control is the same log read whole: one match, both killing
blows, from its first zone line.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))

from _world_lines import FOE_B, FOE_D, HEADER, OWNER_GUID, _at, log, you_hit, you_kill, zone

from battlehoned import recap, worldpvp

BG = 489
NAME = "Invented Test Valley"
OWNERS: dict[str, str | None] = {OWNER_GUID: None}


def _is_pvp(state: worldpvp.ZoneState) -> bool:
    return state.instance_id == BG


def _log() -> bytes:
    first = [zone(10, instance=BG, name=NAME), you_hit(FOE_D, 15), you_kill(FOE_D, 16)]
    fighting = [you_hit(FOE_B, 20 + n % 50) for n in range(4000)]
    # The log switched on again mid-match (a reconnect): a header, the same place.
    rejoin = [
        _at(HEADER, 75),
        zone(75, instance=BG, name=NAME),
        you_hit(FOE_D, 80),
        you_kill(FOE_D, 81),
        zone(400),
    ]
    return log(*first, *fighting, *rejoin)


@pytest.mark.parametrize("tail", [False, True], ids=["control-read-whole", "tail-read"])
def test_a_match_cut_by_the_tail_is_left_out_or_whole(tmp_path: Path, tail: bool) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    data = _log()
    path.write_bytes(data)
    whole = recap.matches([path], OWNERS, is_pvp=_is_pvp)
    assert len(whole) == 1 and whole[0].player.killing_blows == 2
    if not tail:
        return
    got = recap.matches([path], OWNERS, is_pvp=_is_pvp, max_bytes=len(data) // 10)
    shown = [(m.started_at, m.player.killing_blows) for m in got]
    assert shown in ([], [(whole[0].started_at, 2)]), (
        f"a cut match is given as final with part of its figures: {shown}"
    )

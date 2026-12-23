# Probe from review of m30/08-boss-logging-tooltip; reproduces dungeon visits still pushing the last battleground out of `live.match_recap` when no Map table is cached
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`).

Round 1 fixed `test_m30_08_dungeon_stays_push_the_last_match_out_of_the_live_recap`
with `live._can_be_match`, which rules a stay out only by the map table. With
no table cached (every patch day until `battlehoned db2 fetch Map`, and a new
player), every dungeon stay still counts toward `_MAX_STAYS` (8), and nine
dungeon runs after a battleground on a map the crew book keeps a match on
(`pvp_maps`) still hide it.

The positive control is the same log with the dungeon visits left out.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))

from _world_lines import (
    FOE_A,
    FOE_B,
    FOE_D,
    OWNER_GUID,
    hits_you,
    log,
    you_die,
    you_hit,
    you_kill,
    zone,
)

from battlehoned import live

OWNERS: dict[str, str | None] = {OWNER_GUID: None}
BG = 489
BG_NAME = "Invented Test Valley"
DUNGEON = 33  # Shadowfang Keep's instance id in the macos-71037 fixture


def _session(dungeons: int) -> bytes:
    lines = [
        you_hit(FOE_A, 10),
        zone(100, instance=BG, name=BG_NAME),
        you_hit(FOE_D, 105),
        you_kill(FOE_D, 106),
        hits_you(FOE_B, 110),
        hits_you(FOE_D, 111, overkill=0),
        you_die(112),
        zone(200),
    ]
    t = 300
    for _ in range(dungeons):
        lines.append(zone(t, instance=DUNGEON, name="Shadowfang Keep", difficulty=1))
        lines.append(zone(t + 1200))
        t += 1500
    return log(*lines)


@pytest.mark.parametrize("dungeons", [0, 9], ids=["control-no-dungeon", "nine-no-map-table"])
def test_the_last_battleground_is_still_recapped(tmp_path: Path, dungeons: int) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(_session(dungeons))
    recap = live.match_recap([path], OWNERS, pvp_maps=[BG])
    assert recap is not None, "the battleground's recap is gone after the dungeon runs"
    assert recap.instance_id == BG

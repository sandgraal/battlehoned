# Probe from review of m30/08-boss-logging-tooltip; reproduces dungeon visits, now logged, pushing the last battleground out of `live.match_recap`
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`).

Until M30-08 the lab-addon turned the combat log off in a dungeon or raid,
so a log held no stay there. Since M30-08 every dungeon visit is logged.
`live.match_recap` looks at the newest `_MAX_STAYS` (8) stays that are not
the open world and gives up past them, and a dungeon stay is one of them
(not the open world, by the map table or by its difficulty). Nine dungeon
runs after a battleground, all in the one log the addon now keeps on, and
the battleground's recap is gone.

The positive control is the same log with the dungeon visits left out, as
the old rule logged it: the battleground is recapped.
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

from wowlab_core import live

OWNERS: dict[str, str | None] = {OWNER_GUID: None}
BG = 489
BG_NAME = "Invented Test Valley"
DUNGEON = 33  # Shadowfang Keep's instance id in the macos-71037 fixture
MAPS = {0: 0, BG: 3, DUNGEON: 1}  # constructed map table: world, pvp, party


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


@pytest.mark.parametrize("dungeons", [0, 9], ids=["control-old-rule-no-dungeon-logged", "nine"])
def test_the_last_battleground_is_still_recapped(tmp_path: Path, dungeons: int) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(_session(dungeons))
    recap = live.match_recap([path], OWNERS, pvp_maps=[BG], maps=MAPS)
    assert recap is not None, "the battleground's recap is gone after the dungeon runs"
    assert recap.instance_id == BG

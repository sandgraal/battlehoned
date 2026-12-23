# Probe from review of m28/14-deaths-and-bosses; reproduces a player's name kept in a synced killing hit when the unit's flags say pet/guardian/NPC-controlled.
"""Constructed log (labelled: hostile/boundary input, L8). `deaths.find_deaths`
with `player_names=False` (what `log practice --character`, and so `battlehoned
sync`, uses) decides whose name to drop from the unit flags alone. A unit
with a `Player-` GUID whose flags say "pet" or "guardian" controlled by an
NPC, or "NPC" (as a player mind-controlled by a creature can be flagged), is
classed "npc" and its name, a player's name, is kept; `syncpacket` then lets
it through because it only refuses names whose source is not "npc"."""

from __future__ import annotations

from pathlib import Path

import pytest

from battlehoned import combatlog, deaths

ME = 'Player-9999-00000001,"Me-Realm",0x511,0x0'
FOE = "Player-9998-00000034"
SWING = "0000000000000000,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,150,150,-1,1,0,0,0,nil,nil,nil"


def _killing_name(tmp_path: Path, flags: str) -> str | None:
    lines = [
        "8/2/2027 13:15:10.000-6  COMBAT_LOG_VERSION,20,ADVANCED_LOG_ENABLED,1,"
        "BUILD_VERSION,1.15.0,PROJECT_ID,2",
        f"8/2/2027 13:15:17.000-6  SPELL_CAST_SUCCESS,{ME},0000000000000000,nil,"
        '0x80000000,0x80000000,686,"Shadow Bolt",0x20',
        f'8/2/2027 13:15:18.000-6  SWING_DAMAGE,{FOE},"Somebody-Realm",{flags},0x0,{ME},{SWING}',
        f"8/2/2027 13:15:18.100-6  UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,{ME}",
    ]
    log = tmp_path / "WoWCombatLog-constructed.txt"
    log.write_text("\n".join(lines) + "\n", encoding="utf-8")
    found = deaths.find_deaths(
        combatlog.read_log(log, events=deaths.DEATH_EVENTS), player_names=False
    )
    (death,) = found.deaths
    assert death.killing_hit is not None
    return death.killing_hit.name


def test_positive_control_a_player_flagged_player_loses_the_name_constructed(
    tmp_path: Path,
) -> None:
    assert _killing_name(tmp_path, "0x548") is None


@pytest.mark.parametrize("flags", ["0x1248", "0x2248", "0xa48"])
def test_a_player_guid_never_keeps_its_name_constructed(tmp_path: Path, flags: str) -> None:
    assert _killing_name(tmp_path, flags) is None

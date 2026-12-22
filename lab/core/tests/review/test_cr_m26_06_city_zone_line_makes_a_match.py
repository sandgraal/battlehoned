# Probe from review of m26/06-recap; reproduces a city stay joined to a battleground's instance id cut as a 25-minute match
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`).

Entering a battleground, the Forever client writes the zone line twice,
about 60 ms apart, and the first of the pair names the city the player
queued in with the battleground's instance id. The owner's own log of
2026-12-13 has it:

    12/13/2026 22:24:37.819-6  ZONE_CHANGE,489,"Orgrimmar",0
    12/13/2026 22:24:37.882-6  ZONE_CHANGE,489,"Warsong Gulch",0

and the same pair for Undercity on 12-12 and 12-13. `recap.cut` joins every
consecutive stay with one zone name into a run, and keeps the run when any
stay in it `is_pvp`. The 60 ms "Orgrimmar" stay is on the battleground's
instance id, so the whole time in Orgrimmar before the queue popped (every
earlier "Orgrimmar" stay) becomes one battleground match. On the owner's
install `battlehoned recap` lists three such matches (Orgrimmar 25m27s,
Undercity 35m57s, Undercity 38m19s), each "final" with a match id that the
sync packet would carry.

The positive control is the same log without the time in the city before
the pair: only Warsong Gulch is cut, so the check itself is sound.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))

from _world_lines import log, zone

from battlehoned import recap, worldpvp

WSG = 489
OWNERS: dict[str, str | None] = {"Player-9999-00000001": None}


def _wsg(state: worldpvp.ZoneState) -> bool:
    return state.instance_id == WSG


def _write(tmp_path: Path, *lines: str) -> Path:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(log(*lines))
    return path


def test_a_city_stay_before_the_battleground_is_not_a_match(tmp_path: Path) -> None:
    path = _write(
        tmp_path,
        zone(10, instance=1, name="Orgrimmar"),  # 25 minutes in the city
        zone(1500, instance=WSG, name="Orgrimmar"),  # the first of the pair
        zone(1500, instance=WSG, name="Warsong Gulch"),
        zone(2100, instance=1, name="Orgrimmar"),  # left
    )
    found = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert [m.map_name for m in found] == ["Warsong Gulch"]


def test_control_without_the_city_stay_only_warsong_gulch_is_cut(tmp_path: Path) -> None:
    path = _write(
        tmp_path,
        zone(1500, instance=WSG, name="Orgrimmar"),
        zone(1500, instance=WSG, name="Warsong Gulch"),
        zone(2100, instance=1, name="Orgrimmar"),
    )
    found = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert [m.map_name for m in found] == ["Warsong Gulch"]

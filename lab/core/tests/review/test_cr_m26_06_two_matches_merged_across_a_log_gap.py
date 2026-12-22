# Probe from review of m26/06-recap; reproduces two Warsong Gulch matches cut as one when the log was off between them
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`).

`recap.cut` joins every consecutive `live._stays` stay with the same zone
name into one match, to carry the real `macos-71139` rejoin (`489`, then
`0` after the header, 6 s apart). It does not look at the time between
them. With `/combatlog` off after one match, nothing is written while the
player leaves and waits; switched on in the next Warsong Gulch, the log
writes a header and `ZONE_CHANGE,489,"Warsong Gulch",0`. `live._stays`
starts a new stay there (the header gap is past `REJOIN_SECONDS`), but
`cut` joins it to the earlier match: one "match" spanning both, and both
scoreboards fall in its window.

The positive control is the same two matches with the exit line of the
first written: two matches are cut.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))

from _world_lines import HEADER, log, stamp, zone

from battlehoned import recap, worldpvp

WSG = 489
OWNERS: dict[str, str | None] = {"Player-9999-00000001": None}


def _wsg(state: worldpvp.ZoneState) -> bool:
    return state.instance_id == WSG


def _header(seconds: int) -> str:
    return stamp(seconds) + HEADER[HEADER.index("  ") :]


def _write(tmp_path: Path, *lines: str) -> Path:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(log(*lines))
    return path


def test_two_matches_with_the_log_off_between_are_two(tmp_path: Path) -> None:
    path = _write(
        tmp_path,
        zone(100, instance=WSG, name="Warsong Gulch"),
        # /combatlog off at about 700 s; the exit and the city are not logged.
        _header(5000),  # /combatlog on again in the next match, 70 min later
        zone(5000, instance=WSG, name="Warsong Gulch"),
        zone(5700, instance=1, name="Orgrimmar"),
    )
    found = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert len(found) == 2, [(m.map_name, m.duration_seconds) for m in found]


def test_control_with_the_exit_written_two_matches_are_cut(tmp_path: Path) -> None:
    path = _write(
        tmp_path,
        zone(100, instance=WSG, name="Warsong Gulch"),
        zone(700, instance=1, name="Orgrimmar"),
        _header(5000),
        zone(5000, instance=WSG, name="Warsong Gulch"),
        zone(5700, instance=1, name="Orgrimmar"),
    )
    found = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert len(found) == 2

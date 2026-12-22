# Probe from review of m30/08-boss-logging-tooltip; reproduces a tail read starting between two reconnects of one match giving a later "final" match with part of its kills
"""Constructed (L8: boundary inputs, labelled; built from `_world_lines`;
the rejoin's shape, a header then `ZONE_CHANGE` on the battleground's id
and on 0 at the same time, is the real `macos-71139` one).

Round 2 leaves out the first stay of a tail read (`live._stays(log,
start)`), so one reconnect inside the tail no longer gives a short match.
With two reconnects in one match, a tail that starts after the first
reconnect's zone lines and before the second leaves out only the stay it
lands in; the second reconnect's stay is read as a match of its own:
`recap.matches` gives it as `final`, starting at the second reconnect, with
2 of the 3 killing blows the whole read gives from the first reconnect.

The positive control is a tail starting before the first reconnect's
header: nothing is given that the whole read does not give.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))

from _world_lines import FOE_B, FOE_D, HEADER, OWNER_GUID, _at, log, you_hit, you_kill, zone

from battlehoned import recap, worldpvp

BG = 489
NAME = "Warsong Gulch"
OWNERS: dict[str, str | None] = {OWNER_GUID: None}


def _is_pvp(state: worldpvp.ZoneState) -> bool:
    return worldpvp.in_match(state, [BG])


def _rejoin(t: int) -> list[str]:
    return [
        _at(HEADER, t),
        zone(t, instance=BG, name=NAME),
        zone(t, instance=0, name=NAME),
        you_hit(FOE_D, t + 2),
        you_kill(FOE_D, t + 3),
    ]


def _log() -> bytes:
    first = [zone(10, instance=BG, name=NAME), you_hit(FOE_D, 15), you_kill(FOE_D, 16)]
    fighting = [you_hit(FOE_B, 20 + n % 50) for n in range(400)]
    between = [you_hit(FOE_B, 80 + n % 5) for n in range(5)]
    return log(
        *first,
        *fighting,
        *_rejoin(75),
        *between,
        *_rejoin(90),
        *between,
        *_rejoin(100),
        you_hit(FOE_B, 105),
        zone(2000),
    )


@pytest.mark.parametrize(
    "where", ["before-first-rejoin", "between-rejoins"], ids=["control", "between"]
)
def test_a_tail_never_gives_a_match_the_whole_read_does_not(tmp_path: Path, where: str) -> None:
    data = _log()
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(data)
    whole = {
        (m.started_at, m.player.killing_blows)
        for m in recap.matches([path], OWNERS, is_pvp=_is_pvp)
    }
    if where == "before-first-rejoin":
        line_start = data.index(_at(HEADER, 75).encode())
    else:
        line_start = data.index(you_hit(FOE_B, 80).encode())
    # The tail starts at the line after the one holding byte `line_start - 1`.
    budget = len(data) - (line_start - 1)
    got = recap.matches([path], OWNERS, is_pvp=_is_pvp, max_bytes=budget)
    extra = [
        (m.started_at, m.status, m.player.killing_blows)
        for m in got
        if (m.started_at, m.player.killing_blows) not in whole
    ]
    assert extra == [], (
        f"the tail gave a match the whole read does not: {extra}; whole {sorted(whole)}"
    )

# Probe from review of m20/19-auto-combat-log; reproduces `/battlehoned combatlog off` typed in a fight leaving `fighting` stuck (readBack must set `fighting = inCombatNow()` on resume), so a later `on` checks nothing; since M30-08 the observable is a log that is off in a raid group not turning on in a dungeon
"""M20-19 fix round 2, as changed by M30-08: `/battlehoned combatlog on` asks for
a check at once (Core.lua's `wake`, out of combat), and `readBack` sets
`waiting` and `fighting = inCombatNow()` on resume. While paused, `gather`
returns before `run`, so PLAYER_REGEN_ENABLED never clears `fighting`.
Paused in a fight, the flag stays true after it. Resumed later out of
combat, `run("enter")` sees `fighting` and only sets `waiting`.

Until M30-08 the observable was the addon's own log staying on in a
dungeon. Every instance wants the log on now, so the observable is the
reverse: the player is in a raid group in the open world (log off, the
owner's rule of 2026-11-22), pauses in a fight, goes through a loading
screen into a dungeon, and types `on` out of combat. The check must run at
once and turn the log on; with `fighting` stuck it waits for a pull to end.

The control: the same pause and resume made out of combat turns the log
on in the dungeon at once.

Played through the grader's line-for-line model (`Switch`, pinned to the
Lua by text and SHA-256). Constructed scenario; no Lua is run.
"""

from __future__ import annotations

import importlib
import sys
from pathlib import Path
from types import ModuleType

import pytest

REPO = Path(__file__).resolve().parents[4]
ADDON_TESTS = REPO / "tests" / "addon"


def _model() -> ModuleType:
    if str(ADDON_TESTS) not in sys.path:
        sys.path.insert(0, str(ADDON_TESTS))
    return importlib.import_module("test_m20_19_combatlog")


@pytest.mark.parametrize(
    "in_fight", [False, True], ids=["control-paused-out-of-combat", "paused-in-a-fight"]
)
def test_on_in_a_dungeon_turns_its_own_log_off(in_fight: bool) -> None:
    m = _model()
    s = m.Switch(m.Client())
    s.login()
    assert s.c.log is True and s.mine
    s.c.raid = True  # a raid group in the open world: off
    s.fire("GROUP_ROSTER_UPDATE")
    assert s.c.log is False
    if in_fight:
        s.fire("PLAYER_REGEN_DISABLED")
        s.command_switch(False)  # /battlehoned combatlog off, in the fight
        s.fire("PLAYER_REGEN_ENABLED")
    else:
        s.command_switch(False)  # /battlehoned combatlog off
    s.c.instance = True  # a loading screen into a dungeon, paused
    s.fire("PLAYER_ENTERING_WORLD")
    s.advance(m.FIRST_DELAY + 5)
    assert s.c.log is False  # paused: left as it is
    s.command_switch(True)  # /battlehoned combatlog on, out of combat
    assert s.c.log is True, "`on` out of combat checked nothing: `fighting` stayed set"

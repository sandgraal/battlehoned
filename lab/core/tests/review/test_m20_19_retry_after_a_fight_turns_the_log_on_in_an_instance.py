# Probe from review of m20/19-auto-combat-log; reproduces a switch refused in combat being retried at the fight's end inside an instance, turning the log on there ("combat in the open world") before the owed check turns it off
"""M20-19 fix round, as changed by M30-08: a switch the game refuses in
combat is counted and retried when the fight ends (`run`'s `calm` branch:
the owed check first, then `if retry then retry = false resume() end`). A
fight that ends inside an instance the player entered during it used to turn
the log on there with the reason "combat in the open world" and then off
again (two chat lines, two counted switches), which the rule of that day
(instances off) never meant. Since M30-08 an instance wants the log on: the
owed check turns it on once, with the place's reason, and the retry finds
nothing to do.

The control: the same refused fight ending in the open world turns the log
on once, as the retry means to, with "combat in the open world".

Played through the grader's line-for-line model (`Switch`, pinned to the
Lua by text and SHA-256); the stub client refuses only while in combat.
Constructed scenario; no Lua is run.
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


@pytest.mark.parametrize("into", [None, "instance"], ids=["control-world", "instance"])
def test_a_retried_switch_is_made_once_with_the_places_reason(into: str | None) -> None:
    m = _model()
    s = m.Switch(m.Client())
    s.login()
    s.advance(m.IDLE_MINUTES * 60)  # idled off in the open world
    assert s.c.log is False
    s.c.obeys = False  # the game refuses the switch in combat [verify]
    s.fire("PLAYER_REGEN_DISABLED")
    assert s.c.log is False
    if into == "instance":
        s.c.instance = True
        s.fire("ZONE_CHANGED_NEW_AREA")
    s.c.obeys = True
    s.fire("PLAYER_REGEN_ENABLED")
    assert s.c.log is True
    # [on, off (idle), refused on] came before; one switch on after the fight.
    after_fight = s.c.switch_calls[3:]
    assert after_fight == [True], (after_fight, s.c.chat[-2:])
    if into is None:
        assert s.c.chat[-1] == f"combat log on ({m.WHY_COMBAT})."
    else:
        assert s.c.chat[-1] == f"combat log on ({m.WHY_INSTANCE})."
        assert s.c.chat.count(f"combat log on ({m.WHY_COMBAT}).") == 0

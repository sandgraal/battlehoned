# Probe from review of m30/08-boss-logging-tooltip; reproduces the line-for-line model turning the log on where CombatLog.lua's `check` returns (place unknown: no IsInRaid outside an instance)
"""Constructed scenario through the grader's model (`Switch`); no Lua is run.

Round 2 makes `place()` ask `IsInRaid` only outside an instance and return
nil when it is missing there. CombatLog.lua's `check` then returns at
`if where == nil then return end` (pinned by SHA-256 as `check`), and
nothing is switched. The model's `place` returns None in that case too,
but its `check` has no such return: `want(trigger, None)` reads None as an
instance and turns the log on, with the chat line "combat log on (open
world)". So the model is not the pinned Lua line for line, and a scenario
played through it can pass where the addon would do something else.

The positive control: the same login with IsInRaid present turns the log on
in the open world, as the Lua does.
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


def test_the_lua_check_returns_on_an_unknown_place() -> None:
    source = (ADDON_TESTS.parents[1] / "lab" / "addon" / "Battlehoned" / "CombatLog.lua").read_text(
        encoding="utf-8"
    )
    body = source[source.index("local function check(") :]
    body = body[: body.index("\nend\n")]
    assert "local where = place()\n    if where == nil then\n        return\n    end" in body


@pytest.mark.parametrize("has_raid_fn", [True, False], ids=["control-isinraid", "no-isinraid"])
def test_login_in_the_world(has_raid_fn: bool) -> None:
    m = _model()
    s = m._switch(has_raid_fn=has_raid_fn)
    s.login()
    if has_raid_fn:
        assert s.c.switch_calls == [True]
        return
    # The Lua's check returns before `want`: the log is not touched.
    assert s.c.switch_calls == [], (s.c.switch_calls, s.c.chat)

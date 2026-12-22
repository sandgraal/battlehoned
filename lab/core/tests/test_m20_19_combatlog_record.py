"""The reader side of M20-19: the lab-addon's combat-log switch writes
`BattlehonedCharDB.combatlog` (schema 5); `char show` prints what it last did and
nothing the log holds.

CONSTRUCTED INPUT: each record is the M20-16 test's constructed schema-5
record (the real 70450 schema-4 record with the schema-5 keys added the way
`lab/addon/Battlehoned/` writes them), with a `combatlog` record shaped as
CombatLog.lua's `record()` writes it. Every name, realm and GUID is invented.
"""

from __future__ import annotations

from typing import Any

import pytest
import test_m20_16_schema_5_first_run as m16

from battlehoned import labaddon

# 2026-11-22 18:03:00 UTC.
AT = 1795370580


def _raw(**combatlog: object) -> dict[str, Any]:
    raw = m16._raw()
    raw["combatlog"] = {
        "idle_minutes": 10,
        "switches": 3,
        "last_at": AT,
        "last_to": "off",
        "last_why": "entered an instance",
        "mine": False,
        "log_on": False,
        "hands_off": False,
        "advanced": True,
        "events_unregistered": {},
        **combatlog,
    }
    return raw


def test_constructed_the_record_is_read_and_shown() -> None:
    char = m16._char(_raw())
    assert isinstance(char, labaddon.CharDBV5)
    assert isinstance(char.combatlog, labaddon.CombatLog)
    assert char.combatlog.switches == 3
    assert labaddon.unknown_keys(char) == []
    lines = labaddon.describe(char)
    at = lines.index(
        "Combat-log switch: 3 switches made, idle time 10 min; the last turned the log off "
        "at 2026-11-22 18:03 UTC (entered an instance)"
    )
    assert lines[at + 1] == "  the log was off at its last check"


def test_constructed_its_own_log_and_the_setting_off() -> None:
    raw = _raw(last_to="on", last_why="open world", mine=True, log_on=True, advanced=False)
    lines = labaddon.describe(m16._char(raw))
    assert (
        "  the log was on at its last check; turned on by Battlehoned; Advanced Combat Logging was off"
        in lines
    )


def test_constructed_a_log_not_its_own_and_hands_off() -> None:
    lines = labaddon.describe(m16._char(_raw(log_on=True, mine=False)))
    assert (
        "  the log was on at its last check; not turned on by Battlehoned, so Battlehoned leaves it on"
        in lines
    )
    lines = labaddon.describe(m16._char(_raw(hands_off=True)))
    assert any(
        "turned off outside Battlehoned, so Battlehoned left it off that session" in x
        for x in lines
    )
    # The log is the game's, for every character: no claim about who did it.
    assert not any("you turned" in x or "by you" in x for x in lines)


def test_constructed_dormant_paused_and_refused_in_combat() -> None:
    raw = _raw(dormant="LoggingCombat missing: the combat log is not switched")
    char = m16._char(raw)
    assert isinstance(char, labaddon.CharDBV5)
    assert isinstance(char.combatlog, labaddon.CombatLog)
    lines = labaddon.describe(char)
    assert any(
        "it stopped switching that session: LoggingCombat missing: the combat log is not switched"
        in x
        for x in lines
    )
    assert any(x.startswith("Combat-log switch: 3 switches made") for x in lines)
    lines = labaddon.describe(m16._char(_raw(paused=True)))
    assert any(
        x.startswith("Combat-log switch: off (/battlehoned combatlog off); 3 switches")
        for x in lines
    )
    lines = labaddon.describe(m16._char(_raw(refused_in_combat=2)))
    assert any(
        "the game refused 2 switches in combat (each tried again after the fight)" in x
        for x in lines
    )


def test_constructed_switched_off_is_an_absent_record() -> None:
    raw = m16._raw()
    raw["combatlog"] = {"absent": labaddon.SWITCHED_OFF}
    raw["skip"] = ["combatlog"]
    char = m16._char(raw)
    assert isinstance(char, labaddon.CharDBV5)
    assert isinstance(char.combatlog, labaddon.AbsentSection)
    assert labaddon.skip_known(char) == (["combatlog"], [])
    assert any(x.startswith("Combat-log switch: ") for x in labaddon.describe(char))


@pytest.mark.parametrize("at", [2**53, -(2**53)])
def test_constructed_a_last_switch_time_out_of_range_is_shown_not_raised(at: int) -> None:
    lines = labaddon.describe(m16._char(_raw(last_at=at)))
    assert any("the last turned the log off at a time that cannot be read" in x for x in lines)


def test_constructed_a_file_without_the_switch_prints_no_line() -> None:
    raw = m16._raw()
    raw.pop("combatlog", None)
    lines = labaddon.describe(m16._char(raw))
    assert not any("Combat-log switch" in x for x in lines)


@pytest.mark.parametrize(
    "field,value",
    [
        ("last_to", "sideways"),
        ("switches", -1),
        ("idle_minutes", 0),
        ("idle_minutes", 121),
        ("mine", 1),
        ("last_why", "line\nbreak"),
        ("refused_in_combat", -1),
        ("paused", "yes"),
    ],
)
def test_constructed_a_value_out_of_shape_is_refused(field: str, value: object) -> None:
    with pytest.raises(labaddon.LabAddonError):
        m16._char(_raw(**{field: value}))


# ─── M30-08: the boss fights ────────────────────────────────────────────────


def _boss(**fields: object) -> dict[str, object]:
    return {"id": 2625, "name": "Test Boss", "difficulty": 8, "size": 5, **fields}


def test_constructed_a_file_with_boss_fights_is_read_and_shown() -> None:
    bosses = [
        _boss(started_at=AT - 300, ended_at=AT - 60, success=False),
        _boss(started_at=AT - 50, ended_at=AT, success=True, killed=True),
    ]
    char = m16._char(_raw(bosses=bosses, last_to="on", last_why="entered a dungeon"))
    assert isinstance(char, labaddon.CharDBV5)
    assert isinstance(char.combatlog, labaddon.CombatLog)
    assert [b.id for b in char.combatlog.bosses or []] == [2625, 2625]
    assert labaddon.unknown_keys(char) == []
    lines = labaddon.describe(char)
    assert any(
        "boss fights kept: 2 (1 kill, 1 wipe, 0 unfinished), the last at 2026-11-22 18:03 UTC, "
        "as of the last logout or /reload" in x
        for x in lines
    )
    assert any("(entered a dungeon)" in x for x in lines)


def test_constructed_unfinished_boss_fights_are_named_so_the_numbers_add_up() -> None:
    bosses = [
        _boss(started_at=AT - 90, ended_at=AT - 60, success=True),
        _boss(started_at=AT - 50, ended_at=AT - 40, success=False),
        _boss(started_at=AT - 30),  # a /reload or logout mid-fight: no end seen
        {"id": 9, "ended_at": AT},  # an end with no answer
    ]
    lines = labaddon.describe(m16._char(_raw(bosses=bosses)))
    assert any("boss fights kept: 4 (1 kill, 1 wipe, 2 unfinished)" in x for x in lines)


def test_constructed_a_boss_entry_with_only_what_a_missed_start_leaves() -> None:
    """A /reload mid-fight leaves an end with no start; a kill event alone
    has no times but its own."""
    char = m16._char(_raw(bosses=[{"id": 9, "ended_at": AT, "success": True}, {"id": 11}]))
    assert isinstance(char, labaddon.CharDBV5)
    assert isinstance(char.combatlog, labaddon.CombatLog)
    first, second = char.combatlog.bosses or []
    assert first.started_at is None and first.success is True and second.ended_at is None
    assert labaddon.unknown_keys(char) == []


def test_constructed_a_record_from_before_the_boss_list_reads_as_it_did() -> None:
    """The M20-19 record (old off reasons, no `bosses`) is read as before and
    prints no boss line."""
    for why in ("entered an instance", "in a raid group"):
        char = m16._char(_raw(last_why=why))
        assert isinstance(char, labaddon.CharDBV5)
        assert isinstance(char.combatlog, labaddon.CombatLog)
        assert char.combatlog.bosses is None and char.combatlog.last_why == why
        assert not any("boss fights" in x for x in labaddon.describe(char))


@pytest.mark.parametrize(
    "boss",
    [
        {"name": "no id"},
        {"id": "7"},
        {"id": 7, "success": 1},
        {"id": 7, "killed": "yes"},
        {"id": 7, "size": True},
        {"id": 7, "name": "bell\x07"},
    ],
)
def test_constructed_a_boss_entry_out_of_shape_is_refused(boss: dict[str, object]) -> None:
    with pytest.raises(labaddon.LabAddonError):
        m16._char(_raw(bosses=[boss]))


def test_constructed_more_boss_fights_than_the_addon_keeps_is_refused() -> None:
    ok = [{"id": n} for n in range(labaddon.MAX_BOSS_FIGHTS)]
    assert m16._char(_raw(bosses=ok)) is not None
    with pytest.raises(labaddon.LabAddonError):
        m16._char(_raw(bosses=[*ok, {"id": 999}]))

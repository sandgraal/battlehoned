"""M25-73: `char gear --json` and `char twink --json` carry the kept gear
section's own time, and nothing for a section that was not kept.

CONSTRUCTED INPUT: the M25-72 test's constructed schema-5 record.
"""

from __future__ import annotations

from typing import Any

import test_m20_16_schema_5_first_run as m16
import test_m20_17_logout_gather as m17

from battlehoned import labaddon, renderplan
from battlehoned.cli import _cmd_char

EARLIER = 1797789600


def _char(*kept: dict[str, Any]) -> labaddon.CharDBV5:
    raw = m17._raw()
    raw["gathered"] = [{"section": "identity", "at": m17.NOON}, *kept]
    return m16._char(raw)


def test_constructed_a_kept_gear_section_carries_its_own_time_in_ns() -> None:
    char = _char({"section": "gear", "at": EARLIER, "kept": True})
    assert _cmd_char._kept_gear_fields(char) == (True, EARLIER * 10**9)


def test_constructed_unkept_gear_and_other_kept_sections_leave_the_fields_empty() -> None:
    assert _cmd_char._kept_gear_fields(_char()) == (None, None)
    spec_only = _char({"section": "spec", "at": EARLIER, "kept": True})
    assert _cmd_char._kept_gear_fields(spec_only) == (None, None)


def test_the_report_fields_are_optional_and_default_to_none() -> None:
    for model in (_cmd_char.CharGearReport, _cmd_char.CharTwinkReport):
        for name in ("gear_kept", "gear_gathered_at_ns"):
            assert model.model_fields[name].default is None


def test_constructed_a_time_no_date_holds_reads_as_an_unknown_date() -> None:
    """A damaged or edited record's `at` past year 9999 must not raise."""
    char = _char({"section": "gear", "at": 10**13, "kept": True})
    note = labaddon.kept_note(char, ("gear",))
    assert note is not None and "gear (gathered an unknown date," in note
    assert any("an unknown date" in line for line in labaddon._gathered_lines(char))
    assert renderplan._kept_gear_time(char) is None
    assert _cmd_char._kept_gear_fields(char) == (True, 10**13 * 10**9)

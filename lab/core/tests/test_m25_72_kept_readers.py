"""M25-72 review round 1: every reader that dates or versions a section
treats one the addon kept from an earlier session by its own `gathered`
entry, never by the file's time or the top-level `client` (the writing
session's).

CONSTRUCTED INPUT: the M20-17 test's constructed schema-5 record with
`gathered` entries as the addon writes them. Every name is invented.
"""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import test_m20_16_schema_5_first_run as m16
import test_m20_17_logout_gather as m17

from wowlab_core import labaddon, renderplan
from wowlab_core.cli import _kept_note_at, _say_kept_sections

EARLIER = 1797789600  # 2026-12-20 18:00:00 UTC
OLD_BUILD = "11.2.0.71500"


def _char(*kept: dict[str, Any]) -> labaddon.CharDBV5:
    raw = m17._raw()
    raw["client"] = {"version": "11.2.5", "build": "71542", "interface": 110205}
    raw["gathered"] = [{"section": "identity", "at": m17.NOON}, *kept]
    return m16._char(raw)


def test_constructed_a_record_that_kept_nothing_dates_and_versions_as_before() -> None:
    char = _char()
    assert labaddon.kept_entry(char, "gear") is None
    assert labaddon.section_build(char, "talents.class") == labaddon.client_build(char)
    assert labaddon.section_gathered_at(char, "gear") is None
    assert labaddon.kept_note(char, ("gear", "spec")) is None


def test_constructed_a_kept_section_has_its_own_build_not_the_writing_sessions() -> None:
    char = _char({"section": "talents.class", "at": EARLIER, "kept": True, "build": OLD_BUILD})
    written_by = labaddon.client_build(char)
    assert written_by == "11.2.5.71542"
    # The build changed between the sessions: the section's is the older one.
    assert labaddon.section_build(char, "talents.class") == OLD_BUILD != written_by
    # Another section of the same file, not kept, is the writing session's.
    assert labaddon.section_build(char, "gear") == written_by


def test_constructed_kept_with_no_build_recorded_is_unknown() -> None:
    char = _char({"section": "talents.class", "at": EARLIER, "kept": True})
    assert labaddon.section_build(char, "talents.class") is None


def test_constructed_the_kept_note_names_the_section_its_time_and_build() -> None:
    char = _char(
        {"section": "gear", "at": EARLIER, "kept": True, "build": OLD_BUILD},
        {"section": "spec", "at": EARLIER, "kept": True},
    )
    note = labaddon.kept_note(char, ("gear", "spec", "talents.class"))
    assert note is not None
    assert f"gear (gathered 2026-12-20 18:00:00 UTC, client build {OLD_BUILD} then)" in note
    assert "spec (gathered 2026-12-20 18:00:00 UTC, client build unknown)" in note
    assert "talents.class" not in note
    assert "time above is the file's, not theirs" in note


def test_constructed_the_say_helper_prints_only_for_a_kept_section(
    capsys: pytest.CaptureFixture[str],
) -> None:
    _say_kept_sections(_char(), ("gear",))
    assert capsys.readouterr().out == ""
    _say_kept_sections(_char({"section": "gear", "at": EARLIER, "kept": True}), ("gear",))
    assert "Kept from an earlier session" in capsys.readouterr().out


def test_constructed_a_missing_or_absent_record_file_says_nothing(tmp_path: Path) -> None:
    assert _kept_note_at(None, ("gear",)) is None
    assert _kept_note_at(str(tmp_path / "none.lua"), ("gear",)) is None


def test_constructed_kept_gear_is_dated_by_its_own_gather_time() -> None:
    kept = _char({"section": "gear", "at": EARLIER, "kept": True, "build": OLD_BUILD})
    assert renderplan._kept_gear_time(kept) == datetime.fromtimestamp(EARLIER, tz=UTC)
    assert renderplan._kept_gear_time(_char()) is None

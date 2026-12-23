"""A nonsense timestamp in a saved record must not raise when the record is
described (hostile input, CONSTRUCTED: the M25-72 constructed schema-5 record
with its times replaced)."""

from __future__ import annotations

from typing import Any

import pytest
import test_m20_16_schema_5_first_run as m16
import test_m20_17_logout_gather as m17

from battlehoned import labaddon

# The model bounds a number to +-2**53; none of these is a time a date holds.
HOSTILE = [10**13, 10**15, 2**53, -(2**53), -(10**13)]


def _char(written_at: int, *gathered: dict[str, Any]) -> labaddon.CharDBV5:
    raw = m17._raw()
    raw["written_at"] = written_at
    raw["gathered"] = [{"section": "identity", "at": m17.NOON}, *gathered]
    return m16._char(raw)


@pytest.mark.parametrize("bad", HOSTILE)
def test_constructed_a_nonsense_written_time_reads_as_words(bad: int) -> None:
    lines = labaddon.describe(_char(bad))
    assert any(line.startswith("Written: a time that cannot be read") for line in lines)


@pytest.mark.parametrize("bad", HOSTILE)
def test_constructed_a_nonsense_gather_time_reads_as_words(bad: int) -> None:
    char = _char(
        m17.NOON,
        {"section": "gear", "at": bad},
        {"section": "spec", "at": bad, "again_at_logout": "talents", "at_logout": False},
    )
    lines = labaddon._gathered_lines(char)
    assert lines[0].startswith("Gathered (UTC):")
    assert "gear a time that cannot be read" in lines[0]
    assert any("the rest as gathered at a time that cannot be read" in x for x in lines)

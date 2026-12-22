"""M25-72: the reader's side of a section kept from an earlier session.

CONSTRUCTED INPUT: the M20-17 test's constructed schema-5 record with the
`gathered` entries the addon writes for a kept section (`kept`, `build`).
Every name and GUID is invented.
"""

from __future__ import annotations

from typing import Any

import pytest
import test_m20_16_schema_5_first_run as m16
import test_m20_17_logout_gather as m17

from wowlab_core import labaddon

# 2026-12-20 18:00:00 UTC.
EARLIER = 1797789600


def _raw() -> dict[str, Any]:
    raw = m17._raw()
    raw["gathered"] = [
        {"section": "gear", "at": EARLIER, "kept": True, "build": "71542"},
        {"section": "actionbars", "at": EARLIER + 5, "kept": True, "at_logout": True},
        {"section": "identity", "at": m17.NOON},
    ]
    return raw


def test_constructed_a_kept_section_is_named_with_its_date_and_build() -> None:
    lines = labaddon.describe(m16._char(_raw()))
    kept = next(x for x in lines if "Kept from an earlier session" in x)
    assert "gear (gathered 2026-12-20 18:00:00 UTC, client build 71542 then)" in kept
    assert "actionbars (gathered 2026-12-20 18:00:05 UTC, itself a read at logout)" in kept
    assert "identity" not in kept
    assert any("writing session's" in x and "another build" in x for x in lines)
    assert (
        "Gathered (UTC): gear 2026-12-20 18:00:00, actionbars 2026-12-20 18:00:05, "
        "identity 12:00:00"
    ) in lines
    # A kept read at logout is not listed as gathered at logout this session.
    assert not any("Gathered at logout" in x for x in lines)


def test_constructed_a_file_without_the_mark_reads_as_before() -> None:
    raw = m17._raw()
    lines = labaddon.describe(m16._char(raw))
    assert not any("Kept from an earlier session" in x for x in lines)
    assert "Gathered (UTC): gear 12:00:00, actionbars 12:01:00" in lines


@pytest.mark.parametrize("field,value", [("kept", 1), ("kept", "yes"), ("build", 71542)])
def test_constructed_a_mark_of_the_wrong_type_is_refused(field: str, value: object) -> None:
    raw = _raw()
    raw["gathered"][0][field] = value
    with pytest.raises(labaddon.LabAddonError):
        m16._char(raw)

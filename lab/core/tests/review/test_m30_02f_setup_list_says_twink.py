# Probe from review of m30/02-setup-followups; reproduces the setup "short list of everything" naming the report "char twink"
"""Constructed: the short readable list `battlehoned setup` prints before "Send
this?" (answer yes to "Show a short list of everything first?") names each
report by its stored kind, so a player reads "char twink" during setup. The
branch's item 1 asks for no "twink" in anything a player reads during setup,
sync or the companion; the stored kind stays."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from battlehoned import syncpacket
from battlehoned.cli import _cmd_sync


def _packets(kind: str) -> list[Any]:
    item = syncpacket.ReportItem.model_construct(
        kind=kind, character=SimpleNamespace(name="Sandgraal")
    )
    return [SimpleNamespace(items=[item])]


def test_positive_control_a_report_kind_is_listed_constructed() -> None:
    lines = _cmd_sync._packet_readable(_packets("char show"))
    assert any("char show" in line for line in lines)


def test_the_setup_list_never_says_twink_constructed() -> None:
    lines = _cmd_sync._packet_readable(_packets("char twink"))
    assert lines  # the report is listed
    assert not any("twink" in line.lower() for line in lines), lines

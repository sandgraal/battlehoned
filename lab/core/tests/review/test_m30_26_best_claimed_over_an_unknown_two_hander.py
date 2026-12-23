# Probe from review of m30/26-two-hander-ranking; reproduces the main hand called "best" (no step) while a two-hander that may be an upgrade has an unknown gain behind an unscored off hand
"""Constructed. Worn: a main hand scoring 3 and an off hand with no table row.
Candidates: the worn one-hander (3), another one-hander (2) and a two-hander
(15). The two-hander beats the pair whenever the off hand is worth less than
12, so nothing known says the worn main hand is as good as every candidate.

On main, `top=1` said `not_scored`; the branch says `best` at every `top`,
and below `top=3` it also drops the two-hander from the list.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import test_twink_sides as t

from battlehoned import twink

UNSCORED = 999


@pytest.mark.parametrize("top", [1, 2, 5])
def test_no_best_verdict_over_a_two_hander_of_unknown_gain_constructed(top: int) -> None:
    items = [
        t._item(1, t.ONE_HAND, 300),
        t._item(2, t.ONE_HAND, 200),
        t._item(3, t.TWO_HAND, 1500),
    ]
    slot = t._slot(t._panel(items, {16: 1, 17: UNSCORED}, top=top), 16)
    assert slot.verdict != "best", (top, slot.gap_words)


def test_positive_control_best_stands_with_no_two_hander_constructed() -> None:
    items = [t._item(1, t.ONE_HAND, 300), t._item(2, t.ONE_HAND, 200)]
    panel = t._panel(items, {16: 1, 17: UNSCORED}, top=1)
    slot = t._slot(panel, 16)
    assert slot.verdict == "best"
    assert [c for c in twink.next_steps(panel) if c.slot == 16] == []

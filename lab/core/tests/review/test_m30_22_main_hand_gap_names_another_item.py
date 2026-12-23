# Probe from review of m30/22-gear-sides; reproduces the main hand's gap coming from a candidate that is not its first (the "best" the site and --all show)
"""CONSTRUCTED INPUT: made-up items on the two-hand boundary (M30-22).

Worn: a one-hander (3) and an off hand (9), 12 together. Candidates: a
two-hander scoring 15 (adds 3 over both hands) and a one-hander scoring 10
(adds 7 over the worn one-hander). The site (`web/src/lib/character.ts`
`twinkView`, `readiness.ts`) and `char upgrades --all` show `candidates[0]`
as the best beside the slot's `gap`, so the two must be the same item: with
the hands compared as a pair the list is ordered by gain (the conductor's
decision of 2026-12-23), so the one-hander comes first and carries the gap.
Before the fix the two-hander was listed first beside the one-hander's 7.
"""

from __future__ import annotations

import csv
from pathlib import Path

from battlehoned import gear, twink

WAGO = Path(__file__).resolve().parents[1] / "fixtures" / "wago"
ONE_HAND, TWO_HAND, OFF_HAND, STAMINA = 13, 17, 23, 7


def _item(item_id: int, inventory_type: int, share: int) -> twink._Item:
    weapon = inventory_type in (ONE_HAND, TWO_HAND)
    return twink._Item(
        id=item_id,
        name=f"Item {item_id}",
        class_id=2 if weapon else 4,
        subclass_id={ONE_HAND: 7, TWO_HAND: 10}.get(inventory_type, 0),
        inventory_type=inventory_type,
        item_level=20,
        required_level=10,
        quality=3,
        allowable_class=-1,
        allowable_race=-1,
        shares=((STAMINA, share),),
        flags_4=0,
        bonding=0,
        min_faction=0,
    )


def _main_hand(items: list[twink._Item]) -> twink.TwinkSlot:
    with (WAGO / "ChrRaces.1.60.1.70058.csv").open(encoding="utf-8", newline="") as handle:
        race = twink.race_of(csv.DictReader(handle), 2)
    column = (100, 100, 100, 100, 100)
    tables = twink.TwinkTables(
        build="0.0.0.0",
        items={i.id: i for i in items},
        gear_without_details=0,
        gear_in_item=len(items),
        budgets={20: {"Good": column, "Superior": column, "Epic": column}},
        suffix_options={},
        suffixes={},
        factions={},
    )
    config = twink.parse_config("[weights.WARLOCK.plain]\nstamina = 1\n", twink.shipped_config())
    filled = [
        gear.GearSlot.model_construct(
            slot=slot, item_id=item_id, name=f"Item {item_id}", bonus_ids=[], item_level=None
        )
        for slot, item_id in ((16, 1), (17, 2))
    ]
    panel = twink.build_panel(
        tables,
        config,
        filled=filled,
        slot_names=gear.shipped_slot_table().slots,
        class_file="WARLOCK",
        class_id=9,
        race_id=2,
        level=19,
        bracket=19,
        weights_name="plain",
        weights_source="default",
        version=None,
        top=5,
        race=race,
    )
    return next(s for s in panel.slots if s.slot == 16)


def test_positive_control_one_kind_of_weapon() -> None:
    # Only one-handers: the first candidate and the gap agree.
    slot = _main_hand([_item(1, ONE_HAND, 300), _item(2, OFF_HAND, 900), _item(4, ONE_HAND, 1000)])
    assert slot.candidates[0].score_gain == slot.gap == 7.0


def test_the_first_candidate_carries_the_slots_gap() -> None:
    items = [
        _item(1, ONE_HAND, 300),
        _item(2, OFF_HAND, 900),
        _item(3, TWO_HAND, 1500),
        _item(4, ONE_HAND, 1000),
    ]
    slot = _main_hand(items)
    first = slot.candidates[0]
    assert first.item_id == 4 and first.score_gain == 7.0
    # What the site and `--all` pair with `first`:
    assert slot.gap == first.score_gain, (slot.gap, slot.gap_words)
    staff = next(c for c in slot.candidates if c.item_id == 3)
    assert staff.score_gain == 3.0

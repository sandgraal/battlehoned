"""M31-01: a worn green with a random suffix and no `ItemSparse` row is scored
from its suffix at the item level the game recorded.

The unit cases are **constructed**. The per-class case runs the real recorded
tables of 1.60.1.71542 with **constructed** worn gear (real item ids and
suffix bonus lists; the item level is made up)."""

from __future__ import annotations

import importlib.util
import sys
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from battlehoned import gear, twink

ROOT = Path(__file__).resolve().parents[3]
SUFFIX = 900
_ITEM = 100  # a cloth head (class 4, subclass 1, inventory type 1)
_STAFF = 101  # a two-handed staff (class 2, subclass 10, inventory type 17)


def _tables() -> twink.TwinkTables:
    column = (100, 80, 60, 40, 20)
    return twink.TwinkTables(
        build="9.9.9.9",
        items={},
        gear_without_details=2,
        gear_in_item=2,
        budgets={20: {"Good": column, "Superior": column, "Epic": column}},
        suffix_options={_ITEM: (SUFFIX,), _STAFF: (SUFFIX,)},
        suffixes={SUFFIX: twink._Suffix(id=SUFFIX, name="of Testing", shares=((7, 5000),))},
        factions={},
        bare={_ITEM: (4, 1, 1), _STAFF: (2, 10, 17)},
    )


def _config() -> twink.TwinkConfig:
    return twink.parse_config("[weights.WARLOCK.plain]\nstamina = 1\n", twink.shipped_config())


def _panel(
    slot: int = 1,
    item_id: int = _ITEM,
    bonus: int = SUFFIX,
    quality: str | None = "Uncommon",
    item_level: int | None = 20,
    level: int | None = 15,
) -> twink.TwinkPanel:
    worn = gear.GearSlot.model_construct(
        slot=slot,
        item_id=item_id,
        name="Worn",
        bonus_ids=[bonus],
        quality=quality,
        item_level=item_level,
    )
    return twink.build_panel(
        _tables(),
        _config(),
        filled=[worn],
        slot_names=gear.shipped_slot_table().slots,
        class_file="WARLOCK",
        class_id=9,
        race_id=None,
        level=level,
        bracket=19,
        weights_name="plain",
        weights_source="default",
        version=None,
    )


def _worn(panel: twink.TwinkPanel, slot: int = 1) -> twink.TwinkWorn:
    [found] = [s for s in panel.slots if s.slot == slot]
    assert found.worn is not None
    return found.worn


def test_the_suffix_is_scored_at_the_recorded_item_level_constructed() -> None:
    panel = _panel()
    worn = _worn(panel)
    assert worn.score == 50.0 and worn.unscored is None  # 5000/10000 of the head's budget
    assert worn.suffix is not None and worn.suffix.name == "of Testing"
    assert worn.required_level is None and not worn.above_cap and worn.from_suffix
    assert any("scored from the suffix alone" in n for n in panel.notes)


@pytest.mark.parametrize(
    "change",
    [
        {"quality": "Rare"},
        {"quality": None},
        {"item_level": None},
        {"item_level": 21},  # no stat budget for it
        {"bonus": 901},  # no suffix of its own in the link
        {"item_id": 555},  # not a weapon or armour of the game's list
    ],
)
def test_anything_else_stays_unscored_constructed(change: dict[str, Any]) -> None:
    panel = _panel(**change)
    worn = _worn(panel)
    assert worn.score is None
    assert worn.unscored == "the public game data has no stats for this item"
    assert not any("scored from the suffix alone" in n for n in panel.notes)


@pytest.mark.parametrize(
    ("level", "who"),
    [(20, "this character is above level 19"), (None, "this character's level is not known")],
)
def test_the_level_is_the_reason_when_only_the_level_stops_it_constructed(
    level: int | None, who: str
) -> None:
    worn = _worn(_panel(level=level))
    assert worn.score is None and not worn.from_suffix
    assert worn.unscored == (
        f"only its random suffix can be scored, and {who}, so whether it could be worn "
        "at level 19 is not known"
    )


def test_a_two_hander_without_a_row_still_takes_both_hands_constructed() -> None:
    panel = _panel(slot=16, item_id=_STAFF)
    assert _worn(panel, 16).score == 50.0
    [off] = [s for s in panel.slots if s.slot == 17]
    assert off.gap is None  # an off hand is not a gain while a two-hander is worn


@pytest.fixture(scope="module")
def recorded() -> twink.TwinkTables:
    spec = importlib.util.spec_from_file_location(
        "_gen_web_twink_m31", ROOT / "scripts" / "gen_web_twink.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return twink.load_tables("1.60.1.71542", module._reader("1.60.1.71542"))


# ─── against the real item rows ──────────────────────────────────────────────


def test_no_suffix_alone_is_more_than_the_items_own_row_gives(
    recorded: twink.TwinkTables,
) -> None:
    # Every green with suffixes and an item row, stat by stat, so no weights
    # could score the suffix alone above the row.
    greens = [
        item
        for item_id, item in recorded.items.items()
        if item.quality == 2 and recorded.suffix_options.get(item_id)
    ]
    own_stats = set()
    checked = 0
    for item in greens:
        alone = replace(
            recorded, bare={item.id: (item.class_id, item.subclass_id, item.inventory_type)}
        )
        for suffix_id in recorded.suffix_options[item.id]:
            if suffix_id not in recorded.suffixes:
                continue
            bare = twink._from_suffix(alone, item.id, [suffix_id], item.item_level, "Uncommon")
            if bare is None:  # no budget for its level, or no slot column
                continue
            suffix = recorded.suffixes[suffix_id]
            own = twink._item_amounts(recorded, item)
            row = twink._summed(own, twink._suffix_amounts(recorded, item, suffix))
            only = twink._suffix_amounts(recorded, bare, suffix)
            assert all(amount <= row.get(stat, 0) for stat, amount in only.items()), item.id
            if own:
                own_stats.add(item.id)
            checked += 1
    assert len(greens) == 88 and checked > 88
    assert own_stats == {20692}  # Multicolored Band


# ─── one constructed character per class ─────────────────────────────────────


# The armour each class wears at these levels: Item.SubclassID.
ARMOUR = {
    "WARRIOR": 3,
    "PALADIN": 3,
    "HUNTER": 3,
    "SHAMAN": 3,
    "ROGUE": 2,
    "DRUID": 2,
    "MAGE": 1,
    "PRIEST": 1,
    "WARLOCK": 1,
}
# Slot number: inventory types that fill it.
SLOTS = {1: (1,), 3: (3,), 5: (5, 20), 6: (6,), 7: (7,), 8: (8,), 9: (9,), 10: (10,)}


@pytest.mark.parametrize("class_file", sorted(ARMOUR))
def test_each_class_in_suffix_greens_is_scored_constructed(
    recorded: twink.TwinkTables, class_file: str
) -> None:
    filled = []
    for slot, types in SLOTS.items():
        item_id = min(
            i
            for i, (cls, sub, inventory) in recorded.bare.items()
            if cls == 4
            and sub == ARMOUR[class_file]
            and inventory in types
            and recorded.suffix_options.get(i)
        )
        filled.append(
            gear.GearSlot.model_construct(
                slot=slot,
                item_id=item_id,
                name=f"Item {item_id}",
                bonus_ids=[recorded.suffix_options[item_id][0]],
                quality="Uncommon",
                item_level=30,
            )
        )

    def scored(level: int | None) -> int:
        panel = twink.build_panel(
            recorded,
            twink.shipped_config(),
            filled=filled,
            slot_names=gear.shipped_slot_table().slots,
            class_file=class_file,
            class_id=None,
            race_id=None,
            level=level,
            bracket=39,
            weights_name=None,
            weights_source="default",
            version=None,
        )
        return sum(1 for s in panel.slots if s.worn is not None and s.worn.score is not None)

    assert scored(None) == 0  # as before M31-01
    assert scored(30) == len(SLOTS)

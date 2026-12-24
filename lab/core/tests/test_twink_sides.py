"""Sides, trinkets, two hands and the best next steps (M30-22).

CONSTRUCTED INPUT throughout: the items, the tables and the sources are made
up here to sit on each boundary. The one recording read is `ChrRaces` of
1.60.1.70058 (`fixtures/wago/`), for the race bits and sides.
"""

from __future__ import annotations

import csv
import dataclasses
from collections.abc import Callable
from pathlib import Path

import pytest

from battlehoned import cli, gear, lookup, twink

WAGO = Path(__file__).resolve().parent / "fixtures" / "wago"
ORC, HUMAN, SKYBORNE_HORDE = 2, 1, 96
# QuestieDB's race masks: bit `ChrRaces.PlayableRaceBit`.
ALLIANCE_ONLY = 1 | 4 | 8 | 64 | (1 << 32)
HORDE_ONLY = 2 | 16 | 32 | 128 | (1 << 33)


def _race(race_id: int) -> twink.Race | None:
    with (WAGO / "ChrRaces.1.60.1.70058.csv").open(encoding="utf-8", newline="") as handle:
        return twink.race_of(csv.DictReader(handle), race_id)


def _quest(mask: int | None) -> lookup.QuestRef:
    return lookup.QuestRef(id=1, name="A Quest", required_races=mask)


def _vendor(friendly_to: str | None) -> lookup.NpcRef:
    return lookup.NpcRef(id=2, name="A Seller", friendly_to=friendly_to)


def _found(**lists: object) -> lookup.ItemSources:
    return lookup.ItemSources.model_validate({"id": 10, "in_questiedb": True, **lists})


def test_the_race_table_gives_the_bit_and_the_side() -> None:
    assert _race(HUMAN) == twink.Race(bit=0, side="A")
    assert _race(ORC) == twink.Race(bit=1, side="H")
    # Past the 64 rows a mask could number by id: the table says bit 33.
    assert _race(SKYBORNE_HORDE) == twink.Race(bit=33, side="H")
    assert _race(12345) is None


@pytest.mark.parametrize(
    ("race_id", "mask", "closed"),
    [
        (ORC, ALLIANCE_ONLY, True),
        (ORC, HORDE_ONLY, False),
        (HUMAN, ALLIANCE_ONLY, False),
        (HUMAN, HORDE_ONLY, True),
        (SKYBORNE_HORDE, HORDE_ONLY, False),
        (SKYBORNE_HORDE, ALLIANCE_ONLY, True),
        (ORC, ALLIANCE_ONLY | HORDE_ONLY, False),
        (ORC, 0, False),
        (ORC, None, False),
        (12345, ALLIANCE_ONLY, False),
    ],
)
def test_a_quest_for_the_other_side_constructed(
    race_id: int, mask: int | None, closed: bool
) -> None:
    for name in ("quest_rewards", "given_by_quests"):
        assert twink.closed_to(_found(**{name: [_quest(mask)]}), _race(race_id)) is closed


@pytest.mark.parametrize(
    ("race_id", "friendly_to", "closed"),
    [
        (ORC, "A", True),
        (ORC, "H", False),
        (HUMAN, "A", False),
        (HUMAN, "H", True),
        (ORC, "AH", False),
        (ORC, None, False),
        (12345, "A", False),
    ],
)
def test_a_vendor_for_the_other_side_constructed(
    race_id: int, friendly_to: str | None, closed: bool
) -> None:
    found = _found(vendors=[_vendor(friendly_to)])
    assert twink.closed_to(found, _race(race_id)) is closed


def test_one_open_source_keeps_the_item_constructed() -> None:
    found = _found(vendors=[_vendor("A"), _vendor("H")], quest_rewards=[_quest(ALLIANCE_ONLY)])
    orc = _race(ORC)
    assert not twink.closed_to(found, orc)
    left = twink.open_sources(found, orc)
    assert [n.friendly_to for n in left.vendors] == ["H"] and left.quest_rewards == []
    # A drop, chest or container is open to both sides.
    drop = lookup.DropSource(npc=_vendor("A"))
    assert not twink.closed_to(_found(drops=[drop], vendors=[_vendor("A")]), orc)
    assert not twink.closed_to(_found(containers=[lookup.ItemRef(id=3)]), orc)
    # No known source at all, no race, and a list cut short close nothing.
    assert not twink.closed_to(_found(), orc)
    assert not twink.closed_to(found, None)
    cut = _found(vendors=[_vendor("A")], totals={"vendors": 60})
    assert not twink.closed_to(cut, orc)


# ─── the panel over constructed tables ───────────────────────────────────────

HEAD, TRINKET, ONE_HAND, TWO_HAND, OFF_HAND = 1, 12, 13, 17, 23
STAMINA = 7


def _item(item_id: int, inventory_type: int, share: int, required: int = 10) -> twink._Item:
    weapon = inventory_type in (ONE_HAND, TWO_HAND)
    armor = {HEAD: 1, TRINKET: 0, OFF_HAND: 0}
    return twink._Item(
        id=item_id,
        name=f"Item {item_id}",
        class_id=2 if weapon else 4,
        subclass_id={ONE_HAND: 7, TWO_HAND: 10}.get(inventory_type, armor.get(inventory_type, 0)),
        inventory_type=inventory_type,
        item_level=20,
        required_level=required,
        quality=3,
        allowable_class=-1,
        allowable_race=-1,
        shares=((STAMINA, share),) if share else (),
        flags_4=0,
        bonding=0,
        min_faction=0,
    )


def _panel(
    items: list[twink._Item],
    worn: dict[int, int] | None = None,
    *,
    top: int = 5,
    level: int = 19,
    closed: Callable[[int], bool] | None = None,
    once: Callable[[int], bool] | None = None,
) -> twink.TwinkPanel:
    # Every budget is 100, so a share of 100 per 10000 is one stamina: scores
    # are the shares over 100, times the stamina weight of 1.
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
        for slot, item_id in (worn or {}).items()
    ]
    return twink.build_panel(
        tables,
        config,
        filled=filled,
        slot_names=gear.shipped_slot_table().slots,
        class_file="WARLOCK",
        class_id=9,
        race_id=ORC,
        level=level,
        bracket=19,
        weights_name="plain",
        weights_source="default",
        version=None,
        top=top,
        race=_race(ORC),
        closed=closed,
        once=once,
    )


def _slot(panel: twink.TwinkPanel, n: int) -> twink.TwinkSlot:
    return next(s for s in panel.slots if s.slot == n)


def test_a_closed_item_leaves_before_the_cut_and_the_next_moves_up_constructed() -> None:
    items = [_item(n, HEAD, 100 * n) for n in (1, 2, 3, 4)]
    panel = _panel(items, top=2, closed=lambda item: item == 4)
    assert [c.item_id for c in _slot(panel, 1).candidates] == [3, 2]
    assert any("1 item you cannot get was left out" in n for n in panel.notes)


def test_a_worn_trinket_with_only_an_effect_is_no_gap_constructed() -> None:
    items = [_item(1, TRINKET, 0), _item(2, TRINKET, 500)]
    slot = _slot(_panel(items, {13: 1}), 13)
    assert (slot.gap, slot.verdict) == (None, "not_scored")
    assert "effects are not scored" in slot.gap_words
    assert slot.candidates[0].score_gain is None
    # The empty trinket slot beside it is still a gap.
    assert _slot(_panel(items, {13: 1}), 14).verdict == "better"


def test_a_two_hander_is_set_against_both_hands_constructed() -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, OFF_HAND, 400), _item(3, TWO_HAND, 900)]
    both = _slot(_panel(items, {16: 1, 17: 2}), 16)
    staff = next(c for c in both.candidates if c.item_id == 3)
    assert staff.score_gain == 2.0 and both.gap == 2.0
    assert "main hand and off hand together" in both.gap_words
    assert staff.stat_changes is not None
    assert [(s.stat, s.amount) for s in staff.stat_changes] == [(STAMINA, 2)]
    # With no off hand worn, only the main hand is replaced.
    alone = _slot(_panel(items, {16: 1}), 16)
    assert alone.gap == 6.0 and "off hand" not in alone.gap_words


def test_a_one_hander_is_not_hidden_behind_weaker_two_handers_constructed() -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, OFF_HAND, 900), _item(3, TWO_HAND, 700)]
    items.append(_item(4, ONE_HAND, 500))
    slot = _slot(_panel(items, {16: 1, 17: 2}, top=1), 16)
    assert [c.item_id for c in slot.candidates] == [4] and slot.gap == 2.0


def test_no_off_hand_gain_while_a_two_hander_is_worn_constructed() -> None:
    items = [_item(2, OFF_HAND, 400), _item(3, TWO_HAND, 900)]
    panel = _panel(items, {16: 3})
    off = _slot(panel, 17)
    assert (off.gap, off.verdict) == (None, "not_scored")
    assert "needs a one-handed weapon" in off.gap_words
    assert off.candidates[0].score_gain is None
    assert twink.next_steps(panel) == []


# ─── the best next steps ─────────────────────────────────────────────────────


def _sourced(panel: twink.TwinkPanel, known: set[int]) -> twink.TwinkPanel:
    found = {
        i: _found(drops=[lookup.DropSource(npc=_vendor(None))]).model_copy(update={"id": i})
        for i in known
    }
    return twink.with_sources(panel, found, lookup.QuestieState(state="read"), _race(ORC))


def test_the_next_steps_put_what_can_be_had_now_first_constructed() -> None:
    items = [
        _item(1, HEAD, 900, required=18),  # the biggest gain, above the level
        dataclasses.replace(_item(2, 5, 800), bonding=1),  # chest: bound, no known source
        _item(3, 8, 700),  # feet, wearable and known
        _item(4, TRINKET, 100),
        _item(5, 10, 600),
        _item(6, 7, 500),
        _item(7, 3, 400),
    ]
    panel = _sourced(_panel(items, level=15), {1, 3, 4, 5, 6, 7})
    steps = twink.next_steps(panel)
    assert [s.item.item_id for s in steps] == [3, 5, 6, 7, 4]
    assert all(s.wearable and s.known and s.now == 0 for s in steps)
    # Then by what each adds, and no item twice (two trinket slots).
    rest = twink.next_steps(panel, limit=9)
    assert [s.item.item_id for s in rest] == [3, 5, 6, 7, 4, 2, 1]
    assert rest[5].obtainable is False and rest[6].wearable is False


def test_the_next_steps_never_hold_a_two_hander_and_an_off_hand_constructed() -> None:
    items = [_item(2, OFF_HAND, 400), _item(3, TWO_HAND, 900)]
    assert [s.item.item_id for s in twink.next_steps(_panel(items))] == [3]


def test_the_side_note_constructed() -> None:
    panel = _panel([_item(1, HEAD, 100)])
    assert twink.SOURCE_SIDE_NOTE in _sourced(panel, set()).notes
    state = lookup.QuestieState(state="read")
    assert twink.SOURCE_READ_NOTE in twink.with_sources(panel, {}, state).notes


def test_an_item_only_the_other_side_can_get_lists_no_source_constructed() -> None:
    panel = _panel([_item(1, HEAD, 100)])
    out = twink.with_sources(
        panel,
        {1: _found(vendors=[_vendor("A")]).model_copy(update={"id": 1})},
        lookup.QuestieState(state="read"),
        _race(ORC),
    )
    head = _slot(out, 1).candidates[0]
    assert head.sources == [] and head.source is not None
    assert head.source == "Listed only from quests or vendors for other races or the other side"


def test_a_worn_trinket_with_a_counted_stat_keeps_its_gap_constructed() -> None:
    items = [_item(1, TRINKET, 100), _item(2, TRINKET, 500)]
    slot = _slot(_panel(items, {13: 1}), 13)
    assert slot.gap == 4.0 and slot.gap_words.endswith("; effects are not scored")


def test_with_the_hands_compared_the_first_adds_the_most_constructed() -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, OFF_HAND, 900), _item(3, TWO_HAND, 1500)]
    items.append(_item(4, ONE_HAND, 1000))
    slot = _slot(_panel(items, {16: 1, 17: 2}), 16)
    first = slot.candidates[0]
    assert (first.item_id, first.score_gain, slot.gap) == (4, 7.0, 7.0)
    assert "together" not in slot.gap_words


# Item 999 has no row in the tables, so a worn one is not scored.
UNSCORED = 999
OFF_HAND_UNSCORED = (
    "your off hand is not scored, so what a two-handed weapon would add is not known"
)


@pytest.mark.parametrize(("top", "listed"), [(1, [4]), (5, [4, 1, 3])])
def test_an_unscored_off_hand_does_not_let_two_handers_crowd_out_a_known_gain_constructed(
    top: int, listed: list[int]
) -> None:
    items = [_item(1, ONE_HAND, 300), _item(3, TWO_HAND, 1500), _item(4, ONE_HAND, 1000)]
    panel = _panel(items, {16: 1, 17: UNSCORED}, top=top)
    slot = _slot(panel, 16)
    assert [c.item_id for c in slot.candidates] == listed
    assert (slot.gap, slot.verdict) == (7.0, "better")
    assert next(c.item.item_id for c in twink.next_steps(panel) if c.slot == 16) == 4


@pytest.mark.parametrize("top", [1, 5])
def test_an_unscored_off_hand_still_lists_the_two_handers_and_claims_no_gain_constructed(
    top: int,
) -> None:
    items = [_item(3, TWO_HAND, 1500), _item(5, TWO_HAND, 900)]
    both_unscored = _panel(items, {16: UNSCORED - 1, 17: UNSCORED}, top=top)
    empty_main = _panel(items, {17: UNSCORED}, top=top)
    scored_main = _panel([*items, _item(1, ONE_HAND, 300)], {16: 1, 17: UNSCORED}, top=top)
    for built, words, listed in (
        (both_unscored, "the worn item is not scored, so the gap is not known", [3, 5]),
        (empty_main, OFF_HAND_UNSCORED, [3, 5]),
        # The worn one-hander is the only known gain (none): it comes first.
        (scored_main, OFF_HAND_UNSCORED, [1, 3, 5]),
    ):
        slot = _slot(built, 16)
        assert [c.item_id for c in slot.candidates] == listed[:top]
        assert all(c.score_gain is None for c in slot.candidates if c.two_hand)
        assert (slot.gap, slot.verdict, slot.gap_words) == (None, "not_scored", words)
        assert twink.next_steps(built) == []


@pytest.mark.parametrize("top", [1, 5])
@pytest.mark.parametrize("share", [200, 300], ids=["a loss", "no gain"])
def test_no_known_gain_behind_an_unscored_off_hand_is_not_best_constructed(
    top: int, share: int
) -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, ONE_HAND, share), _item(3, TWO_HAND, 1500)]
    panel = _panel(items, {16: 1, 17: UNSCORED}, top=top)
    slot = _slot(panel, 16)
    assert (slot.gap, slot.verdict, slot.gap_words) == (None, "not_scored", OFF_HAND_UNSCORED)
    assert twink.next_steps(panel) == []


def test_a_closed_two_hander_leaves_the_worn_weapon_best_constructed() -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, ONE_HAND, 200), _item(3, TWO_HAND, 1500)]
    panel = _panel(items, {16: 1, 17: UNSCORED}, top=1, closed=lambda item: item == 3)
    slot = _slot(panel, 16)
    assert (slot.gap, slot.verdict) == (0.0, "best")
    assert [c.item_id for c in slot.candidates] == [1]


def test_a_known_gain_stays_better_over_a_two_hander_of_unknown_gain_constructed() -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, ONE_HAND, 400), _item(3, TWO_HAND, 1500)]
    slot = _slot(_panel(items, {16: 1, 17: UNSCORED}, top=1), 16)
    assert (slot.gap, slot.verdict) == (1.0, "better")
    assert slot.gap_words != OFF_HAND_UNSCORED


def test_with_neither_hand_scored_the_cut_is_by_score_constructed() -> None:
    items = [_item(3, TWO_HAND, 1500), _item(4, ONE_HAND, 1000)]
    slot = _slot(_panel(items, {16: UNSCORED - 1, 17: UNSCORED}, top=1), 16)
    assert [c.item_id for c in slot.candidates] == [3]


@pytest.mark.parametrize(
    ("worn", "gain"),
    [({16: 1, 17: 2}, 8.0), ({16: 1}, 12.0)],
    ids=["a scored off hand", "no off hand"],
)
def test_the_cut_with_a_scored_or_no_off_hand_constructed(
    worn: dict[int, int], gain: float
) -> None:
    items = [_item(1, ONE_HAND, 300), _item(2, OFF_HAND, 400), _item(3, TWO_HAND, 1500)]
    items.append(_item(4, ONE_HAND, 1000))
    slot = _slot(_panel(items, worn, top=1), 16)
    assert [c.item_id for c in slot.candidates] == [3] and slot.gap == gain


@pytest.mark.parametrize(
    ("sources", "needed"),
    [
        ({"quest_rewards": [(15, None), (22, None)]}, 15),
        ({"given_by_quests": [(15, None)]}, 15),
        # A quest the character cannot take does not count.
        ({"quest_rewards": [(12, ALLIANCE_ONLY), (18, None)]}, 18),
        ({"quest_rewards": [(5, None)]}, 10),
        ({"quest_rewards": [(15, None)], "vendors": True}, 10),
    ],
)
def test_an_item_only_quests_give_needs_the_quests_level_constructed(
    sources: dict[str, object], needed: int
) -> None:
    lists: dict[str, object] = {
        name: [
            lookup.QuestRef(id=n, required_level=level, required_races=mask)
            for n, (level, mask) in enumerate(value, 1)
        ]
        for name, value in sources.items()
        if isinstance(value, list)
    }
    if "vendors" in sources:
        lists["vendors"] = [_vendor(None)]
    panel = _panel([_item(1, HEAD, 100)], level=11)
    out = twink.with_sources(
        panel,
        {1: _found(**lists).model_copy(update={"id": 1})},
        lookup.QuestieState(state="read"),
        _race(ORC),
    )
    assert _slot(out, 1).candidates[0].required_level == needed
    assert twink.next_steps(out)[0].wearable is (needed <= 11)


@pytest.mark.parametrize(
    ("race", "words"),
    [
        (twink.Race(bit=1, side="H"), "for other races or the other side are not listed."),
        (twink.Race(bit=1, side=None), "Quests for other races are not listed; vendors of the"),
        (twink.Race(bit=None, side="H"), "Vendors of the other side are not listed; quests for"),
        (None, "Quests for other races and vendors of the other side are not left out: why."),
    ],
)
def test_one_true_source_note_for_each_case_constructed(
    race: twink.Race | None, words: str
) -> None:
    panel = _panel([_item(1, HEAD, 100)])
    state = lookup.QuestieState(state="read")
    why = None if race == twink.Race(bit=1, side="H") else "why"
    out = twink.with_sources(panel, {}, state, race, why)
    [note] = [n for n in out.notes if n.startswith("Where each item comes from")]
    assert words in note
    assert sum("not left out" in n for n in out.notes) <= 1


def test_the_standing_a_vendor_item_asks_constructed() -> None:
    item = dataclasses.replace(_item(1, HEAD, 100), min_faction=510, min_reputation=4)
    tables = twink.TwinkTables(
        build="0.0.0.0",
        items={1: item},
        gear_without_details=0,
        gear_in_item=1,
        budgets={},
        suffix_options={},
        suffixes={},
        factions={},
        faction_names={510: "The Defilers"},
    )
    assert twink.standing_needed(tables, 1) == "needs standing with The Defilers"
    unnamed = dataclasses.replace(tables, faction_names={})
    assert twink.standing_needed(unnamed, 1) == "needs a reputation standing"
    assert twink.standing_needed(tables, 2) is None
    # A battleground vendor reward names no faction (`MinFactionID` 0).
    nameless = dataclasses.replace(tables, items={1: dataclasses.replace(item, min_faction=0)})
    assert twink.standing_needed(nameless, 1) == "needs a reputation standing"
    lowest = dataclasses.replace(tables, items={1: dataclasses.replace(item, min_reputation=0)})
    assert twink.standing_needed(lowest, 1) is None


# ─── one side of the hands (M31-09) ──────────────────────────────────────────


def _hands_steps(panel: twink.TwinkPanel) -> list[tuple[int, int]]:
    return [(s.slot, s.item.item_id) for s in twink.next_steps(panel, limit=9)]


def test_empty_hands_are_told_to_get_a_weapon_first_constructed() -> None:
    # A head that adds more than either weapon side still comes after the weapon.
    items = [_item(1, HEAD, 2000), _item(2, OFF_HAND, 900), _item(3, TWO_HAND, 1500)]
    assert _hands_steps(_panel(items)) == [(16, 3), (1, 1)]
    # No one-hander listed: the two-hander, however much the off hand would add.
    items = [_item(2, OFF_HAND, 1900), _item(3, TWO_HAND, 500)]
    assert _hands_steps(_panel(items)) == [(16, 3)]
    # A one-hander and an off hand that add more than the two-hander: both of them.
    items = [_item(2, OFF_HAND, 900), _item(3, TWO_HAND, 1500), _item(4, ONE_HAND, 1000)]
    assert _hands_steps(_panel(items)) == [(16, 4), (17, 2)]
    # A two-hander that adds as much or more is chosen over the pair.
    items = [_item(2, OFF_HAND, 400), _item(3, TWO_HAND, 1500), _item(4, ONE_HAND, 1000)]
    assert _hands_steps(_panel(items)) == [(16, 3)]


def test_an_empty_main_hand_with_an_off_hand_constructed() -> None:
    items = [_item(1, OFF_HAND, 200), _item(2, OFF_HAND, 900), _item(3, TWO_HAND, 1500)]
    items.append(_item(4, ONE_HAND, 1000))
    # Worn off hand 2: the two-hander adds 15 - 2, the one-hander 10 and the off hand 7.
    assert _hands_steps(_panel(items, {17: 1})) == [(16, 4), (17, 2)]
    # Without the better off hand, the two-hander (13) beats the one-hander (10).
    assert _hands_steps(_panel([items[0], items[2], items[3]], {17: 1})) == [(16, 3)]


def test_a_two_hander_worn_gets_no_off_hand_step_constructed() -> None:
    items = [_item(2, OFF_HAND, 900), _item(3, TWO_HAND, 700), _item(5, TWO_HAND, 900)]
    assert _hands_steps(_panel(items, {16: 3})) == [(16, 5)]


# ─── one of a kind (M31-10) ──────────────────────────────────────────────────

RING = 11


def _ring(item_id: int, share: int, **kind: object) -> twink._Item:
    return dataclasses.replace(_item(item_id, TRINKET, share), inventory_type=RING, **kind)


def _listed(panel: twink.TwinkPanel, slot: int) -> list[int]:
    return [c.item_id for c in _slot(panel, slot).candidates]


@pytest.mark.parametrize(
    "kind", [{"unique": True}, {"limit_category": 5}], ids=["unique", "a limit group"]
)
def test_a_one_of_a_kind_ring_is_the_best_of_one_finger_only_constructed(
    kind: dict[str, object],
) -> None:
    items = [_ring(1, 900, **kind), _ring(2, 500)]
    panel = _panel(items)
    assert (_listed(panel, 11)[0], _listed(panel, 12)) == (1, [2])
    assert [s.item.item_id for s in twink.next_steps(panel)] == [1, 2]
    # It goes to the finger it adds more to: the empty one, not the one with ring 2.
    panel = _panel(items, {11: 2})
    assert (_listed(panel, 12)[0], _slot(panel, 12).gap) == (1, 9.0)
    assert _listed(panel, 11) == [2] and _slot(panel, 11).verdict == "best"
    assert "as good as" in _slot(panel, 11).gap_words
    # Worn on one finger, it is not listed for the other.
    assert _listed(_panel(items, {12: 1}), 11) == [2]


def test_two_of_a_group_are_not_both_suggested_constructed() -> None:
    items = [_ring(1, 900, limit_category=5), _ring(2, 800, limit_category=5), _ring(3, 100)]
    panel = _panel(items)
    assert (_listed(panel, 11)[0], _listed(panel, 12)) == (1, [3])


def test_a_ring_that_is_not_unique_is_one_step_of_two_constructed() -> None:
    items = [_ring(1, 900), _ring(2, 500), _item(3, HEAD, 1700)]
    panel = _panel(items)
    assert _listed(panel, 11)[0] == _listed(panel, 12)[0] == 1
    both, head = twink.next_steps(panel)
    # Together they add more than the head, so they come first.
    assert (both.slot, both.also_slot, both.item.item_id, both.gain) == (11, 12, 1, 18.0)
    assert head.slot == 1
    # Wearing one already, the other finger's step is another of it.
    (ring,) = twink.next_steps(_panel(items[:2], {11: 1}))
    assert (ring.slot, ring.also_slot, ring.another, ring.gain) == (12, None, True, 9.0)


def test_the_tables_say_which_items_are_one_of_a_kind_constructed() -> None:
    # MaxCount, Flags_0, LimitCategory.
    kinds = {
        1: ("0", "0", "0"),
        2: ("1", "0", "0"),
        3: ("0", str(0x80000), "0"),
        4: ("0", "0", "710"),
    }
    base = {f"StatModifier_bonusStat_{n}": "-1" for n in range(10)}
    base |= {f"StatPercentEditor_{n}": "0" for n in range(10)}
    base |= {"AllowableRace_0": "-1", "AllowableRace_1": "-1", "AllowableClass": "-1"}
    for name in ("ItemLevel", "RequiredLevel", "OverallQualityID", "Flags_4", "Bonding"):
        base[name] = "1"
    base["MinFactionID"] = "0"

    def rows(table: str) -> list[dict[str, str]]:
        if table == "Item":
            return [
                {"ID": str(i), "ClassID": "4", "SubclassID": "0", "InventoryType": str(RING)}
                for i in kinds
            ]
        if table == "ItemSparse":
            return [
                base | {"ID": str(i), "MaxCount": m, "Flags_0": f, "LimitCategory": c}
                for i, (m, f, c) in kinds.items()
            ]
        return []

    found = twink.load_tables("1.0.0.1", rows).items
    assert [(found[i].unique, found[i].limit_category) for i in kinds] == [
        (False, 0),
        (True, 0),
        (True, 0),
        (False, 710),
    ]


def test_the_pair_is_compared_behind_a_list_of_two_handers_constructed() -> None:
    # One-hander +10 and off hand +8 add more than the two-hander's +20: with a
    # list of one, the one-hander still follows it and the steps name the pair.
    items = [_item(1, TWO_HAND, 2000), _item(2, ONE_HAND, 1000), _item(3, OFF_HAND, 1200)]
    items += [_item(4, ONE_HAND, 100), _item(5, OFF_HAND, 100)]
    panel = _panel(items, {16: 4, 17: 5}, top=1)
    assert [c.item_id for c in _slot(panel, 16).candidates] == [1, 2]
    assert [s.item.item_id for s in twink.next_steps(panel)] == [3, 2]
    assert twink.hands_notes(panel) == {
        16: "Item 1 is the best on its own, but Item 2 with an off hand adds more"
    }


def test_the_side_left_out_of_the_hands_says_why_constructed() -> None:
    items = [_item(1, TWO_HAND, 3000), _item(2, ONE_HAND, 500), _item(3, OFF_HAND, 600)]
    items += [_item(4, ONE_HAND, 100), _item(5, OFF_HAND, 100)]
    panel = _panel(items, {16: 4, 17: 5}, top=2)
    assert twink.hands_notes(panel) == {17: twink.OFF_LEFT_WORDS}


def test_a_bound_item_only_quests_give_is_one_of_a_kind_constructed() -> None:
    giving = lookup.ItemSources(id=1, quest_rewards=[lookup.QuestRef(id=8)])
    assert twink.quest_only(giving, None)
    sold = giving.model_copy(update={"vendors": [lookup.NpcRef(id=1)]})
    assert not twink.quest_only(sold, None)
    bound = [dataclasses.replace(_ring(1, 900), bonding=4), _ring(2, 500)]
    panel = _panel(bound, once=lambda item: item == 1)
    listed = {s.slot: [c.item_id for c in s.candidates] for s in panel.slots}
    assert listed[11] == [1, 2] and listed[12] == [2]


def test_a_numbered_test_item_is_left_out_constructed() -> None:
    filters = twink.shipped_config().filters
    assert twink._skipped_name("63 Green Warrior Axe", filters)
    assert twink._skipped_name("90 Epic Warrior Helm", filters)
    assert not twink._skipped_name("10 Pound Mud Snapper", filters)
    assert not twink._skipped_name("Green Iron Bracers", filters)


@pytest.mark.parametrize("top", [1, 5])
def test_the_pair_the_hands_name_can_be_worn_together_constructed(top: int) -> None:
    # One-hander 2 and off hand 3 are of one limit category. The next one-hander
    # with that off hand adds 18, more than the two-hander's 16.
    items = [
        _item(1, TWO_HAND, 1700),
        dataclasses.replace(_item(2, ONE_HAND, 1000), limit_category=7),
        dataclasses.replace(_item(3, OFF_HAND, 1200), limit_category=7),
        _item(4, ONE_HAND, 800),
        _item(8, ONE_HAND, 100),
        _item(9, OFF_HAND, 100),
    ]
    panel = _panel(items, {16: 8, 17: 9}, top=top)
    assert [s.item.item_id for s in twink.next_steps(panel)] == [3, 4]
    assert 4 in _listed(panel, 16)
    assert twink.hands_notes(panel) == {
        16: "Item 1 is the best on its own, but Item 4 with an off hand adds more"
    }


def test_the_off_hand_gives_way_where_that_pair_is_the_better_one_constructed() -> None:
    items = [
        _item(1, TWO_HAND, 1700),
        dataclasses.replace(_item(2, ONE_HAND, 1000), limit_category=7),
        dataclasses.replace(_item(3, OFF_HAND, 1200), limit_category=7),
        _item(4, ONE_HAND, 500),
        _item(5, OFF_HAND, 1100),
        _item(8, ONE_HAND, 100),
        _item(9, OFF_HAND, 100),
    ]
    panel = _panel(items, {16: 8, 17: 9})
    assert [s.item.item_id for s in twink.next_steps(panel)] == [5, 2]
    assert twink.hands_notes(panel)[17] == (
        "Item 3 cannot be worn with Item 2, so Item 5 is named here"
    )


@pytest.mark.parametrize(
    ("worn", "extra"),
    [({16: 8, 17: 9}, True), ({16: 8, 17: 9}, False), ({17: 9}, False)],
    ids=["an off-hand upgrade too", "no off-hand upgrade", "an empty main hand"],
)
def test_a_one_hander_with_the_off_hand_as_it_is_is_a_choice_constructed(
    worn: dict[int, int], extra: bool
) -> None:
    # Worn weapon 1 and off hand 9: the two-hander adds 10, the one-hander 11
    # (12 with an empty main hand), the only off-hand upgrade 1, and it is of
    # the one-hander's limit category.
    items = [_item(1, TWO_HAND, 2000), _item(9, OFF_HAND, 900)]
    items.append(dataclasses.replace(_item(2, ONE_HAND, 1200), limit_category=7))
    if extra:
        items.append(dataclasses.replace(_item(3, OFF_HAND, 1000), limit_category=7))
    if 16 in worn:
        items.append(_item(8, ONE_HAND, 100))
    panel = _panel(items, worn)
    assert [(s.slot, s.item.item_id) for s in twink.next_steps(panel)] == [(16, 2)]
    assert twink.hands_notes(panel) == {
        16: "With your off hand as it is, Item 2 adds more than Item 1"
    }


def test_a_two_hander_never_compared_is_not_said_to_add_less_constructed() -> None:
    # The worn off hand has no score, so the two-hander's gain is not known.
    items = [_item(1, TWO_HAND, 2000), _item(2, ONE_HAND, 1200), _item(8, ONE_HAND, 100)]
    panel = _panel(items, {16: 8, 17: UNSCORED})
    assert [(s.slot, s.item.item_id) for s in twink.next_steps(panel)] == [(16, 2)]
    assert twink.hands_notes(panel) == {}


# ─── steps a player can act on (M31-14) ──────────────────────────────────────


def test_an_item_that_can_be_traded_counts_as_something_to_go_and_get_constructed() -> None:
    items = [
        dataclasses.replace(_item(1, HEAD, 900), bonding=1),  # bound, no known source
        _item(2, 5, 500),  # can be traded, no known source
        dataclasses.replace(_item(3, 8, 100), bonding=1),  # bound, a known drop
    ]
    panel = _sourced(_panel(items), {3})
    assert [s.item.item_id for s in twink.next_steps(panel)] == [2, 3, 1]
    words = {s.slot: s.candidates[0].source for s in panel.slots if s.candidates}
    assert words[1] == twink.UNKNOWN_WORDS
    assert words[5] == twink.AUCTION_WORDS


def _place(n: int, name: str, kind: str = "object", zone: str | None = None) -> twink.TwinkSource:
    return twink.TwinkSource(kind=kind, id=n, name=name, zone=zone)


def test_a_name_several_places_share_is_said_once_constructed() -> None:
    chests = [_place(n, "Solid Chest") for n in range(10)]
    # Each of these is an object that stands at many spots: none is counted.
    assert twink.source_words(chests) == "Found in Solid Chest"
    # More objects than were listed: it does not say they are all chests.
    assert twink.source_words(chests, {"object": 60}) == "Found in Solid Chest, among other places"
    mixed = [*chests[:3], _place(11, "Battered Chest")]
    assert twink.source_words(mixed) == "Found in Solid Chest, Battered Chest"
    zones = [_place(1, "Solid Chest", zone="Duskwood"), _place(2, "Solid Chest", zone="Arathi")]
    assert twink.source_words(zones) == "Found in Solid Chest (in several zones)"
    # One object whose own places are in two zones.
    wide = _place(1, "Solid Chest").model_copy(update={"several_zones": True})
    assert twink.source_words([wide]) == "Found in Solid Chest (in several zones)"
    # One zone only where every one of the name is there; none named is not "several".
    half = [_place(1, "Solid Chest", zone="Duskwood"), _place(2, "Solid Chest")]
    assert twink.source_words(half) == "Found in Solid Chest"
    thugs = [_place(n, "Thug", "drop", "Westfall") for n in range(2)]
    assert twink.source_words(thugs) == "Drops from 2 creatures, all named Thug (Westfall)"
    # Different names read as they did.
    assert twink.source_words([_place(1, "A"), _place(2, "B")]) == "Found in A, B"


def test_char_upgrades_says_two_of_a_ring_once_and_the_order_constructed(
    capsys: pytest.CaptureFixture[str],
) -> None:
    panel = _sourced(_panel([_ring(1, 900), _ring(2, 500)]), set())
    cli._twink_next(panel, lambda _: None, "battlehoned char upgrades --all")
    out = capsys.readouterr().out
    assert "Order of" not in out  # behind --notes
    assert " and Slot 12: two of Item 1\n" in out or ": two of Item 1\n" in out
    assert "score 0 and 0 now, 9 each with it" in out
    assert out.count("Item 1") == 1
    assert f"     {twink.AUCTION_WORDS}\n" in out and "from: " not in out

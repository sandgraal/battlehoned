"""Dump what Python computes, for the site's parity test (M26-31, M31-09/10).

Two sets of files under `web/fixtures/twink-parity/`, compared with the site by
`web/tests/unit/twinkParity.test.ts`:

- `<CLASS>-<race>-<bracket>.json`: three CONSTRUCTED characters (a class, a
  race and a level, no gear), over the recorded wago.tools tables of the build
  named on the command line (`lab/core/tests/fixtures/wago/`; byte copies of
  what battlehoned cached), with the CLI's own config and slot table: the
  lists, the next steps and what each hand's step names. The site's files come
  from `scripts/gen_web_twink.py`, so this calls `twink.build_panel` itself.
- `steps-cases.json`: constructed panels for the hands and the one-of-a-kind
  rules, with the steps Python computes from them.

A hand-run step, never from a test; nothing is fetched.

    uv run python scripts/dump_twink_parity.py 1.60.1.71542
"""

from __future__ import annotations

import dataclasses
import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

from battlehoned import gear, twink
from battlehoned.cli._cmd_char import _slot_table, _twink_config

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gen_web_twink import _reader

OUT = Path(__file__).resolve().parents[1] / "web" / "fixtures" / "twink-parity"
# (class token, ChrClasses id, race id, bracket): constructed characters.
SAMPLE = (("MAGE", 8, 1, 49), ("ROGUE", 4, 2, 29), ("WARRIOR", 1, 3, 59))


def _steps(panel: twink.TwinkPanel) -> dict[str, Any]:
    """The next steps as [slot, item, other slot, "another"], and the item each
    upgraded hand's step names (null: that side is left out)."""
    return {
        "steps": [
            [s.slot, s.item.item_id, s.also_slot, s.another] for s in twink.next_steps(panel)
        ],
        "notes": {str(slot): words for slot, words in twink.hands_notes(panel).items()},
        "hands": {
            str(slot): None if c is None else c.item_id
            for slot, c in twink._hands(panel).items()
            if slot in (16, 17)
        },
    }


# Constructed items: every budget is 100, so a share of 100 per 10000 is one stamina.
_HEAD, _RING, _ONE, _OFF, _TWO = 1, 11, 13, 23, 17


def _item(item_id: int, kind: int, share: int, **fields: Any) -> twink._Item:
    weapon = kind in (_ONE, _TWO)
    item = twink._Item(
        id=item_id,
        name=f"Item {item_id}",
        class_id=2 if weapon else 4,
        subclass_id={_HEAD: 1, _ONE: 7, _TWO: 10}.get(kind, 0),
        inventory_type=kind,
        item_level=20,
        required_level=10,
        quality=2,
        allowable_class=-1,
        allowable_race=-1,
        shares=((7, share),),  # stamina
        flags_4=0,
        bonding=2,
        min_faction=0,
    )
    return dataclasses.replace(item, **fields)


def _panel(
    items: list[twink._Item],
    worn: dict[int, int],
    top: int = 5,
    once: Callable[[int], bool] | None = None,
) -> twink.TwinkPanel:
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
        for slot, item_id in worn.items()
    ]
    return twink.build_panel(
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
        top=top,
        once=once,
    )


def _cases() -> list[dict[str, Any]]:
    weapons = [
        _item(1, _TWO, 2000),
        _item(2, _ONE, 1000),
        _item(3, _OFF, 1200),
        _item(4, _ONE, 100),
        _item(5, _OFF, 100),
    ]
    big = [_item(1, _TWO, 3000), *weapons[1:]]
    rings = [_item(1, _RING, 900, bonding=1), _item(2, _RING, 500)]
    # The three kinds: worn weapon 1 and off hand 9, a two-hander of 20 (+10),
    # a one-hander of 12 (+11) that shares a limit category with the only
    # off-hand upgrade, 10 (+1).
    two, worn, held = _item(1, _TWO, 2000), _item(8, _ONE, 100), _item(9, _OFF, 900)
    one = _item(2, _ONE, 1200, limit_category=7)
    other = _item(3, _OFF, 1000, limit_category=7)
    sword = _item(2, _ONE, 1200, limit_category=7)
    knife, orb = _item(4, _ONE, 1100), _item(3, _OFF, 1400, limit_category=7)
    named: list[tuple[str, twink.TwinkPanel]] = [
        (
            "a one-hander with the off hand as it is beats both",
            _panel([two, one, other, worn, held], {16: 8, 17: 9}),
        ),
        (
            "a good off hand worn and no off-hand upgrade",
            _panel([two, one, worn, held], {16: 8, 17: 9}),
        ),
        ("an empty main hand beside a worn off hand", _panel([two, one, held], {17: 9})),
        (
            "a second one-hander with the best off hand beats the best one-hander alone",
            _panel([two, sword, knife, orb, worn, held], {16: 8, 17: 9}),
        ),
        ("the pair beats a two-hander behind a list of one", _panel(weapons, {16: 4, 17: 5}, 1)),
        ("the two-hander beats the pair", _panel(big, {16: 4, 17: 5})),
        ("empty hands and no one-hander", _panel([weapons[0], weapons[2]], {})),
        ("empty hands where the pair wins", _panel(weapons[:3], {})),
        ("a bound ring of unknown source for both fingers", _panel(rings, {})),
    ]
    out = [
        {"name": n, "report": {"twink": p.model_dump(mode="json")}, **_steps(p)} for n, p in named
    ]
    # A report from an app that did not know a quest gives its ring once: the
    # input has the quest and no mark, the answer is the one with the mark.
    quest = twink.TwinkSource(kind="quest", id=8, name="Constructed Quest")

    def given(panel: twink.TwinkPanel) -> twink.TwinkPanel:
        slots = [
            s.model_copy(
                update={
                    "candidates": [
                        c.model_copy(update={"sources": [quest]}) if c.item_id == 1 else c
                        for c in s.candidates
                    ]
                }
            )
            for s in panel.slots
        ]
        return panel.model_copy(update={"slots": slots, "sources_read": True})

    out.append(
        {
            "name": "a bound ring only a quest gives, unmarked in the report",
            "report": {"twink": given(_panel(rings, {})).model_dump(mode="json")},
            **_steps(given(_panel(rings, {}, once=lambda item: item == 1))),
        }
    )
    return out


def main(build: str) -> None:
    source = _twink_config()
    slots = _slot_table().table.slots
    OUT.mkdir(parents=True, exist_ok=True)
    tables = twink.load_tables(build, _reader(build))
    for class_file, class_id, race_id, bracket in SAMPLE:
        panel = twink.build_panel(
            tables,
            source.config,
            filled=[],
            slot_names=slots,
            class_file=class_file,
            class_id=class_id,
            race_id=race_id,
            level=bracket,
            bracket=bracket,
            weights_name=None,
            weights_source=source.source,
            version=build,
            top=twink.TOP_DEFAULT,
        )
        body = {
            "constructed": "a class, race and level with no gear, over the recorded tables of this build",
            "build": build,
            "class_file": class_file,
            "class_id": class_id,
            "race_id": race_id,
            "bracket": bracket,
            "weights_name": panel.weights_name,
            "planner": panel.planner,
            "slots": [
                {
                    "slot": s.slot,
                    "candidates": [
                        [c.item_id, c.suffix.id if c.suffix else None, c.score, c.required_level]
                        for c in s.candidates
                    ],
                }
                for s in panel.slots
            ],
            **_steps(panel),
        }
        path = OUT / f"{class_file}-{race_id}-{bracket}.json"
        path.write_text(json.dumps(body, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {path}")
    path = OUT / "steps-cases.json"
    path.write_text(json.dumps(_cases(), indent=1) + "\n", encoding="utf-8")
    print(f"wrote {path}")


if __name__ == "__main__":
    main(sys.argv[1])

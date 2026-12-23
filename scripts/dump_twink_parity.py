"""Dump what `battlehoned char upgrades` computes for three constructed characters, for the site's parity test (M26-31).

The site's best-item files come from `scripts/gen_web_twink.py`, which reads
the recorded fixtures and calls `twink.build_panel` itself, so a test of the
files against that same call grades nothing. This script takes the other road:
the CLI's own pieces (`_open_cached_gamedata`, `_twink_config`, `_slot_table`),
reading the tables battlehoned cached from wago.tools on the machine it runs on
(a hand-run step, never from a test; nothing is fetched), for characters that
are constructed (a class, a race, a level, no gear). It writes
`web/fixtures/twink-parity/<CLASS>-<race>-<bracket>.json`, which
`web/tests/unit/twinkParity.test.ts` compares with the site's `lookupReport`.

    uv run python scripts/dump_twink_parity.py 1.60.1.71542
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

from battlehoned import twink
from battlehoned.cli._cmd_char import _open_cached_gamedata, _slot_table, _twink_config

OUT = Path(__file__).resolve().parents[1] / "web" / "fixtures" / "twink-parity"
# (class token, ChrClasses id, race id, bracket): constructed characters.
SAMPLE = (("MAGE", 8, 1, 49), ("ROGUE", 4, 2, 29), ("WARRIOR", 1, 3, 59))


def main(build: str) -> None:
    source = _twink_config()
    slots = _slot_table().table.slots
    OUT.mkdir(parents=True, exist_ok=True)
    with _open_cached_gamedata() as data:
        tables = twink.load_tables(build, lambda name: data.rows(name, build))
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
            "constructed": "a class, race and level with no gear; the panel is the CLI's own path over battlehoned's cached tables",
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
        }
        path = OUT / f"{class_file}-{race_id}-{bracket}.json"
        path.write_text(json.dumps(body, indent=1) + "\n", encoding="utf-8")
        print(f"wrote {path}")


if __name__ == "__main__":
    main(sys.argv[1])

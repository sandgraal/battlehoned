"""Write the bracket best-item table the site's lookup reads (M26-22).

ADR-0050 decision 4: a looked-up character shows the bracket readiness view.
The site has no game tables, so this script runs the local `char twink`
(`wowlab_core.twink.build_panel`, with the shipped `twink.toml`) over the
recorded wago.tools game tables in `lab/core/tests/fixtures/wago/` and writes
what readiness needs into one JSON file:

- `web/src/generated/twink-best.json`, keyed by the full build string (L5:
  one entry per build, and a build's entry is never replaced by another's).
  Each build holds its scopes (a class, a race, a weight set); each scope
  holds, per bracket, each slot's best items in `TwinkCandidate`'s shape
  (ids, names, scores, stats, required levels, Wowhead addresses), the
  ForeverTwinking planner address, and an `items` map that scores every
  weapon and armour piece of the tables with the scope's weights, as
  `twink.score_worn` scores a worn one, so the site can score the items a
  looked-up character wears. It holds no asset bytes, no art and no icon.

**Where the data comes from, and why the scope is narrow.** The recorded
tables are ID-filtered subsets (`lab/core/tests/fixtures/README.md`, the
`wago/*.1.60.1.70888*` rows): every item `twink` ranks in the top five of a
slot for an Undead warlock with the affliction weights at brackets 19 and
29 on the full tables of build 1.60.1.70888, and the README records that on
the subsets those two brackets' lists are the full tables' (checked by
running both). For any other class, race, weight set or bracket the subsets
would give a short and wrong list, so `SOURCES` names only that scope, and
the site says plainly that it has no table for anything else. Widening it
needs a recording of the full tables (a hand-run fetch, ADR-0012), not a
change here beyond `SOURCES`.

What the table does not have, because it lives only on a player's computer:
the game's hotfix cache (items the server sends as hotfixes, which
wago.tools' copy lacks; M22-23) and the QuestieDB addon (where each item
comes from; M22-30). The local tool reads both; the site says it has
neither.

    uv run python scripts/gen_web_twink.py           # write the file
    uv run python scripts/gen_web_twink.py --check   # exit 1 if it is stale

`tests/scripts/test_gen_web_twink.py` runs `--check` in the test suite. Reads
nothing but the package and the recorded fixtures; no install, no network.
The script is not library code (L6 binds `wowlab_core`): the build and the
scope below are its recorded inputs.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from wowlab_core import gear, twink

ROOT = Path(__file__).resolve().parents[1]
OUT_FILE = ROOT / "web" / "src" / "generated" / "twink-best.json"
WAGO = ROOT / "lab" / "core" / "tests" / "fixtures" / "wago"
GENERATOR = "scripts/gen_web_twink.py"
TOP = twink.TOP_DEFAULT


@dataclass(frozen=True)
class Scope:
    class_file: str  # twink.toml's class token
    class_id: int  # ChrClasses.ID, the id Blizzard's profile gives as `character_class.id`
    race_id: int  # ChrRaces.ID, Blizzard's `race.id`
    weights: str  # a weight set of twink.toml for the class
    brackets: tuple[int, ...]  # the brackets the recorded tables cover in full


@dataclass(frozen=True)
class Source:
    build: str
    recorded: str  # where the tables came from, in a player's words (shown on the page)
    scopes: tuple[Scope, ...]


# The recorded inputs. Each scope is one the fixture index vouches for: on
# the recorded subsets, its lists are the full tables' (module docstring).
SOURCES: tuple[Source, ...] = (
    Source(
        build="1.60.1.70888",
        # Shown on the page (player copy: no paths). The provenance is the
        # fixture index's wago/*.1.60.1.70888 rows.
        recorded=(
            "wago.tools' copy of the game tables, saved on 23 November 2026 and cut to the "
            "items an Undead warlock's lists at levels 19 and 29 need"
        ),
        scopes=(
            Scope(
                class_file="WARLOCK", class_id=9, race_id=5, weights="affliction", brackets=(19, 29)
            ),
        ),
    ),
)

# The notes of `twink.build_panel` that hold for a table built without the
# player's install: how scores are worked out. The notes about the player's
# own folder (the hotfix cache, QuestieDB, their twink.toml) do not apply.
NOTES = (
    twink.SCORE_NOTE,
    twink.RATING_NOTE,
    twink.SUFFIX_NOTE,
    twink.TWO_HAND_NOTE,
    twink.LEVEL_NOTE,
)


def _recorded(table: str, build: str) -> Path:
    whole = WAGO / f"{table}.{build}.csv"
    path = whole if whole.is_file() else WAGO / f"{table}.{build}.subset.csv"
    if not path.is_file():
        raise SystemExit(f"no recorded {table} table of build {build} under {WAGO}")
    return path


def _reader(build: str) -> Any:
    def rows(table: str) -> Iterator[dict[str, str]]:
        with _recorded(table, build).open(encoding="utf-8", newline="") as handle:
            yield from csv.DictReader(handle)

    return rows


def _candidate(c: twink.TwinkCandidate) -> dict[str, Any]:
    """A candidate as the table keeps it: the panel's, with the fields that
    are set against a worn item (`worn`, `score_gain`, `stat_changes`) left
    for the site to fill, and no icon or sources (neither is in the tables)."""
    out = c.model_dump(mode="json")
    out.update(worn=False, score_gain=None, stat_changes=None, icon=None, source=None)
    out.update(sources=[], source_counts={})
    return out


def _items(
    tables: twink.TwinkTables, config: twink.TwinkConfig, scope: Scope, build: str
) -> dict[str, Any]:
    """Every weapon and armour piece of the tables, scored with the scope's
    weights as a worn one is: with no suffix, and with each of its suffixes."""
    out: dict[str, Any] = {}
    for item_id in sorted(tables.items):
        item_name = tables.items[item_id].name

        def scored(bonus: list[int], item_id: int = item_id, name: str = item_name) -> Any:
            return twink.score_worn(
                tables,
                config,
                item_id=item_id,
                name=name,
                bonus_ids=bonus,
                class_file=scope.class_file,
                weights_name=scope.weights,
                bracket=config.brackets[-1],
                version=build,
            )

        plain = scored([])
        suffixes = {}
        for list_id in tables.suffix_options.get(item_id, ()):
            worn = scored([list_id])
            assert worn.suffix is not None
            suffixes[str(list_id)] = {
                "name": worn.suffix.name,
                "score": worn.score,
                "suffix_score": worn.suffix.score,
            }
        out[str(item_id)] = {
            "name": plain.name,
            "required_level": plain.required_level,
            "score": plain.score,
            "unscored": plain.unscored,
            "stats_from": plain.stats_from,
            "suffixes": suffixes,
        }
    return out


def _scope(
    tables: twink.TwinkTables,
    config: twink.TwinkConfig,
    slot_names: dict[int, str],
    scope: Scope,
    build: str,
) -> dict[str, Any]:
    brackets: dict[str, Any] = {}
    for bracket in scope.brackets:
        panel = twink.build_panel(
            tables,
            config,
            filled=[],
            slot_names=slot_names,
            class_file=scope.class_file,
            class_id=scope.class_id,
            race_id=scope.race_id,
            level=None,
            bracket=bracket,
            weights_name=scope.weights,
            weights_source="default",
            version=build,
            top=TOP,
        )
        brackets[str(bracket)] = {
            "planner": panel.planner,
            "planner_absent": panel.planner_absent,
            "slots": [
                {
                    "slot": s.slot,
                    "slot_name": s.slot_name,
                    "candidates": [_candidate(c) for c in s.candidates],
                }
                for s in panel.slots
            ],
        }
    sets = config.weights[scope.class_file]
    return {
        "class_file": scope.class_file,
        "class_id": scope.class_id,
        "race_id": scope.race_id,
        # The planner's words for the class and race (twink.toml's [planner]),
        # which the site uses to say whom the lists are for.
        "class_word": config.planner.classes[scope.class_file],
        "race_word": config.planner.races[scope.race_id],
        "weights_name": scope.weights,
        "weight_sets": list(sets),
        "weights": dict(sets[scope.weights]),
        "brackets": brackets,
        "items": _items(tables, config, scope, build),
    }


def build() -> dict[str, Any]:
    """The JSON the web app reads."""
    config = twink.shipped_config()
    slot_names = gear.shipped_slot_table().slots
    builds: dict[str, Any] = {}
    for source in SOURCES:
        if source.build in builds:
            raise SystemExit(f"build {source.build} is listed twice")
        tables = twink.load_tables(source.build, _reader(source.build))
        builds[source.build] = {
            "recorded": source.recorded,
            "scopes": [_scope(tables, config, slot_names, s, source.build) for s in source.scopes],
        }
    return {
        "$comment": (
            f"Generated by {GENERATOR} from wowlab_core's twink.toml and the recorded "
            "wago.tools game tables under lab/core/tests/fixtures/wago/; do not edit by hand."
        ),
        "brackets": list(config.brackets),
        "top": TOP,
        "notes": list(NOTES),
        "builds": builds,
    }


def render() -> str:
    return json.dumps(build(), indent=1, ensure_ascii=True) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the file is stale")
    args = parser.parse_args(argv)
    text = render()
    if args.check:
        have = OUT_FILE.read_text(encoding="utf-8") if OUT_FILE.exists() else None
        if have != text:
            print(f"{OUT_FILE.name} is stale: run uv run python {GENERATOR}")
            return 1
        return 0
    OUT_FILE.write_text(text, encoding="utf-8")
    print(f"wrote {OUT_FILE}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Write the bracket best-item tables the site's lookup reads (M26-22, M26-31).

ADR-0050 decision 4: a looked-up character shows the bracket readiness view.
The site has no game tables, so this script runs the local `char twink`
(`battlehoned.twink.build_panel`, with the shipped `upgrades.toml`) over the
recorded wago.tools game tables in `lab/core/tests/fixtures/wago/` and writes
what readiness needs under `web/src/generated/twink-best/`, split so that a
request loads only what it needs (the site reads these files on the server and
never ships them to a browser):

- `index.json`: the brackets, the notes, and per build (L5: one entry per build,
  a build's entry is never replaced by another's) each class's weight sets,
  weights, planner words and the races it has lists for;
- `<build>/items.json`: per item id, what does not depend on the weights: name,
  required level, where its stats came from, the names of its suffixes and,
  for a one-of-a-kind item, that it is (`twink`, "One of a kind");
- `<build>/stats.json`: each item's stat amounts (what a stat aim sets a worn
  item's figure against), the stats' names, and the ids of the two-handed
  weapons, from the whole `Item` table so that one without an `ItemSparse` row
  is known to take both hands;
- `<build>/suffix-stats.json`: per item id and suffix, the suffix's own amounts;
- `<build>/<CLASS>.<weights>.scores.json`: per item id, its score with those
  weights, as `twink.score_worn` scores a worn one (and with each suffix);
- `<build>/<CLASS>.<weights>.<bracket>.json`: the bracket's best items per slot
  (`TwinkCandidate`'s shape, ids, names, scores, stats, required levels,
  Wowhead addresses) and the ForeverTwinking planner address. The main hand's
  list holds the best one-handed weapons and the best two-handed ones (as many
  of each as the other slots hold), because the site can only rank them against
  each other once it knows what the off hand holds. A race changes a
  list only through what it may wear and the factions it may earn, so the file
  holds each distinct list once and says which one each race has.

No file holds an asset byte, art or an icon.

**Where the data comes from.** Two builds are recorded:

- 1.60.1.70888: ID-filtered subsets (`lab/core/tests/fixtures/README.md`, the
  `wago/*.1.60.1.70888*` rows) that give the full tables' lists for an Undead
  warlock with the affliction weights at brackets 19 and 29, and nothing else.
  Its entry stays (L5) and says only that.
- 1.60.1.71542: the whole `Item`, `ItemSparse`, `ItemXBonusTree`,
  `ItemBonusTreeNode`, `Faction`, `RandPropPoints`, `ItemBonus` and
  `ItemNameDescription` tables, as `battlehoned char upgrades` fetched them from
  wago.tools (one request per table) on 22 December 2026 UTC; gzip (`Item`) and xz
  (`ItemSparse`) for the two large ones. With them every class, race and weight set of `upgrades.toml` and
  every bracket it lists has lists. A class or race the shipped config has no
  weights or planner word for gets nothing, and the site says so.

What the tables do not have, because it lives only on a player's computer: the
game's hotfix cache (items the server sends as hotfixes, which wago.tools' copy
lacks; M22-23) and the QuestieDB addon (where each item comes from; M22-30).
The local tool reads both; the site says it has neither.

    uv run python scripts/gen_web_twink.py           # write the files
    uv run python scripts/gen_web_twink.py --check   # exit 1 if they are stale

`tests/scripts/test_gen_web_twink.py` runs `--check` in the test suite. Reads
nothing but the package and the recorded fixtures; no install, no network.
The script is not library code (L6 binds `battlehoned`): the builds and scopes
below are its recorded inputs.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import lzma
import sys
from collections.abc import Iterator
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any

from battlehoned import gear, twink

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "web" / "src" / "generated" / "twink-best"
WAGO = ROOT / "lab" / "core" / "tests" / "fixtures" / "wago"
GENERATOR = "scripts/gen_web_twink.py"
TOP = twink.TOP_DEFAULT
# ChrClasses and ChrRaces ids do not move between builds; the nearest recording.
CLASSES_BUILD = "1.60.1.70058"

# The client's main-hand slot and `Item.InventoryType` of a two-handed weapon.
MAIN_HAND = 16
TWO_HAND_TYPE = 17

# What the site fills in itself: constant in a table built without a player's install.
_SITE_FILLS = ("worn", "score_gain", "stat_changes", "icon", "source", "sources", "source_counts")


@dataclass(frozen=True)
class Source:
    build: str
    recorded: str  # where the tables came from, in a player's words (shown on the page)
    # None: every class, weight set, race of upgrades.toml and every bracket it lists.
    # Else (class token, weight set, race id, brackets) for the recorded subsets' one scope.
    only: tuple[str, str, int, tuple[int, ...]] | None


# The recorded inputs, oldest first. Each is one the fixture index vouches for.
SOURCES: tuple[Source, ...] = (
    Source(
        build="1.60.1.70888",
        recorded=(
            "wago.tools' copy of the game tables, saved on 23 November 2026 and cut to the "
            "items an Undead warlock's lists at levels 19 and 29 need"
        ),
        only=("WARLOCK", "affliction", 5, (19, 29)),
    ),
    Source(
        build="1.60.1.71542",
        recorded="wago.tools' copy of the whole game tables of this build, saved on 22 December 2026",
        only=None,
    ),
)

# The notes of `twink.build_panel` that hold for a table built without the
# player's install: how scores are worked out. The notes about the player's
# own folder (the hotfix cache, QuestieDB, their upgrades.toml) do not apply.
NOTES = (
    twink.SCORE_NOTE,
    twink.RATING_NOTE,
    twink.SUFFIX_NOTE,
    twink.TWO_HAND_NOTE,
    twink.LEVEL_NOTE,
)


def _recorded(table: str, build: str) -> Path:
    for name in (
        f"{table}.{build}.csv",
        f"{table}.{build}.csv.gz",
        f"{table}.{build}.csv.xz",
        f"{table}.{build}.subset.csv",
    ):
        if (WAGO / name).is_file():
            return WAGO / name
    raise SystemExit(f"no recorded {table} table of build {build} under {WAGO}")


def _reader(build: str) -> Any:
    def rows(table: str) -> Iterator[dict[str, str]]:
        path = _recorded(table, build)
        if path.suffix in (".gz", ".xz"):
            unpack = gzip.decompress if path.suffix == ".gz" else lzma.decompress
            text = unpack(path.read_bytes()).decode("utf-8")
            yield from csv.DictReader(io.StringIO(text, newline=""))
            return
        with path.open(encoding="utf-8", newline="") as handle:
            yield from csv.DictReader(handle)

    return rows


def _class_ids() -> dict[str, int]:
    """Blizzard's `character_class.id` for each class token: the recorded ChrClasses rows."""
    path = _recorded("ChrClasses", CLASSES_BUILD)
    with path.open(encoding="utf-8", newline="") as handle:
        return {r["Filename"]: int(r["ID"]) for r in csv.DictReader(handle)}


def _candidate(c: twink.TwinkCandidate) -> dict[str, Any]:
    """A candidate as the table keeps it: the panel's, without the fields the
    site fills in itself (`_SITE_FILLS`: set against a worn item, or absent
    from the tables: no icon, no sources)."""
    out = c.model_dump(mode="json")
    for key in _SITE_FILLS:
        out.pop(key)
    # Said only of the few items that are one of a kind (M31-10).
    for key in ("unique", "limit_category"):
        if not out[key]:
            out.pop(key)
    return out


@dataclass(frozen=True)
class Stats:
    """Stat amounts as flat `[stat, amount, ...]` lists: they do not depend on
    the weights."""

    names: dict[str, str]
    items: dict[str, list[int]]
    suffixes: dict[str, dict[str, list[int]]]


def _flat(stats: list[twink.TwinkStat], names: dict[str, str]) -> list[int]:
    for s in stats:
        names[str(s.stat)] = s.name
    return [n for s in stats for n in (s.stat, s.amount)]


def _item_rows(
    tables: twink.TwinkTables, config: twink.TwinkConfig, class_file: str, weights: str, build: str
) -> tuple[dict[str, Any], dict[str, Any], Stats]:
    """Every weapon and armour piece of the tables scored with the weights as a
    worn one is (with no suffix, and with each of its suffixes): the facts that
    do not depend on the weights, and the scores."""
    facts: dict[str, Any] = {}
    scores: dict[str, Any] = {}
    stats = Stats({}, {}, {})
    for item_id in sorted(tables.items):
        item_name = tables.items[item_id].name

        def scored(bonus: list[int], item_id: int = item_id, name: str = item_name) -> Any:
            return twink.score_worn(
                tables,
                config,
                item_id=item_id,
                name=name,
                bonus_ids=bonus,
                class_file=class_file,
                weights_name=weights,
                bracket=config.brackets[-1],
                version=build,
            )

        plain = scored([])
        suffix_names: dict[str, Any] = {}
        suffix_scores: dict[str, Any] = {}
        for list_id in tables.suffix_options.get(item_id, ()):
            worn = scored([list_id])
            assert worn.suffix is not None
            suffix_names[str(list_id)] = worn.suffix.name
            suffix_scores[str(list_id)] = [worn.score, worn.suffix.score]
            stats.suffixes.setdefault(str(item_id), {})[str(list_id)] = _flat(
                worn.suffix.stats, stats.names
            )
        if plain.stats:
            stats.items[str(item_id)] = _flat(plain.stats, stats.names)
        facts[str(item_id)] = [plain.name, plain.required_level, plain.stats_from, suffix_names]
        if plain.unique or plain.limit_category:
            # A fifth entry, only for the few items that are one of a kind (M31-10).
            facts[str(item_id)].append([int(plain.unique), plain.limit_category])
        scores[str(item_id)] = [plain.score, plain.unscored, suffix_scores]
    return facts, scores, stats


def _two_handed(build: str) -> list[int]:
    """Every two-handed weapon of `Item`, with or without an `ItemSparse` row."""
    return sorted(
        int(r["ID"]) for r in _reader(build)("Item") if int(r["InventoryType"]) == TWO_HAND_TYPE
    )


def _hands(
    tables: twink.TwinkTables, config: twink.TwinkConfig
) -> tuple[twink.TwinkTables, twink.TwinkTables]:
    """The tables cut to the main hand's one-handed items, and to its two-handed ones."""
    main = {
        i: item
        for i, item in tables.items.items()
        if MAIN_HAND in config.slots.get(item.inventory_type, [])
    }
    return (
        replace(
            tables,
            items={i: x for i, x in main.items() if x.inventory_type != TWO_HAND_TYPE},
        ),
        replace(
            tables,
            items={i: x for i, x in main.items() if x.inventory_type == TWO_HAND_TYPE},
        ),
    )


def _listed(slot: int, found: list[twink.TwinkCandidate]) -> list[twink.TwinkCandidate]:
    """`found` cut as the table keeps it. A paired slot holds a few more than
    it shows where one of those shown is one of a kind, for the site to fall
    back on; the other slots, and a list it cannot take from, hold `TOP`."""
    kinds = any(c.unique or c.limit_category for c in found[:TOP])
    return found[: TOP + twink.SPARE if kinds and slot in twink.PARTNER else TOP]


def _bracket_file(
    tables: twink.TwinkTables,
    hands: tuple[twink.TwinkTables, twink.TwinkTables],
    config: twink.TwinkConfig,
    slot_names: dict[int, str],
    class_file: str,
    class_id: int,
    weights: str,
    races: tuple[int, ...],
    bracket: int,
    build: str,
) -> dict[str, Any]:
    variants: list[Any] = []
    by_race: dict[str, Any] = {}
    for race_id in races:

        def panel_of(of: twink.TwinkTables, race_id: int = race_id) -> twink.TwinkPanel:
            return twink.build_panel(
                of,
                config,
                filled=[],
                slot_names=slot_names,
                class_file=class_file,
                class_id=class_id,
                race_id=race_id,
                level=None,
                bracket=bracket,
                weights_name=weights,
                weights_source="default",
                version=build,
                # The site shares a one-of-a-kind item out itself, so a paired
                # slot holds a few more than it shows.
                top=TOP + twink.SPARE,
                share=False,
            )

        panel = panel_of(tables)
        main = [
            c
            for of in hands
            for s in panel_of(of).slots
            if s.slot == MAIN_HAND
            for c in _listed(MAIN_HAND, s.candidates)
        ]
        # The panel's order: score, then item level, then id.
        main.sort(key=lambda c: (-c.score, -c.item_level, c.item_id))
        slots = [
            {
                "slot": s.slot,
                "slot_name": s.slot_name,
                "candidates": [
                    _candidate(c)
                    for c in (main if s.slot == MAIN_HAND else _listed(s.slot, s.candidates))
                ],
            }
            for s in panel.slots
        ]
        if slots not in variants:
            variants.append(slots)
        by_race[str(race_id)] = [variants.index(slots), panel.planner, panel.planner_absent]
    return {"variants": variants, "races": by_race}


def _dump(obj: Any) -> str:
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=True) + "\n"


def build() -> dict[str, str]:
    """Every file to write, by path under `OUT_DIR`."""
    config = twink.shipped_config()
    slot_names = gear.shipped_slot_table().slots
    class_ids = _class_ids()
    files: dict[str, str] = {}
    builds: dict[str, Any] = {}
    for source in SOURCES:
        if source.build in builds:
            raise SystemExit(f"build {source.build} is listed twice")
        tables = twink.load_tables(source.build, _reader(source.build))
        classes: dict[str, Any] = {}
        facts: dict[str, Any] | None = None
        stats: Stats | None = None
        hands = _hands(tables, config)
        for class_file, sets in config.weights.items():
            if source.only is not None and class_file != source.only[0]:
                continue
            races = tuple(sorted(config.planner.races))
            brackets = tuple(config.brackets)
            names = list(sets)
            if source.only is not None:
                names = [source.only[1]]
                races = (source.only[2],)
                brackets = source.only[3]
            for weights in names:
                got_facts, scores, got_stats = _item_rows(
                    tables, config, class_file, weights, source.build
                )
                if facts is None:
                    facts, stats = got_facts, got_stats
                elif got_facts != facts or got_stats != stats:
                    raise SystemExit(f"item facts of {class_file} {weights} differ from the first")
                path = f"{source.build}/{class_file}.{weights}"
                files[f"{path}.scores.json"] = _dump(scores)
                for bracket in brackets:
                    files[f"{path}.{bracket}.json"] = _dump(
                        _bracket_file(
                            tables,
                            hands,
                            config,
                            slot_names,
                            class_file,
                            class_ids[class_file],
                            weights,
                            races,
                            bracket,
                            source.build,
                        )
                    )
            classes[class_file] = {
                "class_id": class_ids[class_file],
                # The planner's words for the class and races (upgrades.toml's
                # [planner]), which the site uses to say whom the lists are for.
                "class_word": config.planner.classes[class_file],
                "weight_sets": names,
                "weights": {n: dict(sets[n]) for n in names},
                "races": {str(r): config.planner.races[r] for r in races},
                "brackets": list(brackets),
            }
        assert facts is not None and stats is not None
        files[f"{source.build}/items.json"] = _dump(facts)
        files[f"{source.build}/stats.json"] = _dump(
            {"names": stats.names, "two_hand": _two_handed(source.build), "items": stats.items}
        )
        files[f"{source.build}/suffix-stats.json"] = _dump(stats.suffixes)
        builds[source.build] = {"recorded": source.recorded, "classes": classes}
    files["index.json"] = _dump(
        {
            "$comment": (
                f"Generated by {GENERATOR} from battlehoned's upgrades.toml and the recorded "
                "wago.tools game tables under lab/core/tests/fixtures/wago/; do not edit by hand."
            ),
            "brackets": list(config.brackets),
            "top": TOP,
            "notes": list(NOTES),
            "builds": builds,
        }
    )
    return files


def _on_disk(out_dir: Path) -> set[str]:
    if not out_dir.is_dir():
        return set()
    return {p.relative_to(out_dir).as_posix() for p in out_dir.rglob("*.json")}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the files are stale")
    args = parser.parse_args(argv)
    files = build()
    out_dir = OUT_DIR
    if args.check:
        have = _on_disk(out_dir)
        stale = sorted(have ^ set(files))
        stale += sorted(
            name
            for name, text in files.items()
            if name in have and (out_dir / name).read_text(encoding="utf-8") != text
        )
        if stale:
            shown = ", ".join(stale[:5]) + (" ..." if len(stale) > 5 else "")
            print(
                f"{out_dir.name}/ is stale ({len(stale)} files: {shown}): run uv run python {GENERATOR}"
            )
            return 1
        return 0
    for name in _on_disk(out_dir) - set(files):
        (out_dir / name).unlink()
    for name, text in files.items():
        path = out_dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    total = sum(len(t) for t in files.values())
    print(f"wrote {len(files)} files, {total} bytes, under {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

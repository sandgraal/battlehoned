"""Grades for `scripts/gen_web_twink.py` and the files it writes (M26-22, M26-31).

The committed `web/src/generated/twink-best/` must be what the generator
writes from `upgrades.toml` and the recorded wago.tools tables today (the
`--check` test is the drift gate CI runs). Beyond that:

- the 70888 table's scores agree with real `char twink --json` output on the
  captured install (`web/fixtures/character/level-30/char-twink.json`,
  M26-12), so the site scores a looked-up item as the local tool does;
- the 71542 table (the whole game tables) has lists for every class, race,
  weight set and bracket of the shipped config, and a sample of them is the
  panel `twink.build_panel` makes from the same recordings;
- each class and race id is the recorded `ChrClasses` and `ChrRaces` rows';
- builds are keyed and listed once (L5), and the recorded tables each have a
  provenance row in the fixture index;
- no file is over the repository's 512 KB limit, and the files are ASCII and
  hold no icon, no source and no asset.
"""

from __future__ import annotations

import csv
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from battlehoned import gear, twink

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "gen_web_twink.py"
OUT = ROOT / "web" / "src" / "generated" / "twink-best"
WAGO = ROOT / "lab" / "core" / "tests" / "fixtures" / "wago"
INDEX = ROOT / "lab" / "core" / "tests" / "fixtures" / "README.md"
LEVEL_30 = ROOT / "web" / "fixtures" / "character" / "level-30" / "char-twink.json"
SUBSET = "1.60.1.70888"
WHOLE = "1.60.1.71542"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("gen_web_twink", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


gen = _load()


@pytest.fixture(scope="module")
def built() -> dict[str, str]:
    """The generator's files, built once (about 30 s)."""
    return gen.build()


@pytest.fixture(scope="module")
def index() -> dict[str, Any]:
    return json.loads((OUT / "index.json").read_text(encoding="utf-8"))


def _read(rel: str) -> Any:
    return json.loads((OUT / rel).read_text(encoding="utf-8"))


def test_committed_files_are_current(
    built: dict[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gen, "build", lambda: built)
    assert gen.main(["--check"]) == 0, "run: uv run python scripts/gen_web_twink.py"


def test_check_reports_a_stale_or_missing_or_stray_file(
    built: dict[str, str], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(gen, "build", lambda: {"index.json": "{}\n"})
    stale = tmp_path / "a"
    stale.mkdir()
    (stale / "index.json").write_text("[]\n", encoding="utf-8")
    monkeypatch.setattr(gen, "OUT_DIR", stale)
    assert gen.main(["--check"]) == 1
    assert (stale / "index.json").read_text(encoding="utf-8") == "[]\n", "--check never writes"
    (stale / "index.json").write_text("{}\n", encoding="utf-8")
    assert gen.main(["--check"]) == 0
    (stale / "stray.json").write_text("{}\n", encoding="utf-8")
    assert gen.main(["--check"]) == 1, "a file the generator no longer writes is stale"
    monkeypatch.setattr(gen, "OUT_DIR", tmp_path / "absent")
    assert gen.main(["--check"]) == 1


def test_the_files_are_small_ascii_and_carry_no_asset() -> None:
    files = sorted(OUT.rglob("*.json"))
    assert len(files) > 90
    for path in files:
        raw = path.read_bytes()
        assert len(raw) < 512 * 1024, f"{path.name} is over the repository's 512 KB limit"
        assert raw.isascii(), "ensure_ascii keeps every bidi or control character escaped"
        assert b"zamimg" not in raw and b"FileDataID" not in raw
    for path in OUT.glob("*/*.[0-9]*.json"):
        for variant in json.loads(path.read_text(encoding="utf-8"))["variants"]:
            for slot in variant:
                for c in slot["candidates"]:
                    assert not set(gen._SITE_FILLS) & set(c), "the site fills these in itself"


def test_builds_are_keyed_and_listed_once(index: dict[str, Any]) -> None:
    builds = [s.build for s in gen.SOURCES]
    assert len(builds) == len(set(builds))
    assert list(index["builds"]) == builds
    for build in builds:
        for table in ("Item", "ItemSparse", "RandPropPoints", "Faction", "ItemBonusTreeNode"):
            assert gen._recorded(table, build).is_file()
        assert (OUT / build / "items.json").is_file()


def test_every_recorded_table_of_the_whole_build_has_a_provenance_row() -> None:
    text = INDEX.read_text(encoding="utf-8")
    for table in (
        "Item",
        "ItemSparse",
        "ItemXBonusTree",
        "ItemBonusTreeNode",
        "Faction",
        "RandPropPoints",
        "ItemBonus",
        "ItemNameDescription",
    ):
        path = gen._recorded(table, WHOLE)
        assert f"`wago/{path.name}`" in text, f"{path.name} has no row in the fixture index"
        assert ".subset." not in path.name, "the whole tables, not a cut"


def test_the_subset_scope_is_one_the_fixture_index_vouches_for(index: dict[str, Any]) -> None:
    text = INDEX.read_text(encoding="utf-8")
    row = next(
        line for line in text.splitlines() if "`wago/ItemSparse.1.60.1.70888.subset.csv`" in line
    )
    assert "at brackets 19 and 29" in row and "Undead, affliction weights" in row
    assert "On the subsets the 19 and 29 lists are the full tables'" in row
    classes = index["builds"][SUBSET]["classes"]
    assert list(classes) == ["WARLOCK"]
    warlock = classes["WARLOCK"]
    assert (warlock["weight_sets"], warlock["races"], warlock["brackets"]) == (
        ["affliction"],
        {"5": "undead"},
        [19, 29],
    )


def test_the_whole_build_covers_every_class_race_weight_set_and_bracket(
    index: dict[str, Any],
) -> None:
    config = twink.shipped_config()
    classes = index["builds"][WHOLE]["classes"]
    assert set(classes) == set(config.weights)
    for class_file, sets in config.weights.items():
        c = classes[class_file]
        assert c["weight_sets"] == list(sets)
        assert c["brackets"] == list(config.brackets)
        assert {int(r) for r in c["races"]} == set(config.planner.races)
        for weights in sets:
            assert (OUT / WHOLE / f"{class_file}.{weights}.scores.json").is_file()
            for bracket in config.brackets:
                lists = _read(f"{WHOLE}/{class_file}.{weights}.{bracket}.json")
                assert set(lists["races"]) == {str(r) for r in config.planner.races}
                assert lists["variants"], (class_file, weights, bracket)
                # A race changes a list only through what it may wear and earn: few variants.
                assert len(lists["variants"]) <= 4


# Parity with `char twink`: the sample's classes, races and brackets, each set
# against `build_panel` over the same recordings (the function `char twink` calls).
SAMPLE = [
    ("MAGE", 1, "frost", 39),
    ("ROGUE", 2, "combat", 49),
    ("PALADIN", 3, "retribution", 59),
    ("HUNTER", 8, "marksmanship", 19),
    ("DRUID", 6, "feral", 29),
    ("WARRIOR", 4, "arms", 59),
    ("PRIEST", 7, "shadow", 39),
    ("SHAMAN", 2, "enhancement", 29),
    ("WARLOCK", 5, "destruction", 49),
]


@pytest.fixture(scope="module")
def whole_tables() -> twink.TwinkTables:
    return twink.load_tables(WHOLE, gen._reader(WHOLE))


def _kept(slot: int, found: list[twink.TwinkCandidate]) -> list[twink.TwinkCandidate]:
    """What a table holds of a slot's list, said here apart from the generator:
    five, or eight where the slot is one of a pair (rings, trinkets, hands) and
    one of its five is one of a kind."""
    pair = slot in (11, 12, 13, 14, 16, 17)
    kinds = [c for c in found[:5] if c.unique or c.limit_category != 0]
    return found[:8] if pair and kinds else found[:5]


@pytest.mark.parametrize(("class_file", "race", "weights", "bracket"), SAMPLE)
def test_the_lists_are_the_panels(
    whole_tables: twink.TwinkTables, class_file: str, race: int, weights: str, bracket: int
) -> None:
    config = twink.shipped_config()
    panel = twink.build_panel(
        whole_tables,
        config,
        filled=[],
        slot_names=gear.shipped_slot_table().slots,
        class_file=class_file,
        class_id=gen._class_ids()[class_file],
        race_id=race,
        level=None,
        bracket=bracket,
        weights_name=weights,
        weights_source="default",
        version=WHOLE,
        top=twink.TOP_DEFAULT + twink.SPARE,
        share=False,
    )
    lists = _read(f"{WHOLE}/{class_file}.{weights}.{bracket}.json")
    variant, planner, absent = lists["races"][str(race)]
    assert planner == panel.planner and absent == panel.planner_absent
    got = [
        (s["slot"], [(c["item_id"], c["score"]) for c in s["candidates"]])
        for s in lists["variants"][variant]
    ]
    want = [
        (s.slot, [(c.item_id, c.score) for c in _kept(s.slot, s.candidates)]) for s in panel.slots
    ]
    # The main hand's list holds both kinds (M30-27); by score, its first are the panel's.
    got = [(n, c[: twink.TOP_DEFAULT] if n == gen.MAIN_HAND else c) for n, c in got]
    want = [(n, c[: twink.TOP_DEFAULT] if n == gen.MAIN_HAND else c) for n, c in want]
    assert got == want
    assert any(cands for _, cands in got), "a class with no best item anywhere is a broken table"


@pytest.mark.parametrize(("class_file", "race", "weights", "bracket"), SAMPLE)
def test_the_main_hand_keeps_the_best_of_both_kinds(
    whole_tables: twink.TwinkTables, class_file: str, race: int, weights: str, bracket: int
) -> None:
    config = twink.shipped_config()
    lists = _read(f"{WHOLE}/{class_file}.{weights}.{bracket}.json")
    slots = lists["variants"][lists["races"][str(race)][0]]
    got = next(s["candidates"] for s in slots if s["slot"] == gen.MAIN_HAND)
    for two_hand, of in zip((False, True), gen._hands(whole_tables, config), strict=True):
        panel = twink.build_panel(
            of,
            config,
            filled=[],
            slot_names=gear.shipped_slot_table().slots,
            class_file=class_file,
            class_id=gen._class_ids()[class_file],
            race_id=race,
            level=None,
            bracket=bracket,
            weights_name=weights,
            weights_source="default",
            version=WHOLE,
            top=twink.TOP_DEFAULT + twink.SPARE,
            share=False,
        )
        best = _kept(
            16,
            next(s.candidates for s in panel.slots if s.slot == gen.MAIN_HAND),
        )
        assert [c["item_id"] for c in got if c["two_hand"] is two_hand] == [c.item_id for c in best]
    keys = [(-c["score"], -c["item_level"], c["item_id"]) for c in got]
    assert keys == sorted(keys)


def test_the_stats_files_hold_the_worn_items_amounts(whole_tables: twink.TwinkTables) -> None:
    config = twink.shipped_config()
    stats = _read(f"{WHOLE}/stats.json")
    suffixes = _read(f"{WHOLE}/suffix-stats.json")

    def flat(found: list[twink.TwinkStat]) -> list[int]:
        return [n for s in found for n in (s.stat, s.amount)]

    with_suffix = next(i for i in sorted(whole_tables.items) if whole_tables.suffix_options.get(i))
    for item_id in [4368, with_suffix, *sorted(whole_tables.items)[::500]]:
        lists = whole_tables.suffix_options.get(item_id, ())
        for bonus in ([], list(lists[:1])):
            worn = twink.score_worn(
                whole_tables,
                config,
                item_id=item_id,
                name=whole_tables.items[item_id].name,
                bonus_ids=bonus,
                class_file="MAGE",
                weights_name="frost",
                bracket=config.brackets[-1],
                version=WHOLE,
            )
            if not bonus:
                assert stats["items"].get(str(item_id), []) == flat(worn.stats)
            else:
                assert worn.suffix is not None
                assert suffixes[str(item_id)][str(bonus[0])] == flat(worn.suffix.stats)
    assert stats["items"]["4368"] == [6, 4, 7, 4]
    assert [stats["names"][n] for n in ("6", "7")] == ["spirit", "stamina"]


def test_two_handers_are_every_one_of_the_item_table(whole_tables: twink.TwinkTables) -> None:
    listed = set(_read(f"{WHOLE}/stats.json")["two_hand"])
    scored = {i for i, x in whole_tables.items.items() if x.inventory_type == gen.TWO_HAND_TYPE}
    assert scored < listed, "items without an ItemSparse row take both hands too"


def test_the_sites_words_are_the_apps() -> None:
    text = (ROOT / "web" / "src" / "lib" / "character.ts").read_text(encoding="utf-8")
    for words in (
        twink._EFFECT_WORDS,
        twink._EFFECTS_TOO,
        twink._ONE_HAND_WORDS,
        twink._OFF_HAND_UNSCORED_WORDS,
    ):
        assert f'= "{words}";' in text


def test_item_scores_are_score_worn(whole_tables: twink.TwinkTables) -> None:
    config = twink.shipped_config()
    scores = _read(f"{WHOLE}/MAGE.frost.scores.json")
    facts = _read(f"{WHOLE}/items.json")
    assert set(scores) == set(facts) == {str(i) for i in whole_tables.items}
    for item_id in sorted(whole_tables.items)[:: len(whole_tables.items) // 25]:
        worn = twink.score_worn(
            whole_tables,
            config,
            item_id=item_id,
            name=whole_tables.items[item_id].name,
            bonus_ids=[],
            class_file="MAGE",
            weights_name="frost",
            bracket=config.brackets[-1],
            version=WHOLE,
        )
        assert scores[str(item_id)][:2] == [worn.score, worn.unscored]
        assert facts[str(item_id)][:3] == [worn.name, worn.required_level, worn.stats_from]


def test_scores_agree_with_real_char_twink_output() -> None:
    """Every worn item the real level 30 report scores has the same score in
    the table of the tables it used (same build, same weights), and every best
    item it lists the table knows. A worn item scored from its suffix alone
    (M31-01: no item row) is in no table."""
    report = json.loads(LEVEL_30.read_text(encoding="utf-8"))["body"]["twink"]
    assert report["tables_build"] == WHOLE
    assert (report["class_file"], report["race_id"]) == ("WARLOCK", 5)
    scores = _read(f"{WHOLE}/WARLOCK.{report['weights_name']}.scores.json")
    facts = _read(f"{WHOLE}/items.json")
    checked = 0
    for slot in report["slots"]:
        worn = slot["worn"]
        if worn is None or worn["item_id"] is None:
            continue
        key = str(worn["item_id"])
        if worn["score"] is None:
            assert key not in scores or scores[key][0] is None, worn["item_id"]
            continue
        if key not in scores:
            assert worn["suffix"] is not None and worn["required_level"] is None
            continue
        assert worn["suffix"] is None
        assert scores[key][0] == worn["score"]
        assert facts[key][1] == worn["required_level"]
        checked += 1
    assert checked >= 5
    for slot in report["slots"]:
        for c in slot["candidates"]:
            assert facts[str(c["item_id"])][1] == c["required_level"]


def test_the_subset_lists_are_the_panels() -> None:
    lists = _read(f"{SUBSET}/WARLOCK.affliction.29.json")
    variant, planner, _ = lists["races"]["5"]
    feet = next(s for s in lists["variants"][variant] if s["slot"] == 8)
    assert [c["item_id"] for c in feet["candidates"]][:2] == [20162, 4320]
    assert planner == "https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l29"
    assert not (OUT / SUBSET / "WARLOCK.affliction.39.json").exists()


def _ids(table: str, build: str, column: str, value: str) -> list[int]:
    with (WAGO / f"{table}.{build}.csv").open(encoding="utf-8", newline="") as handle:
        return [int(r["ID"]) for r in csv.DictReader(handle) if r[column] == value]


def test_class_and_race_ids_are_the_recorded_tables(index: dict[str, Any]) -> None:
    # The nearest recordings of ChrClasses and ChrRaces (1.60.1.70058); ids do not move between builds.
    for build in index["builds"].values():
        for class_file, c in build["classes"].items():
            assert _ids("ChrClasses", gen.CLASSES_BUILD, "Filename", class_file) == [c["class_id"]]
    assert _ids("ChrRaces", gen.CLASSES_BUILD, "Name_lang", "Undead") == [5]
    config = twink.shipped_config()
    names = {
        1: "Human",
        2: "Orc",
        3: "Dwarf",
        4: "Night Elf",
        5: "Undead",
        6: "Tauren",
        7: "Gnome",
        8: "Troll",
    }
    for race_id in config.planner.races:
        assert race_id in _ids("ChrRaces", gen.CLASSES_BUILD, "Name_lang", names[race_id])

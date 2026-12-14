"""Grades for `scripts/gen_web_twink.py` and the file it writes (M26-22).

The committed `web/src/generated/twink-best.json` must be what the generator
writes from `twink.toml` and the recorded wago.tools tables today (the
`--check` test is the drift gate CI runs). Beyond that:

- the table's scores agree with real `char twink --json` output on the
  captured install (`web/fixtures/character/level-30/char-twink.json`,
  M26-12: the macos-70888 warlock's worn items, scored on the same
  recordings), so the site scores a looked-up item as the local tool does;
- each scope's class and race ids are the recorded `ChrClasses` and
  `ChrRaces` rows' (Blizzard's profile gives those ids);
- each scope is one the fixture index vouches for (its brackets' lists on
  the recorded subsets are the full tables'), and the build is keyed (L5);
- the file is ASCII (so it holds no raw bidi character) and holds no icon,
  no source and no asset.
"""

from __future__ import annotations

import csv
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "gen_web_twink.py"
OUT = ROOT / "web" / "src" / "generated" / "twink-best.json"
WAGO = ROOT / "lab" / "core" / "tests" / "fixtures" / "wago"
INDEX = ROOT / "lab" / "core" / "tests" / "fixtures" / "README.md"
LEVEL_30 = ROOT / "web" / "fixtures" / "character" / "level-30" / "char-twink.json"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("gen_web_twink", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


gen = _load()


@pytest.fixture(scope="module")
def data() -> dict:
    return json.loads(OUT.read_text(encoding="utf-8"))


def test_committed_file_is_current() -> None:
    assert gen.main(["--check"]) == 0, "run: uv run python scripts/gen_web_twink.py"


def test_check_reports_a_stale_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    stale = tmp_path / "twink-best.json"
    stale.write_text("{}\n", encoding="utf-8")
    monkeypatch.setattr(gen, "OUT_FILE", stale)
    assert gen.main(["--check"]) == 1
    assert stale.read_text(encoding="utf-8") == "{}\n", "--check never writes"


def test_check_reports_a_missing_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gen, "OUT_FILE", tmp_path / "absent.json")
    assert gen.main(["--check"]) == 1
    assert not (tmp_path / "absent.json").exists()


def test_the_file_is_ascii_and_carries_no_asset(data: dict) -> None:
    raw = OUT.read_bytes()
    assert raw.isascii(), "ensure_ascii keeps every bidi or control character escaped"
    for build in data["builds"].values():
        for scope in build["scopes"]:
            for lists in scope["brackets"].values():
                for slot in lists["slots"]:
                    for c in slot["candidates"]:
                        assert c["icon"] is None and c["sources"] == [] and c["source"] is None
    assert b"zamimg" not in raw and b"FileDataID" not in raw


def test_builds_are_keyed_and_listed_once(data: dict) -> None:
    builds = [s.build for s in gen.SOURCES]
    assert len(builds) == len(set(builds))
    assert list(data["builds"]) == builds
    for build in builds:
        for table in ("Item", "ItemSparse", "RandPropPoints"):
            assert gen._recorded(table, build).is_file()


def test_each_scope_is_one_the_fixture_index_vouches_for() -> None:
    index = INDEX.read_text(encoding="utf-8")
    row = next(
        line for line in index.splitlines() if "`wago/ItemSparse.1.60.1.70888.subset.csv`" in line
    )
    assert "at brackets 19 and 29" in row and "Undead, affliction weights" in row
    assert "On the subsets the 19 and 29 lists are the full tables'" in row
    [source] = gen.SOURCES
    assert source.build == "1.60.1.70888"
    [scope] = source.scopes
    assert (scope.class_file, scope.race_id, scope.weights, scope.brackets) == (
        "WARLOCK",
        5,
        "affliction",
        (19, 29),
    )


def _ids(table: str, build: str, column: str, value: str) -> list[int]:
    with (WAGO / f"{table}.{build}.csv").open(encoding="utf-8", newline="") as handle:
        return [int(r["ID"]) for r in csv.DictReader(handle) if r[column] == value]


def test_class_and_race_ids_are_the_recorded_tables() -> None:
    # The nearest recordings of ChrClasses and ChrRaces (1.60.1.70058); ids do not move between builds.
    for source in gen.SOURCES:
        for scope in source.scopes:
            assert _ids("ChrClasses", "1.60.1.70058", "Filename", scope.class_file) == [
                scope.class_id
            ]
    assert _ids("ChrRaces", "1.60.1.70058", "Name_lang", "Undead") == [5]


def test_scores_agree_with_real_char_twink_output(data: dict) -> None:
    """Every worn item the real level 30 report scores has the same score in
    the table (same build, same weights), and every best item it lists at
    29 or below the table lists too."""
    report = json.loads(LEVEL_30.read_text(encoding="utf-8"))["body"]["twink"]
    scope = data["builds"][report["tables_build"]]["scopes"][0]
    assert scope["weights_name"] == report["weights_name"]
    assert (scope["class_file"], scope["race_id"]) == (report["class_file"], report["race_id"])
    checked = 0
    for slot in report["slots"]:
        worn = slot["worn"]
        if worn is None or worn["item_id"] is None:
            continue
        item = scope["items"].get(str(worn["item_id"]))
        if worn["score"] is None:
            assert item is None or item["score"] is None, worn["item_id"]
            continue
        assert item is not None, worn["item_id"]
        assert worn["suffix"] is None
        assert item["score"] == worn["score"]
        assert item["required_level"] == worn["required_level"]
        checked += 1
    assert checked >= 5
    for slot in report["slots"]:
        for c in slot["candidates"]:
            assert scope["items"][str(c["item_id"])]["required_level"] == c["required_level"]


def test_the_lists_are_the_panels(data: dict) -> None:
    lists = data["builds"]["1.60.1.70888"]["scopes"][0]["brackets"]
    assert set(lists) == {"19", "29"}
    feet = next(s for s in lists["29"]["slots"] if s["slot"] == 8)
    assert [c["item_id"] for c in feet["candidates"]][:2] == [20162, 4320]
    assert lists["29"]["planner"] == (
        "https://forevertwinking.com/planner?class=warlock&race=undead&bracket=l29"
    )
    assert all(len(s["candidates"]) <= data["top"] for s in lists["29"]["slots"])

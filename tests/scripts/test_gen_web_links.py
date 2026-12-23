"""Grades for `scripts/gen_web_links.py` and the file it writes (M26-10).

The committed `web/src/generated/links.json` must be what the generator
writes from `link_sites.toml` and `bnet_games.toml` today (the `--check`
test is the drift gate CI runs). Each example it carries is rebuilt here by
`battlehoned.links.build`, and the web's unit tests rebuild the same
examples in TypeScript (`web/tests/unit/links.test.ts`), so the two
builders agree on every recorded address.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

import pytest

from battlehoned import bnet, links

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "gen_web_links.py"
OUT = ROOT / "web" / "src" / "generated" / "links.json"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("gen_web_links", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


gen = _load()


def test_committed_file_is_current() -> None:
    assert gen.main(["--check"]) == 0, "run: uv run python scripts/gen_web_links.py"


def test_check_reports_a_stale_file(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    stale = tmp_path / "links.json"
    stale.write_text("{}\n", encoding="utf-8")
    monkeypatch.setattr(gen, "OUT_FILE", stale)
    assert gen.main(["--check"]) == 1
    assert stale.read_text(encoding="utf-8") == "{}\n", "--check never writes"


def test_examples_are_what_the_library_builds() -> None:
    data = json.loads(OUT.read_text(encoding="utf-8"))
    assert {e["link"] for e in data["examples"]} == {"wowhead_item", "twink_planner"}
    for e in data["examples"]:
        given = dict(e["given"])
        version = given.pop("version")
        names = {k: given.pop(k) for k in ("class_word", "race_word") if k in given}
        made = links.build(e["link"], version=version, names=names or None, **given)
        assert isinstance(made, links.Link), made
        assert made.url == e["address"]


def test_origins_and_room_match_the_package() -> None:
    data = json.loads(OUT.read_text(encoding="utf-8"))
    sites = links.load_link_sites()
    for key, site in data["sites"].items():
        assert site["origin"] == sites.sites[key].origin
    assert links.room_of("1.60.1.70888") == data["room"]
    for key, t in data["links"].items():
        assert t["path"] == sites.links[key].rooms[data["room"]]


def test_profile_path_matches_the_profile_client() -> None:
    data = json.loads(OUT.read_text(encoding="utf-8"))
    game = next(g for g in bnet.load_games() if g.label == data["bnet"]["game"])
    assert data["bnet"]["namespace"] == game.namespace
    name = bnet.parse_name("Sandgraal Rizzen")
    expected = bnet.character_path(game, name)
    built = data["bnet"]["character"].replace("{first}", "sandgraal").replace("{second}", "rizzen")
    assert built == expected == "/profile/wow/character/sandgraal-rizzen"

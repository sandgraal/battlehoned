"""`battlehoned.bnet` replayed on the recorded Blizzard answers (M26-23).

`scripts/blizzard_capture.py` writes them under `web/fixtures/blizzard/recorded/`
from the owner's own run. Until that run is committed there is nothing to
replay and these tests skip; `test_bnet.py` keeps grading the constructed ones.
Nothing here asks Blizzard (ADR-0012).
"""

from __future__ import annotations

import json
import urllib.parse
from pathlib import Path

import pytest

from battlehoned import bnet

RECORDED = Path(__file__).resolve().parents[3] / "web" / "fixtures" / "blizzard" / "recorded"
needs_recording = pytest.mark.skipif(
    not (RECORDED / "manifest.json").exists(), reason="no recorded Blizzard answers committed yet"
)


def name_of(request: str) -> tuple[str, str]:
    """The two names from a recorded profile address: the last path piece,
    percent-decoded (`character_path` encodes a non-ASCII name), then split."""
    path = urllib.parse.unquote(urllib.parse.urlsplit(request).path)
    first, _, second = path.rsplit("/", 1)[1].partition("-")
    return first, second


def test_constructed_an_accented_name_is_read_back_from_its_address() -> None:
    game = next(g for g in bnet.load_games() if g.label == "forever")
    path = bnet.character_path(game, bnet.parse_name("Sandgraal-Rizzén"))
    assert "%" in path
    first, second = name_of("https://us.api.blizzard.com" + path + "?namespace=x")
    assert (first, second) == ("sandgraal", "rizzén")
    assert bnet.parse_name(f"{first}-{second}").second == "rizzén"


def _entry(name: str) -> dict[str, object]:
    for e in json.loads((RECORDED / "manifest.json").read_text("utf-8")):
        if e["file"] == name:
            return dict(e)
    pytest.skip(f"{name} was not recorded")


def _send(request: bnet.Request) -> bnet.Reply:
    path = urllib.parse.urlsplit(request.url).path
    if path == "/token":
        name = "token.json"
    elif path.endswith("/equipment"):
        name = "equipment.json"
    elif path.endswith("/character-media"):
        name = "character-media.json"
    elif path.startswith("/profile/wow/character/"):
        name = "profile.json"
    else:
        return bnet.Reply(404, b"{}")
    body = (RECORDED / name).read_bytes() if (RECORDED / name).exists() else b""
    return bnet.Reply(int(str(_entry(name)["status"])), body)


@needs_recording
def test_the_recorded_forever_profile_reads() -> None:
    entry = _entry("profile.json")
    first, second = name_of(str(entry["request"]))
    game = next(g for g in bnet.load_games() if g.label == "forever")
    creds = bnet.Credentials("constructedclientid000000000001", "constructedSECRETvalue0000000099")
    profile, raw = bnet.fetch_profile(
        creds, game, "us", bnet.parse_name(f"{first}-{second}"), send=_send
    )
    assert profile.character_state.status == "ok"
    assert profile.character is not None and profile.character.name.lower() == first
    assert profile.equipment_state.status in ("ok", "not_found")
    assert "character" in raw


@needs_recording
def test_every_recorded_file_is_json_and_holds_no_secret_shape() -> None:
    for path in RECORDED.glob("*.json"):
        if path.name != "manifest.json":
            json.loads(path.read_bytes())
        data = path.read_bytes()
        assert b"Bearer " not in data

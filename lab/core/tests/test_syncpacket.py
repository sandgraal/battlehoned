"""Tests for `battlehoned.syncpacket`, the sync packet's models (M26-05).

Every packet here is constructed (the test ids say so): the packet is
battlehoned's own format, built by battlehoned from what its readers found, so there is
no external capture to grade it against. The names are made up.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
from typing import Any

import pytest
from pydantic import ValidationError

from battlehoned import syncpacket
from battlehoned.syncpacket import (
    CharacterRef,
    CharacterSnapshot,
    MatchSummary,
    SyncPacket,
    make_match_id,
)

ME = CharacterRef(name="Constructedtwink", realm="Constructed Realm", region="us")
START = datetime(2026, 12, 13, 20, 15, 30, 250000, tzinfo=UTC)


def constructed_match(**over: Any) -> dict[str, Any]:
    """A constructed match summary, as the companion would send it."""
    character = over.pop("character", ME)
    map_name = over.pop("map_name", "Warsong Gulch")
    started_at = over.pop("started_at", START)
    data: dict[str, Any] = {
        "type": "match",
        "match_id": make_match_id(
            character, map_name, started_at if isinstance(started_at, datetime) else START
        ),
        "character": character.model_dump(),
        "map_name": map_name,
        "map_id": 489,
        "kind": "battleground",
        "bracket": "20-29",
        "level": 29,
        "started_at": started_at.isoformat() if isinstance(started_at, datetime) else started_at,
        "duration_seconds": 1104,
        "result": "win",
        "status": "final",
        "player": {"damage": 182345, "healing": 2100, "killing_blows": 7, "deaths": 2},
        "killers": [
            {
                "name": "Constructedfoe",
                "spell": "Aimed Shot",
                "spell_id": 19434,
                "at_seconds": 311.5,
            },
            {"name": "Constructedrival", "spell": None, "spell_id": None, "at_seconds": 902.0},
        ],
        "opponents": [
            {"name": "Constructedfoe", "class_name": "HUNTER", "fights": 4, "wins": 3, "losses": 1},
            {
                "name": "Constructedrival",
                "class_name": "ROGUE",
                "fights": 1,
                "wins": 0,
                "losses": 1,
            },
        ],
        "classes": [
            {"class_name": "HUNTER", "opponents": 3, "wins": 5, "losses": 2},
            {"class_name": "ROGUE", "opponents": 2, "wins": 1, "losses": 1},
        ],
        "team_score": {"player_team": 3, "enemy_team": 1},
    }
    data.update(over)
    return data


def constructed_snapshot(**over: Any) -> dict[str, Any]:
    """A constructed character snapshot."""
    data: dict[str, Any] = {
        "type": "character",
        "character": ME.model_dump(),
        "taken_at": "2026-12-13T21:00:00+00:00",
        "level": 29,
        "class_name": "WARRIOR",
        "gear": [
            {"slot": "head", "item_id": 10001, "enchant_id": 2583, "gem_ids": []},
            {"slot": "main_hand", "item_id": 10002, "enchant_id": None, "gem_ids": [3001]},
        ],
        "talents": "constructed-talents-string",
        "binds": {"binds": 64, "account_macros": 3, "character_macros": 9},
    }
    data.update(over)
    return data


def constructed_packet(**over: Any) -> dict[str, Any]:
    data: dict[str, Any] = {
        "schema_version": 1,
        "client_version": "0.7.0",
        "scopes": ["matches", "gear_talents", "binds_macros"],
        "items": [constructed_match(), constructed_snapshot()],
    }
    data.update(over)
    return data


def test_constructed_packet_validates_and_round_trips_through_json() -> None:
    packet = SyncPacket.model_validate(constructed_packet())
    again = SyncPacket.model_validate_json(packet.model_dump_json())
    assert again == packet
    assert isinstance(packet.items[0], MatchSummary)
    assert isinstance(packet.items[1], CharacterSnapshot)
    assert packet.schema_version == syncpacket.SCHEMA_VERSION == 1


def test_constructed_dump_writes_every_key_even_defaults() -> None:
    minimal = constructed_match()
    for key in ("killers", "opponents", "classes", "team_score", "map_id"):
        minimal.pop(key)
    dumped = MatchSummary.model_validate(minimal).model_dump(mode="json")
    assert set(dumped) == set(MatchSummary.model_fields)
    assert dumped["killers"] == [] and dumped["team_score"] is None


def test_match_id_is_stable_across_provisional_and_final_and_time_zones() -> None:
    other_zone = START.astimezone(timezone(timedelta(hours=-6)))
    assert make_match_id(ME, "Warsong Gulch", START) == make_match_id(
        ME, "Warsong Gulch", other_zone
    )
    provisional = MatchSummary.model_validate(constructed_match(status="provisional"))
    final = MatchSummary.model_validate(constructed_match(status="final"))
    assert provisional.match_id == final.match_id
    assert len(final.match_id) == 64


def test_match_id_changes_with_character_map_or_start() -> None:
    base = make_match_id(ME, "Warsong Gulch", START)
    other = CharacterRef(name="Constructedalt", realm=ME.realm, region=ME.region)
    assert make_match_id(other, "Warsong Gulch", START) != base
    assert make_match_id(ME, "Arathi Basin", START) != base
    assert make_match_id(ME, "Warsong Gulch", START + timedelta(seconds=1)) != base


def test_match_id_refuses_a_naive_start() -> None:
    with pytest.raises(ValueError, match="time zone"):
        make_match_id(ME, "Warsong Gulch", START.replace(tzinfo=None))


def test_constructed_match_with_a_forged_id_is_refused() -> None:
    with pytest.raises(ValidationError, match="match_id is not the hash"):
        MatchSummary.model_validate(constructed_match(match_id="0" * 64))


def test_constructed_match_may_have_neither_bracket_nor_level() -> None:
    """M26-42 (was: needs a bracket or a level): a match whose level is not
    known is sent as such, with no bracket worked out for it."""
    unknown = MatchSummary.model_validate(constructed_match(bracket=None, level=None))
    assert unknown.level is None and unknown.bracket is None
    assert MatchSummary.model_validate(constructed_match(bracket=None)).level == 29


@pytest.mark.parametrize(
    ("label", "over"),
    [
        ("constructed-unknown-key", {"raw_log": "x"}),
        (
            "constructed-negative-damage",
            {"player": {"damage": -1, "healing": 0, "killing_blows": 0, "deaths": 0}},
        ),
        ("constructed-bad-status", {"status": "done"}),
        ("constructed-bad-kind", {"kind": "raid"}),
        ("constructed-naive-start", {"started_at": "2026-12-13T20:15:30.250"}),
        ("constructed-long-name", {"killers": [{"name": "x" * 65, "at_seconds": 1}]}),
        (
            "constructed-too-many-opponents",
            {"opponents": [{"name": "a", "fights": 1, "wins": 0, "losses": 1}] * 81},
        ),
    ],
)
def test_constructed_bad_match_is_refused(label: str, over: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        MatchSummary.model_validate(constructed_match(**over))


def test_constructed_snapshot_refuses_a_repeated_slot() -> None:
    gear = [{"slot": "head", "item_id": 1}, {"slot": "head", "item_id": 2}]
    with pytest.raises(ValidationError, match="each gear slot"):
        CharacterSnapshot.model_validate(constructed_snapshot(gear=gear))


def test_constructed_packet_refuses_an_item_outside_its_scopes() -> None:
    with pytest.raises(ValidationError, match="items\\[0\\] needs scope matches"):
        SyncPacket.model_validate(constructed_packet(scopes=["gear_talents", "binds_macros"]))
    with pytest.raises(ValidationError, match="needs scope binds_macros"):
        SyncPacket.model_validate(constructed_packet(scopes=["matches", "gear_talents"]))
    with pytest.raises(ValidationError, match="needs scope gear_talents"):
        SyncPacket.model_validate(constructed_packet(scopes=["matches", "binds_macros"]))


def test_constructed_snapshot_without_scoped_fields_needs_no_scope() -> None:
    bare = constructed_snapshot(gear=None, talents=None, binds=None)
    packet = SyncPacket.model_validate(constructed_packet(scopes=["matches"], items=[bare]))
    assert packet.items[0].type == "character"


@pytest.mark.parametrize(
    ("label", "over"),
    [
        ("constructed-version-2", {"schema_version": 2}),
        ("constructed-no-scopes", {"scopes": []}),
        ("constructed-repeated-scope", {"scopes": ["matches", "matches"]}),
        ("constructed-unknown-scope", {"scopes": ["matches", "crew_book"]}),
        ("constructed-bad-client-version", {"client_version": "0.7 /etc/passwd"}),
        ("constructed-unknown-item", {"items": [{"type": "combat_log"}]}),
        (
            "constructed-too-many-items",
            {"items": [constructed_snapshot(gear=None, talents=None, binds=None)] * 201},
        ),
    ],
)
def test_constructed_bad_packet_is_refused(label: str, over: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        SyncPacket.model_validate(constructed_packet(**over))


def test_models_are_frozen() -> None:
    packet = SyncPacket.model_validate(constructed_packet())
    with pytest.raises(ValidationError):
        packet.client_version = "9"  # type: ignore[misc]


def test_private_fields_are_the_other_players_names_and_the_killers() -> None:
    assert syncpacket.private_fields() == {
        "Killer": ["name"],
        "OpponentRecord": ["name"],
        "MatchSummary": ["killers", "opponents"],
        "ReportItem": ["body"],
        "CrewItem": ["body"],
    }


def test_private_marks_reach_the_json_schema() -> None:
    schema = SyncPacket.model_json_schema(mode="serialization")
    defs = schema["$defs"]
    assert defs["Killer"]["properties"]["name"]["x-private"] is True
    assert defs["OpponentRecord"]["properties"]["name"]["x-private"] is True
    assert defs["MatchSummary"]["properties"]["opponents"]["x-private"] is True
    assert defs["MatchSummary"]["properties"]["killers"]["x-private"] is True
    public = ("player", "classes", "character", "team_score", "map_name", "result", "status")
    for name in public:
        assert "x-private" not in defs["MatchSummary"]["properties"][name]
    assert "x-private" not in defs["ClassRecord"]["properties"]["class_name"]


@pytest.mark.parametrize(
    "when", ["infinity", "-infinity", "now", "today", "2026-12-13T20:00:00", "2026-12-13", ""]
)
def test_constructed_bad_times_are_refused(when: str) -> None:
    with pytest.raises(ValidationError):
        MatchSummary.model_validate(constructed_match(started_at=when))
    with pytest.raises(ValidationError):
        CharacterSnapshot.model_validate(constructed_snapshot(taken_at=when))


def test_dumped_times_carry_an_offset() -> None:
    dumped = SyncPacket.model_validate(constructed_packet()).model_dump(mode="json")
    assert dumped["items"][0]["started_at"].endswith("Z")
    assert dumped["items"][1]["taken_at"].endswith("Z")


@pytest.mark.parametrize(
    ("label", "over"),
    [
        (
            "constructed-lowercase-class",
            {"classes": [{"class_name": "rogue", "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-localized-class",
            {"classes": [{"class_name": "Schurke", "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-class-with-space",
            {"classes": [{"class_name": "DEATH KNIGHT", "opponents": 1, "wins": 0, "losses": 0}]},
        ),
        (
            "constructed-opponent-class-name",
            {
                "opponents": [
                    {"name": "a", "class_name": "<b>", "fights": 1, "wins": 0, "losses": 1}
                ]
            },
        ),
        ("constructed-bracket-markup", {"bracket": "20-29<script>"}),
        ("constructed-bracket-word", {"bracket": "twink"}),
        ("constructed-bracket-three-digits", {"bracket": "100"}),
        ("constructed-map-markup", {"map_name": "<img src=x>"}),
        ("constructed-map-digit", {"map_name": "Warsong Gulch 2"}),
        ("constructed-map-url", {"map_name": "example.invalid/x"}),
        ("constructed-map-too-long", {"map_name": "a" * 65}),
        ("constructed-map-bidi", {"map_name": "Warsong\u202eGulch"}),
        ("constructed-map-control", {"map_name": "Warsong\nGulch"}),
    ],
)
def test_constructed_bad_public_text_is_refused(label: str, over: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        MatchSummary.model_validate(constructed_match(**over))


@pytest.mark.parametrize(
    "map_name", ["Alterac Valley", "Vallée d'Alterac", "전쟁노래 협곡", "Eye of the Storm"]
)
def test_constructed_localized_map_names_are_taken(map_name: str) -> None:
    assert MatchSummary.model_validate(constructed_match(map_name=map_name)).map_name == map_name


@pytest.mark.parametrize("class_name", ["warrior", "Warrior", "W", "DEATHKNIGHTDEATHKN"])
def test_constructed_bad_snapshot_class_is_refused(class_name: str) -> None:
    with pytest.raises(ValidationError):
        CharacterSnapshot.model_validate(constructed_snapshot(class_name=class_name))


def test_class_and_bracket_tokens_are_taken() -> None:
    match = MatchSummary.model_validate(constructed_match(bracket="29"))
    assert match.bracket == "29"
    snapshot = CharacterSnapshot.model_validate(constructed_snapshot(class_name="DEATHKNIGHT"))
    assert snapshot.class_name == "DEATHKNIGHT"


GOOD_ITEM = {"slot": "head", "item_id": 1, "enchant_id": None, "gem_ids": []}


@pytest.mark.parametrize(
    ("label", "over"),
    [
        ("constructed-gear-text", {"gear": "invalid"}),
        ("constructed-gear-item-text", {"gear": ["invalid"]}),
        ("constructed-gear-unknown-slot", {"gear": [GOOD_ITEM | {"slot": "finger"}]}),
        ("constructed-gear-zero-item", {"gear": [GOOD_ITEM | {"item_id": 0}]}),
        ("constructed-gear-negative-enchant", {"gear": [GOOD_ITEM | {"enchant_id": -1}]}),
        ("constructed-gear-five-gems", {"gear": [GOOD_ITEM | {"gem_ids": [1, 2, 3, 4, 5]}]}),
        ("constructed-gear-zero-gem", {"gear": [GOOD_ITEM | {"gem_ids": [0]}]}),
        ("constructed-gear-gem-text", {"gear": [GOOD_ITEM | {"gem_ids": "1,2"}]}),
        ("constructed-gear-extra-key", {"gear": [GOOD_ITEM | {"name": "x"}]}),
        ("constructed-gear-20-items", {"gear": [GOOD_ITEM] * 20}),
        ("constructed-talents-markup", {"talents": "<b>x</b>"}),
        ("constructed-talents-space", {"talents": "a b"}),
        ("constructed-talents-too-long", {"talents": "a" * 513}),
        ("constructed-talents-empty", {"talents": ""}),
        ("constructed-talents-number", {"talents": 5}),
        ("constructed-binds-text", {"binds": "64"}),
        (
            "constructed-binds-word-count",
            {"binds": {"binds": "not-a-count", "account_macros": 0, "character_macros": 0}},
        ),
        (
            "constructed-binds-negative",
            {"binds": {"binds": -1, "account_macros": 0, "character_macros": 0}},
        ),
        ("constructed-binds-missing-key", {"binds": {"binds": 1, "account_macros": 0}}),
        (
            "constructed-binds-extra-key",
            {"binds": {"binds": 1, "account_macros": 0, "character_macros": 0, "text": "x"}},
        ),
        ("constructed-level-zero", {"level": 0}),
        ("constructed-level-text", {"level": "high"}),
    ],
)
def test_constructed_bad_snapshot_shape_is_refused(label: str, over: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        CharacterSnapshot.model_validate(constructed_snapshot(**over))


def test_every_slot_once_is_taken() -> None:
    slots = list(syncpacket.GearSlot.__args__)
    assert len(slots) == syncpacket.MAX_GEAR == 19
    gear = [GOOD_ITEM | {"slot": slot, "enchant_id": 0} for slot in slots]
    assert len(CharacterSnapshot.model_validate(constructed_snapshot(gear=gear)).gear or []) == 19

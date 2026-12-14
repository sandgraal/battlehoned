"""The sync packet: what the companion and `wowlab sync` send to the site (M26-05).

ADR-0050 decisions 2, 6 and 7. A packet is a small, versioned summary built
locally from what the readers found; it never holds a raw combat log, a path,
an account folder or a token. It has three shapes:

- `MatchSummary`: one battleground or arena match, provisional until the exit
  `ZONE_CHANGE` lands and final after it (ADR-0050, amendment of 2026-12-13);
- `CharacterSnapshot`: the character's gear, talents and a count of binds and
  macros;
- `SyncPacket`: the envelope, with the client version, the scopes the player
  opted into and the items.

A field marked `x-private` in the JSON Schema (`PRIVATE`) is shown only to the
uploader: other players' names, and who killed the player. The site's public
recap holds none of them (`web/supabase/migrations/*_init.sql`,
`public_recaps`). The schema and the TypeScript types under
`web/src/generated/` are generated from these models by
`scripts/gen_sync_schema.py`; a change here without regenerating them fails
`tests/scripts/test_gen_sync_schema.py`.

Every model is frozen and refuses unknown keys, and every string and list is
bounded, so a packet the site accepts is a few kilobytes and has one meaning.
Nothing here reads an install or the network.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Annotated, Any, Final, Literal

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from wowlab_core import redact

__all__ = [
    "PRIVATE",
    "SCHEMA_VERSION",
    "BindsSummary",
    "CharacterRef",
    "CharacterSnapshot",
    "ClassRecord",
    "GearItem",
    "Killer",
    "MatchSummary",
    "OpponentRecord",
    "PlayerFigures",
    "SyncItem",
    "SyncPacket",
    "TeamScore",
    "character_ref",
    "make_match_id",
    "private_fields",
]

SCHEMA_VERSION: Final = 1
"""The packet version this module writes and the site's `sync_ingest` accepts."""

PRIVATE: dict[str, Any] = {"x-private": True}
"""`json_schema_extra` for a field only its uploader may see (ADR-0050 decision 7)."""

MAX_ITEMS = 200
MAX_PLAYERS = 80
MAX_GEAR = 19

Name = Annotated[str, StringConstraints(min_length=1, max_length=64)]


def _no_identifier(value: str) -> str:
    """Refuse a name that holds an account-level identifier's shape (an
    email address, a BattleTag, a GUID, a home folder's path; M26-07)."""
    kinds = redact.identifier_kinds(value)
    if kinds:
        raise ValueError(f"a name may not hold {kinds[0]}")
    return value


# A player's or realm's name: `Name`, and no identifier's shape in it.
PlayerName = Annotated[Name, AfterValidator(_no_identifier)]
Label = Annotated[str, StringConstraints(min_length=1, max_length=128)]
# A class file token as the client writes it (WARRIOR, DEATHKNIGHT), never
# a localized class name.
ClassToken = Annotated[str, StringConstraints(pattern=r"^[A-Z]{2,16}$")]
# A level bracket: "29" or "20-29".
Bracket = Annotated[str, StringConstraints(pattern=r"^[0-9]{1,2}(-[0-9]{1,2})?$")]
# The client's (possibly localized) map name, which the uploader controls and
# a public recap shows: ASCII letters, space, ' and -, and non-ASCII letters
# for other locales; no other ASCII, no control or bidi characters. The same
# class is checked by the site's migration.
MAP_NAME_PATTERN = (
    r"^[^\x00-\x1f\x21-\x26\x28-\x2c\x2e-\x40\x5b-\x60\x7b-\x7f"
    r"\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]{1,64}$"
)
MapName = Annotated[str, StringConstraints(pattern=MAP_NAME_PATTERN)]
Count = Annotated[int, Field(ge=0, le=1_000_000)]
Amount = Annotated[int, Field(ge=0, le=10**12)]
GameId = Annotated[int, Field(ge=1, le=2**31 - 1)]

Region = Literal["us", "eu", "kr", "tw", "cn"]
REGIONS: Final[tuple[str, ...]] = ("us", "eu", "kr", "tw", "cn")
MatchKind = Literal["battleground", "arena"]
MatchResult = Literal["win", "loss", "draw", "unknown"]
MatchStatus = Literal["provisional", "final"]
Scope = Literal["matches", "gear_talents", "binds_macros"]
# The 19 equipment slots, by the client's slot number 1 to 19
# (gear_slots.toml); the site's migration holds the same list.
GearSlot = Literal[
    "head",
    "neck",
    "shoulder",
    "shirt",
    "chest",
    "waist",
    "legs",
    "feet",
    "wrist",
    "hands",
    "finger1",
    "finger2",
    "trinket1",
    "trinket2",
    "back",
    "main_hand",
    "off_hand",
    "ranged",
    "tabard",
]
# A talent string: an export code or a points string, never free text.
TALENTS_PATTERN = r"^[A-Za-z0-9+/=._:-]{1,512}$"


class _Model(BaseModel):
    # Every key is present in what `model_dump(mode="json")` writes, so the
    # serialization schema marks every field required, defaults included.
    model_config = ConfigDict(
        frozen=True, extra="forbid", json_schema_serialization_defaults_required=True
    )


class CharacterRef(_Model):
    """Who the item is about: the player's own character."""

    name: PlayerName
    realm: PlayerName
    region: Region


class PlayerFigures(_Model):
    """The player's own figures for one match. Public on a shared recap."""

    damage: Amount
    healing: Amount
    killing_blows: Count
    deaths: Count


class Killer(_Model):
    """One death of the player: who, with what, and when into the match."""

    name: PlayerName = Field(json_schema_extra=PRIVATE)
    spell: Label | None = None
    spell_id: GameId | None = None
    at_seconds: float = Field(ge=0, le=86_400)


class OpponentRecord(_Model):
    """The player's record against one opponent in this match, from deaths
    only: `wins` are the player's killing blows on them, `losses` their
    kills of the player, and `fights` the two together (the deaths between
    the two, not every exchange of hits)."""

    name: PlayerName = Field(json_schema_extra=PRIVATE)
    class_name: ClassToken | None = None
    fights: Count
    wins: Count
    losses: Count


class ClassRecord(_Model):
    """How many opponents of one class were in the match, and the record against them.

    Class-level counts are public (ADR-0050 decision 7)."""

    class_name: ClassToken
    opponents: Count
    wins: Count
    losses: Count


class TeamScore(_Model):
    """The final score where the scoreboard holds one."""

    player_team: Count
    enemy_team: Count


def character_ref(
    *,
    name: str | None,
    realm: str | None = None,
    unit_name: str | None = None,
    second_names: bool = False,
    region: str | None = None,
    book_region: str | None = None,
) -> CharacterRef | str:
    """The one place a summary's character is built (M26-06; M26-07 uses it
    too), so `make_match_id`'s inputs are the same on every run: the
    `CharacterRef`, or why there is none, in the player's words.

    - `name`: the game name as the readers give it, `<First>-<Second>` on a
      flavor with second names (`second_names`); else the log's unit name
      for the character (`unit_name`) gives it.
    - `realm`: the realm part of the log's `unit_name` (`worldpvp.unit_parts`)
      whenever a log names the character, so a match's id has one fixed
      source; the record's identity realm (`realm`) only when no log line
      does (a snapshot). On Forever the unit name's slot holds the ruleset
      (`Roleplay PvP`), not a realm, and `GetRealmName` gives nothing; were a
      later client to fill it, the ids made from the log would not change.
      Whether a region and a ruleset make a first and second name unique is
      not yet confirmed.
    - `region`: the `portal` CVar's region (`region.read`), else the crew
      book's `book_region`, case folded; one of `Region`."""
    from wowlab_core import worldpvp  # a pure reader of names; nothing is opened

    parts = worldpvp.unit_parts(unit_name, second_names=second_names) if unit_name else None
    game = name or None
    if game is None and parts is not None:
        game = f"{parts.name}-{parts.second}" if parts.second else parts.name
    where = parts.realm if parts is not None and parts.realm else None
    if where is None:
        where = realm or None
    picked = region if region in REGIONS else None
    if picked is None and book_region is not None and book_region.casefold() in REGIONS:
        picked = book_region.casefold()
    if picked is None:
        return "the game's region is not known (no portal in Config.wtf, none in the crew book)"
    if game is None:
        return "the character's name is not known: the lab-addon's record holds none"
    if where is None:
        return (
            "the character's realm is not known: the record holds none and the log does not "
            "name the character in this match"
        )
    try:
        return CharacterRef.model_validate({"name": game, "realm": where, "region": picked})
    except ValueError:
        return "the character's name or realm does not fit the summary"


def make_match_id(character: CharacterRef, map_name: str, started_at: datetime) -> str:
    """The stable id of a match: a SHA-256 of the character, the map and the start.

    Build `character` with `character_ref`, which takes its realm from the
    log's unit name (the ruleset on Forever) whenever the log names the
    character, so the id does not change if a later client starts giving
    the record a realm.

    The provisional and the final summary of one match have the same id, so
    the final one replaces the provisional one in place. The start is taken
    in UTC to the millisecond."""
    if started_at.tzinfo is None:
        raise ValueError("started_at must carry a time zone")
    start = started_at.astimezone(UTC).isoformat(timespec="milliseconds")
    key = [character.region, character.realm, character.name, map_name, start]
    text = json.dumps(key, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


class MatchSummary(_Model):
    """One match, as the recap shows it."""

    type: Literal["match"] = "match"
    match_id: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    character: CharacterRef
    map_name: MapName
    map_id: GameId | None = None
    kind: MatchKind
    bracket: Bracket | None = None
    level: Annotated[int, Field(ge=1, le=100)] | None = None
    # M26-06: `level` is the character's level at its last save, which came
    # before the match ended (a provisional recap while the client runs);
    # the final recap after the next save replaces it with the level then.
    level_as_of_last_save: bool = False
    started_at: AwareDatetime
    duration_seconds: Annotated[int, Field(ge=0, le=86_400)]
    result: MatchResult
    status: MatchStatus
    player: PlayerFigures
    killers: list[Killer] = Field(
        default_factory=list, max_length=MAX_PLAYERS, json_schema_extra=PRIVATE
    )
    opponents: list[OpponentRecord] = Field(
        default_factory=list, max_length=MAX_PLAYERS, json_schema_extra=PRIVATE
    )
    classes: list[ClassRecord] = Field(default_factory=list, max_length=MAX_PLAYERS)
    team_score: TeamScore | None = None

    @model_validator(mode="after")
    def _id_matches(self) -> MatchSummary:
        expected = make_match_id(self.character, self.map_name, self.started_at)
        if self.match_id != expected:
            raise ValueError("match_id is not the hash of character, map_name and started_at")
        if self.bracket is None and self.level is None:
            raise ValueError("a match needs a bracket or a level")
        return self


class GearItem(_Model):
    """One equipped item: its id, its enchant and its gems."""

    slot: GearSlot
    item_id: GameId
    enchant_id: Annotated[int, Field(ge=0, le=2**31 - 1)] | None = None
    gem_ids: list[GameId] = Field(default_factory=list, max_length=4)


class BindsSummary(_Model):
    """How many binds and macros the character has; never their text."""

    binds: Count
    account_macros: Count
    character_macros: Count


class CharacterSnapshot(_Model):
    """The character at one moment. Gear and talents need the `gear_talents`
    scope, binds the `binds_macros` scope; a field outside the scopes is left out."""

    type: Literal["character"] = "character"
    character: CharacterRef
    taken_at: AwareDatetime
    level: Annotated[int, Field(ge=1, le=100)]
    class_name: ClassToken
    gear: list[GearItem] | None = Field(default=None, max_length=MAX_GEAR)
    talents: Annotated[str, StringConstraints(pattern=TALENTS_PATTERN)] | None = None
    binds: BindsSummary | None = None

    @field_validator("gear")
    @classmethod
    def _slots_unique(cls, gear: list[GearItem] | None) -> list[GearItem] | None:
        if gear is not None and len({item.slot for item in gear}) != len(gear):
            raise ValueError("each gear slot appears once")
        return gear


SyncItem = Annotated[MatchSummary | CharacterSnapshot, Field(discriminator="type")]


class SyncPacket(_Model):
    """The envelope the site's `sync_ingest` accepts."""

    schema_version: Literal[1] = SCHEMA_VERSION
    client_version: Annotated[str, StringConstraints(pattern=r"^[0-9A-Za-z.+-]{1,32}$")]
    scopes: list[Scope] = Field(min_length=1, max_length=3)
    items: list[SyncItem] = Field(max_length=MAX_ITEMS)

    @model_validator(mode="after")
    def _within_scopes(self) -> SyncPacket:
        if len(set(self.scopes)) != len(self.scopes):
            raise ValueError("each scope appears once")
        scopes = set(self.scopes)
        for index, item in enumerate(self.items):
            needed: set[str] = set()
            if isinstance(item, MatchSummary):
                needed.add("matches")
            else:
                if item.gear is not None or item.talents is not None:
                    needed.add("gear_talents")
                if item.binds is not None:
                    needed.add("binds_macros")
            missing = needed - scopes
            if missing:
                raise ValueError(f"items[{index}] needs scope {', '.join(sorted(missing))}")
        return self


def private_fields() -> dict[str, list[str]]:
    """Each model's private fields, by model name (the TypeScript `PRIVATE_FIELDS`)."""
    models: list[type[BaseModel]] = [Killer, OpponentRecord, MatchSummary]
    found: dict[str, list[str]] = {}
    for model in models:
        names = [
            name
            for name, info in model.model_fields.items()
            if isinstance(info.json_schema_extra, dict)
            and info.json_schema_extra.get("x-private") is True
        ]
        if names:
            found[model.__name__] = names
    return found

"""The sync packet: what the companion and `battlehoned sync` send to the site (M26-05).

ADR-0050 decisions 2, 6 and 7. A packet is a small, versioned summary built
locally from what the readers found; it never holds a raw combat log, a path,
an account folder or a token. It has four shapes:

- `MatchSummary`: one battleground or arena match, provisional until the exit
  `ZONE_CHANGE` lands and final after it (ADR-0050, amendment of 2026-12-13);
- `CharacterSnapshot`: the character's gear, talents and a count of binds and
  macros;
- `ReportItem`: one allowlisted read command's `--json` report for one
  character, under the `reports` scope (M26-11; ADR-0050, amendment of
  2026-12-14), private to the uploader;
- `SyncPacket`: the envelope, with the client version, the scopes the player
  opted into and the items.

A report is the command's own `--json` output, checked against the command's
own model (`report_model`), with every absolute path rewritten (`PathSanitizer`:
install-relative inside the install, `<path>` elsewhere; ADR-0050 decision 6)
and every account-level identifier replaced
(`make_report_item`; ADR-0032 as amended 2026-11-23: account folders, email
addresses, BattleTags, GUIDs, the home folder and the login name; character,
realm and guild names stay). Only the commands in `REPORT_MODELS` are
allowed. No `crew` command is among them: the crew book goes only under its own
`crew` scope (`CrewItem`, `crewsync`; ADR-0050, amendment of 2026-12-14), in packets
of its own, to the site's `sync_crew`. A packet holding reports holds only reports
and only the `reports` scope, because the site takes them through its own
function, `sync_reports` (`web/supabase/migrations/*_reports.sql`).

A field marked `x-private` in the JSON Schema (`PRIVATE`) is shown only to the
uploader: other players' names, and who killed the player. The site's public
recap holds none of them (`web/supabase/migrations/*_init.sql`,
`public_recaps`). The schema and the TypeScript types under
`web/src/generated/` are generated from these models by
`scripts/gen_sync_schema.py`; a change here without regenerating them fails
`tests/scripts/test_gen_sync_schema.py`.

Every model is frozen and refuses unknown keys, and every string and list is
bounded, so a summary the site accepts is a few kilobytes and has one meaning;
a report body is held to `MAX_REPORT_BYTES`. Nothing here reads an install or
the network.
"""

from __future__ import annotations

import contextlib
import decimal
import functools
import hashlib
import json
import math
import os
import re
import urllib.parse
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import TYPE_CHECKING, Annotated, Any, Final, Literal, get_args

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)

from battlehoned import names, redact

if TYPE_CHECKING:
    from battlehoned import doctorredact

__all__ = [
    "CREW_KINDS",
    "INSTALL",
    "MAX_REPORT_BYTES",
    "PATH",
    "PRIVATE",
    "REPORT_KINDS",
    "REPORT_MODELS",
    "SCHEMA_VERSION",
    "BindsSummary",
    "CharacterRef",
    "CharacterSnapshot",
    "ClassRecord",
    "CrewItem",
    "CrewKind",
    "GearItem",
    "Killer",
    "MatchSummary",
    "OpponentRecord",
    "PathSanitizer",
    "PlayerFigures",
    "ReportItem",
    "ReportKind",
    "SyncItem",
    "SyncPacket",
    "TeamScore",
    "body_bytes",
    "body_problem",
    "character_ref",
    "clean_body",
    "cleaning_pass",
    "crew_schema_version",
    "holds_path",
    "make_crew_item",
    "make_match_id",
    "make_report_item",
    "private_fields",
    "redact_body",
    "report_command",
    "report_model",
    "report_schema_version",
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
Scope = Literal["matches", "gear_talents", "binds_macros", "reports", "crew"]

MAX_REPORT_BYTES = 512 * 1024
"""A report body's cap, as JSON text in Postgres's `jsonb` spelling
(`body_bytes`), which `reports.body` checks again with the same number."""

ReportKind = Literal[
    "char show",
    "char gear",
    "char spells",
    "char simc",
    "char pvp",
    "char history",
    "char twink",
    "char binds",
    "char macros",
    "talents char",
    "binds list",
    "binds coach",
    "macros list",
    "macros check",
    "addons list",
    "addons check",
    "addons scan",
    "addons crashes",
    "addons errors",
    "addons usage",
    "addons updates",
    "sv list",
    "sv list --orphans",
    "sv list --unreadable",
    "log practice-trends",
    "market history",
    "state plan",
    "snap list",
    "doctor",
    "char kept",
    "char sim-export",
    "char advise",
    "live recap",
    "mcp log",
    "snap verify",
    "profile list",
    "filemap gaps",
    "install show",
    "log practice",
    "talents list",
    "looks list",
]
"""The read commands whose `--json` report may be synced (M26-11), as the
command is typed after `battlehoned` (`report_command` maps the one that
differs). A closed list: anything else, every `crew`
command first, is refused.

`sv list` is three kinds, because its `--orphans` and `--unreadable` cannot
be combined and each is its own view (the site keeps the latest of each);
the body's own `orphans` and `unreadable` flags must agree with the kind.
`char pvp` reads battlehoned's crew database, but no rating and no note goes up
with it (ADR-0036; a test holds its model to that); the opponent names in its
fights stay private to the uploader, as the whole report does.
`addons updates` asks GitHub, which only the player's own run may do
(ADR-0043), so a sync never runs it: it sends the report that run kept
(`addonupdates.read_run`), dated when it ran. `char twink` is sent from the
game tables already cached (`--cached-only`, M26-26); without them it is
left out and said.

Four kinds hold less than the command can print (M27-03), and `ReportItem`
refuses a body that holds more:

- `live recap` is the command's `--character-only` run: nothing of the crew
  book or battlehoned's crew database (ADR-0036);
- `log practice` is its `--character` run: that character's segments, with
  no other player among the units hit, and that character's deaths with no
  player's name for the hit that killed them (M28-14).
  `make_report_item` drops the oldest
  segments until the body fits, and the body says how many
  (`segments_cut`);
- `mcp log` goes without any call's arguments, which can name other
  players, and with an unknown tool's name replaced;
- `install show` goes without `raw_build_info`, the file as base64, which
  the redactor cannot read;
- `char kept` holds only the characters opted into `reports`
  (`make_report_item`'s `opted_in`; ADR-0050 decision 6), and none when it
  is not given.

`char advise`'s `file`, where the packet was written, is `<path>`."""

REPORT_KINDS: Final[tuple[str, ...]] = get_args(ReportKind)

_COMMANDS: Final[Mapping[str, str]] = {"char twink": "char upgrades"}


def report_command(kind: str) -> str:
    """The command that prints a report of `kind`, as typed after
    `battlehoned`, and what to call the kind wherever a player reads it. The
    kind itself is stored by the site's database under its first name
    (`char twink`), so it keeps that name in `--json` and in a packet
    (M30-14)."""
    return _COMMANDS.get(kind, kind)


REPORT_MODELS: Final[Mapping[str, str]] = {
    "char show": "battlehoned.cli._cmd_char:CharShowReport",
    "char gear": "battlehoned.cli._cmd_char:CharGearReport",
    "char spells": "battlehoned.cli._cmd_charspells:CharSpellsReport",
    "char simc": "battlehoned.cli._cmd_char:CharSimcReport",
    "char pvp": "battlehoned.cli._cmd_charpvp:CharPvpReport",
    "char history": "battlehoned.cli._cmd_char:CharHistoryReport",
    "char twink": "battlehoned.cli._cmd_char:CharTwinkReport",
    "char binds": "battlehoned.cli._cmd_char:CharBindsReport",
    "char macros": "battlehoned.cli._cmd_char:CharMacrosReport",
    "talents char": "battlehoned.cli._cmd_talents:TalentsCharReport",
    "binds list": "battlehoned.cli._cmd_binds:BindsReport",
    "binds coach": "battlehoned.cli._cmd_binds:BindsCoachReport",
    "macros list": "battlehoned.cli._cmd_macros:MacrosReport",
    "macros check": "battlehoned.cli._cmd_macros:MacrosCheckReport",
    "addons list": "battlehoned.cli._cmd_addons:AddonsReport",
    "addons check": "battlehoned.cli._cmd_addons:AddonsCheckReport",
    "addons scan": "battlehoned.cli._cmd_addons:AddonsScanReport",
    "addons crashes": "battlehoned.cli._cmd_addoncrashes:AddonsCrashesReport",
    "addons errors": "battlehoned.cli._cmd_addonruntime:AddonsErrorsReport",
    "addons usage": "battlehoned.cli._cmd_addonruntime:AddonsUsageReport",
    "addons updates": "battlehoned.cli._cmd_addonupdates:AddonsUpdatesReport",
    "sv list": "battlehoned.cli._cmd_sv:SvListReport",
    "sv list --orphans": "battlehoned.cli._cmd_sv:SvListReport",
    "sv list --unreadable": "battlehoned.cli._cmd_sv:SvListReport",
    "log practice-trends": "battlehoned.cli._cmd_practice:PracticeTrendsReport",
    "market history": "battlehoned.cli._cmd_market:MarketHistoryReport",
    "state plan": "battlehoned.cli._cmd_state:StatePlanReport",
    "snap list": "battlehoned.cli._cmd_snap:SnapListReport",
    "doctor": "battlehoned.cli._cmd_doctor:DoctorReport",
    "char kept": "battlehoned.cli._cmd_char:CharKeptReport",
    "char sim-export": "battlehoned.cli._cmd_char:CharSimExportReport",
    "char advise": "battlehoned.cli._cmd_charadvise:CharAdviseReport",
    "live recap": "battlehoned.cli._cmd_live:LiveRecapReport",
    "mcp log": "battlehoned.cli._cmd_mcp:McpLogReport",
    "snap verify": "battlehoned.snapshot:VerifyReport",
    "profile list": "battlehoned.cli._cmd_profile:ProfileListReport",
    "filemap gaps": "battlehoned.gaps:GapReport",
    "install show": "battlehoned.install:Install",
    "log practice": "battlehoned.cli._cmd_log:PracticeReport",
    "talents list": "battlehoned.cli._cmd_talents:TalentsSavedReport",
    "looks list": "battlehoned.cli._cmd_looks:LooksSavedReport",
}
"""Each kind's report model, as `module:Name`: the model the command's help
names ("JSON: ..."). Imported only when a report is checked
(`report_model`), so this module does not load the CLI."""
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
    # An error never shows its input: a packet carries the player's data.
    model_config = ConfigDict(
        frozen=True,
        extra="forbid",
        json_schema_serialization_defaults_required=True,
        hide_input_in_errors=True,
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
    from battlehoned import worldpvp  # a pure reader of names; nothing is opened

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
    # None is a level that is not known (M26-42): a match from before the
    # lab-addon's last save, sent as such and never guessed.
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
        return self


class GearItem(_Model):
    """One equipped item: its id, its enchant and its gems."""

    slot: GearSlot
    item_id: GameId
    enchant_id: Annotated[int, Field(ge=0, le=2**31 - 1)] | None = None
    gem_ids: list[GameId] = Field(default_factory=list, max_length=4)


class BindsSummary(_Model):
    """How many binds and macros the character has, as numbers. Not the bindings and not
    the macros' text: those travel in the `reports` scope."""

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


@functools.cache
def _report_models() -> dict[str, type[BaseModel]]:
    # Imported here, not at the top: the CLI's modules are large, and only a
    # report needs them. Each must be the `REPORT_MODELS` entry (a test).
    from battlehoned import gaps, install, snapshot
    from battlehoned.cli import (
        _cmd_addoncrashes,
        _cmd_addonruntime,
        _cmd_addons,
        _cmd_addonupdates,
        _cmd_binds,
        _cmd_char,
        _cmd_charadvise,
        _cmd_charpvp,
        _cmd_charspells,
        _cmd_doctor,
        _cmd_live,
        _cmd_log,
        _cmd_looks,
        _cmd_macros,
        _cmd_market,
        _cmd_mcp,
        _cmd_practice,
        _cmd_profile,
        _cmd_snap,
        _cmd_state,
        _cmd_sv,
        _cmd_talents,
    )

    return {
        "char show": _cmd_char.CharShowReport,
        "char gear": _cmd_char.CharGearReport,
        "char spells": _cmd_charspells.CharSpellsReport,
        "char simc": _cmd_char.CharSimcReport,
        "char pvp": _cmd_charpvp.CharPvpReport,
        "char history": _cmd_char.CharHistoryReport,
        "char twink": _cmd_char.CharTwinkReport,
        "char binds": _cmd_char.CharBindsReport,
        "char macros": _cmd_char.CharMacrosReport,
        "talents char": _cmd_talents.TalentsCharReport,
        "binds list": _cmd_binds.BindsReport,
        "binds coach": _cmd_binds.BindsCoachReport,
        "macros list": _cmd_macros.MacrosReport,
        "macros check": _cmd_macros.MacrosCheckReport,
        "addons list": _cmd_addons.AddonsReport,
        "addons check": _cmd_addons.AddonsCheckReport,
        "addons scan": _cmd_addons.AddonsScanReport,
        "addons crashes": _cmd_addoncrashes.AddonsCrashesReport,
        "addons errors": _cmd_addonruntime.AddonsErrorsReport,
        "addons usage": _cmd_addonruntime.AddonsUsageReport,
        "addons updates": _cmd_addonupdates.AddonsUpdatesReport,
        "sv list": _cmd_sv.SvListReport,
        "sv list --orphans": _cmd_sv.SvListReport,
        "sv list --unreadable": _cmd_sv.SvListReport,
        "log practice-trends": _cmd_practice.PracticeTrendsReport,
        "market history": _cmd_market.MarketHistoryReport,
        "state plan": _cmd_state.StatePlanReport,
        "snap list": _cmd_snap.SnapListReport,
        "doctor": _cmd_doctor.DoctorReport,
        "char kept": _cmd_char.CharKeptReport,
        "char sim-export": _cmd_char.CharSimExportReport,
        "char advise": _cmd_charadvise.CharAdviseReport,
        "live recap": _cmd_live.LiveRecapReport,
        "mcp log": _cmd_mcp.McpLogReport,
        "snap verify": snapshot.VerifyReport,
        "profile list": _cmd_profile.ProfileListReport,
        "filemap gaps": gaps.GapReport,
        "install show": install.Install,
        "log practice": _cmd_log.PracticeReport,
        "talents list": _cmd_talents.TalentsSavedReport,
        "looks list": _cmd_looks.LooksSavedReport,
    }


def report_model(kind: str) -> type[BaseModel]:
    """The model `kind`'s report validates against; `KeyError` for a kind
    outside the allowlist."""
    if kind not in REPORT_MODELS:
        raise KeyError(kind)
    return _report_models()[kind]


@functools.cache
def report_schema_version(kind: str) -> str:
    """The version of `kind`'s report shape: the first 16 hex digits of the
    SHA-256 of its model's serialization JSON Schema. It changes whenever the
    model does, with nothing to bump by hand; `web/src/generated/reports.ts`
    names the version its types were generated for."""
    schema = report_model(kind).model_json_schema(mode="serialization")
    text = json.dumps(schema, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def body_bytes(body: Mapping[str, Any]) -> int:
    """`body`'s size in bytes as Postgres writes a `jsonb` value as text
    (`octet_length(body::text)`, what `reports.body` caps): `", "` and
    `": "` between items, text as UTF-8 with the same escapes as Python's,
    and each number as `numeric` prints it, in full with no exponent
    (`1e-07` is `0.0000001`, `1.5e+20` is `150000000000000000000`)."""
    return _jsonb_size(body)


def _jsonb_size(value: Any) -> int:
    if isinstance(value, str):
        return len(json.dumps(value, ensure_ascii=False).encode("utf-8"))
    if value is None or value is True:
        return 4
    if value is False:
        return 5
    if isinstance(value, int):
        return len(str(value))
    if isinstance(value, float):
        if not math.isfinite(value):
            return 0  # refused by `ReportItem` before it is sent
        return len(format(decimal.Decimal(repr(value)), "f"))
    if isinstance(value, Mapping):
        items = [_jsonb_size(str(k)) + 2 + _jsonb_size(v) for k, v in value.items()]
        return 2 + sum(items) + 2 * max(len(items) - 1, 0)
    if isinstance(value, list | tuple):
        parts = [_jsonb_size(v) for v in value]
        return 2 + sum(parts) + 2 * max(len(parts) - 1, 0)
    raise TypeError(f"not JSON: {type(value).__name__}")


def _unstorable(value: Any) -> str | None:
    """What in `value` the site's `jsonb` column cannot store: a U+0000 in
    a string or a key, or a number that is not finite."""
    if isinstance(value, str):
        return "a U+0000 character" if "\x00" in value else None
    if isinstance(value, float) and not math.isfinite(value):
        return "a number that is not finite"
    if isinstance(value, list):
        for v in value:
            found = _unstorable(v)
            if found is not None:
                return found
    if isinstance(value, dict):
        for k, v in value.items():
            found = _unstorable(k) or _unstorable(v)
            if found is not None:
                return found
    return None


def _no_nul(value: Any) -> Any:
    """`value` with each U+0000 replaced by U+FFFD, keys included."""
    if isinstance(value, str):
        return value.replace("\x00", "\ufffd")
    if isinstance(value, list):
        return [_no_nul(v) for v in value]
    if isinstance(value, dict):
        return {_no_nul(k): _no_nul(v) for k, v in value.items()}
    return value


def redact_body(value: Any, replace: Callable[[str], str]) -> Any:
    """`value` (parsed JSON) with `replace` applied to every string in it,
    object keys included (as `battlehoned mcp` redacts a report)."""
    if isinstance(value, str):
        return replace(value)
    if isinstance(value, list):
        return [redact_body(v, replace) for v in value]
    if isinstance(value, dict):
        return {replace(k): redact_body(v, replace) for k, v in value.items()}
    return value


# The pattern passes of ADR-0032's redactor, with no names: the home folder by
# shape, email addresses, BattleTags and GUIDs. A body it would change still
# holds one of them.
_PATTERNS = redact.Redactor()


def _first_identifier(value: Any) -> str | None:
    if isinstance(value, str):
        return None if _PATTERNS(value) == value else value
    if isinstance(value, list):
        for v in value:
            found = _first_identifier(v)
            if found is not None:
                return found
    if isinstance(value, dict):
        for k, v in value.items():
            found = _first_identifier(k)
            if found is None:
                found = _first_identifier(v)
            if found is not None:
                return found
    return None


# ─── paths (ADR-0050 decision 6: paths are never synced) ──────────────────────

INSTALL = "<install>"
"""What the install root itself becomes; a path inside it loses the root."""
PATH = "<path>"
"""What any other absolute path becomes, the user data directory included."""

# A placeholder that may stand inside a relative path (`WTF/Account/<ACCOUNT>/1`):
# a `/` after one does not start a path. `<HOME>` is not among them: it is the
# home folder, an absolute path itself.
_INNER_PLACEHOLDERS = tuple(p for p in (*redact.PLACEHOLDERS, INSTALL) if p != redact.HOME)
# Where a path may start: not after an ASCII letter, digit, `_`, `.`, a slash,
# a backslash, `~` or `)` (so `./x/`, `a/b/c`, `x=GetTime()/60/60` and a
# URL's own slashes are not one), and not after an inner placeholder. After
# anything else it may: a space, a quote, `[`, `<`, `>`, `:`, `-`, a
# non-ASCII letter (M26-11 security review, M1).
_START = r"(?<![A-Za-z0-9_./\\~)])" + "".join(f"(?<!{re.escape(p)})" for p in _INNER_PLACEHOLDERS)
_PATH_START_RE = re.compile(
    "(?:"
    # file: and smb: URIs (file:///x, file:/x, smb://host/share); the word
    # "file:" in prose ("not in a bindings file: the ...") is not one.
    + r"(?<![A-Za-z0-9+.\-])(?i:file|smb):(?=[/\\])"
    # The home folder, already replaced by the redactor.
    + "|"
    + re.escape(redact.HOME)
    + r"(?![A-Za-z0-9_])"
    # `/`-rooted with at least two segments, so a macro's `/cast` is not one.
    + "|"
    + _START
    + r"/(?!/)[^\s/'\"`<>|]+/"
    # ... or a first segment with spaces that starts with a capital or a
    # digit (`/World of Warcraft/`); slash commands are lower case.
    + "|"
    + _START
    + r"/[A-Z0-9][^\n/'\"`<>|]*/"
    # A home or profile variable (`$HOME/`, `${HOME}/`, `%USERPROFILE%\\`).
    + "|"
    + _START
    + r"(?:\$\{?[A-Za-z_]+\}?|%[A-Za-z_]+%)[/\\]"
    # `//server/share` (not a URL's `scheme://`), `\\server\` and `\\?\`.
    + "|"
    + _START
    + r"(?<!:)//[^\s/'\"`<>|]+/"
    + "|"
    + _START
    + r"\\\\[^\s\\'\"`<>|]+\\"
    # `~/` and `~name/`.
    + "|"
    + _START
    + r"~[\w.\-]*[/\\]"
    # A drive letter.
    + "|"
    + r"(?<![A-Za-z0-9_])[A-Za-z]:[\\/]"
    + ")"
)
# What closes a path that an opening quote or bracket started; any other path
# runs to the end of its line (M26-11 security review, H1: replacing too much
# costs a little text, too little leaks a name).
_CLOSERS = {"'": "'", '"': '"', "`": "`", "(": ")", "[": "]", "{": "}", "<": ">"}
# A `<path>` followed by more of a path: what a cut-short rewrite leaves.
_TAIL_RE = re.compile(re.escape(PATH) + r"[ \t][^\n]*?[/\\]")


def _path_end(text: str, start: int) -> int:
    line = text.find("\n", start)
    end = len(text) if line < 0 else line
    if start > 0 and text[start - 1] in _CLOSERS:
        close = text.find(_CLOSERS[text[start - 1]], start + 1)
        if 0 <= close < end:
            end = close
    return end


def _known_end(text: str, at: int) -> int:
    """The end of a known root's path whose root ends at `at`: its tail runs
    to whitespace or a quote, unless a slash follows later on the line
    (`/My Folder/x`), when it runs as an unknown path does."""
    tail = re.match(r"[^\s'\"`<>|]*", text[at:])
    end = at + (tail.end() if tail else 0)
    if re.match(r"[ \t][^\n]*?[/\\]", text[end:]):
        return _path_end(text, at)
    return min(end, _path_end(text, at))


def _path_spans(text: str) -> list[tuple[int, int]]:
    """Each absolute path in `text`, as (start, end)."""
    spans: list[tuple[int, int]] = []
    at = 0
    while (match := _PATH_START_RE.search(text, at)) is not None:
        end = _path_end(text, match.start())
        spans.append((match.start(), end))
        at = max(end, match.start() + 1)
    return spans


def _decoded(text: str) -> str:
    """`text` percent-decoded, or as it is when it holds no escape."""
    return urllib.parse.unquote(text) if "%" in text else text


def holds_path(text: str) -> bool:
    """Whether `text` (or its percent-decoded copy) holds an absolute path,
    or a `<path>` with a path's tail after it."""
    return any(_path_spans(t) or _TAIL_RE.search(t) for t in {text, _decoded(text)})


def _root_forms(roots: Sequence[str | os.PathLike[str]]) -> list[str]:
    """Every spelling of each root: `redact.home_forms` (either separator,
    doubled backslashes), the real path, `/private` dropped on macOS, each
    also as the redactor leaves it (`<HOME>/...`)."""
    forms: set[str] = set()
    for root in roots:
        text = os.fspath(root)
        if not text.strip("/\\"):
            continue
        spellings = [text]
        with contextlib.suppress(OSError, RuntimeError, ValueError):
            spellings.append(os.path.realpath(text))
        for spelling in spellings:
            for form in redact.home_forms(spelling):
                forms.add(form)
                if form.startswith("/private/"):
                    forms.add(form.removeprefix("/private"))
    return sorted(forms, key=len, reverse=True)


# Report fields that hold macro text, where `/run x=1/2/3` and quoted text
# are the player's own Lua, not paths: the generic pass and its check skip
# them; the install and the known folders are still rewritten there.
_MACRO_TEXT_KEYS = frozenset({"body_lines"})


def _is_macro_text(key: str | None, siblings: Mapping[str, Any]) -> bool:
    # A lab-addon macro record: `{name, icon, body, ...}`.
    return key in _MACRO_TEXT_KEYS or (key == "body" and "icon" in siblings)


class PathSanitizer:
    """Rewrites every absolute filesystem path in a report (M26-11).

    Run it after ADR-0032's redactor (`replace`), so a home folder's name is
    gone however the path around it is spelled; it knows each root in its
    redacted spelling too (`<HOME>/Games/World of Warcraft`).

    A path inside a flavor folder becomes relative to it, as the reports
    already print theirs (`Interface/AddOns/X`, `WTF/...`), and the folder
    itself its name (`_forever_`); any other path inside the install becomes
    relative to the install root, and the root itself `<install>`. Any other
    absolute path becomes `<path>`, the user data and config directories
    and the home folder included (`others`): a path an opening quote or
    bracket started runs to its closer, any other to the end of its line,
    spaces included. Every rule leans toward replacing too much."""

    def __init__(
        self,
        install_root: str | os.PathLike[str] | None,
        *,
        flavor_folders: Sequence[str] = (),
        others: Sequence[str | os.PathLike[str]] = (),
        replace: Callable[[str], str] = str,
    ) -> None:
        # Each spelling of a root inside the install, longest first, with
        # what it becomes: None for the root (its paths keep the rest), else
        # the flavor folder's name.
        inside: dict[str, str | None] = {}
        if install_root is not None:
            base = os.fspath(install_root)
            sep = "\\" if "\\" in base and "/" not in base else "/"
            for name in flavor_folders:
                folder = base.rstrip("/\\") + sep + name
                for form in _root_forms([folder]):
                    inside.setdefault(form, name)
                    inside.setdefault(replace(form), name)
            for form in _root_forms([base]):
                inside.setdefault(form, None)
                inside.setdefault(replace(form), None)
        self._inside = sorted(inside.items(), key=lambda pair: len(pair[0]), reverse=True)
        others_forms = set(_root_forms(others)) | {replace(f) for f in _root_forms(others)}
        # A root under another (the data directory under the home) is also
        # printed as `~/...`.
        others_forms |= {
            "~" + o[len(h) :]
            for h in list(others_forms)
            for o in list(others_forms)
            if len(o) > len(h) and o[: len(h)].casefold() == h.casefold() and o[len(h)] in "/\\"
        }
        self._others = sorted(others_forms, key=len, reverse=True)
        inside_alt = "|".join(re.escape(f) for f, _ in self._inside)
        self._inside_re = (
            re.compile(_START + "(" + inside_alt + r")(?:([/\\])|(?![\w.\-]))", re.IGNORECASE)
            if self._inside
            else None
        )
        others_alt = "|".join(re.escape(f) for f in self._others)
        self._other_re = (
            re.compile(_START + "(?:" + others_alt + r")(?![\w.\-])", re.IGNORECASE)
            if self._others
            else None
        )

    def _relative(self, text: str) -> str | None:
        """`text`, a whole path, made relative; None if outside the install."""
        for form, name in self._inside:
            if text.casefold() == form.casefold():
                return name or INSTALL
            if text[: len(form)].casefold() == form.casefold() and text[len(form)] in "/\\":
                rest = text[len(form) + 1 :].replace("\\", "/").strip("/")
                return rest or name or INSTALL
        return None

    def _inside_sub(self, match: re.Match[str]) -> str:
        if match[2]:  # a path inside: the rest stays, relative
            return ""
        for form, name in self._inside:
            if form.casefold() == match[1].casefold():
                return name or INSTALL
        return INSTALL

    def _known(self, text: str) -> str:
        """The install's paths made relative, the known folders' `<path>`."""
        whole = text.strip()
        relative = self._relative(whole) if whole and "\n" not in whole else None
        if relative is not None:
            return relative
        if self._inside_re is not None:
            text = self._inside_re.sub(self._inside_sub, text)
        if self._other_re is not None:
            spans = [(m.start(), _known_end(text, m.end())) for m in self._other_re.finditer(text)]
            text = _replace_spans(text, spans)
        return text

    def __call__(self, text: str, *, macro: bool = False) -> str:
        if not macro and _decoded(text) != text and holds_path(_decoded(text)):
            text = _decoded(text)
        text = self._known(text)
        if macro:
            return text
        return _replace_spans(text, _path_spans(text))

    def body(self, value: Any, key: str | None = None, siblings: Mapping[str, Any] = {}) -> Any:
        """`value` (parsed JSON) with every string rewritten, keys included;
        macro text (`_is_macro_text`) gets the known roots only."""
        if isinstance(value, str):
            return self(value, macro=_is_macro_text(key, siblings))
        if isinstance(value, list):
            return [self.body(v, key, siblings) for v in value]
        if isinstance(value, dict):
            return {self(k): self.body(v, k, value) for k, v in value.items()}
        return value


def _replace_spans(text: str, spans: Sequence[tuple[int, int]]) -> str:
    out: list[str] = []
    at = 0
    for start, end in spans:
        if start < at:
            continue
        out += [text[at:start], PATH]
        at = end
    out.append(text[at:])
    return "".join(out)


def _first_absolute_path(
    value: Any,
    key: str | None = None,
    siblings: Mapping[str, Any] = {},
) -> str | None:
    """The first string in `value` holding an absolute path (or a `<path>`
    with a path's tail after it), keys included, percent-decoded too; macro
    text is not checked (`_is_macro_text`)."""
    if isinstance(value, str):
        if _is_macro_text(key, siblings):
            return None
        return value if holds_path(value) else None
    if isinstance(value, list):
        for v in value:
            found = _first_absolute_path(v, key, siblings)
            if found is not None:
                return found
    if isinstance(value, dict):
        for k, v in value.items():
            found = k if holds_path(k) else _first_absolute_path(v, k, value)
            if found is not None:
                return found
    return None


# ─── what a kind may hold (M27-03) ────────────────────────────────────────────

UNKNOWN_TOOL = "unknown"
"""What an `mcp log` call of a tool battlehoned does not have is named."""


def _mcp_tools() -> frozenset[str]:
    from battlehoned import mcp

    return frozenset({*(t.name for t in mcp.TOOLS), mcp.PROPOSAL_TOOL})


def _trim_mcp_log(body: dict[str, Any]) -> dict[str, Any]:
    """Each call without its arguments, its tool a known name."""
    calls = body.get("calls")
    if not isinstance(calls, list):
        return body
    known = _mcp_tools()
    kept = [
        {**c, "arguments": {}, "tool": c.get("tool") if c.get("tool") in known else UNKNOWN_TOOL}
        for c in calls
        if isinstance(c, dict)
    ]
    return {**body, "calls": kept}


def _cut_practice(body: dict[str, Any]) -> dict[str, Any]:
    """The oldest segments left out until the body fits `MAX_REPORT_BYTES`,
    with how many (`segments_cut`) and a note saying so; then, if it still
    does not fit, the oldest deaths, counted in `deaths_left_out` (M28-14)."""
    segments = body.get("segments")
    notes = body.get("notes")
    size = body_bytes(body)
    if size <= MAX_REPORT_BYTES or not isinstance(segments, list) or not isinstance(notes, list):
        return body
    # Room for the notes and the counts written below.
    target = MAX_REPORT_BYTES - 512
    cut = 0
    while cut < len(segments) and size > target:
        size -= body_bytes(segments[cut]) + 2
        cut += 1
    words = (
        f"The oldest {cut} of {len(segments)} segments were left out, to fit the site's limit; "
        "battlehoned log practice on your computer lists them all."
    )
    said = [words] if cut else []
    out = {**body, "segments": segments[cut:], "segments_cut": cut, "notes": [*notes, *said]}
    died = body.get("deaths")
    left = body.get("deaths_left_out")
    if size > target and isinstance(died, list) and isinstance(left, int):
        gone = 0
        while gone < len(died) and size > target:
            size -= body_bytes(died[gone]) + 2
            gone += 1
        out["deaths"] = died[gone:]
        out["deaths_left_out"] = left + gone
        out["notes"] = [
            *out["notes"],
            f"The oldest {gone} of {len(died)} deaths were left out too, to fit the site's limit.",
        ]
    return out


def _opted_kept(body: dict[str, Any], opted_in: Collection[tuple[str, str, str]]) -> dict[str, Any]:
    """`char kept`'s list with only the characters in `opted_in`, each
    `(flavor, account, "<realm folder>/<character folder>")` as the sync
    state names them, and no one character's gear or history."""
    rows = body.get("kept")
    kept = [
        r
        for r in (rows if isinstance(rows, list) else [])
        if isinstance(r, dict)
        and (r.get("flavor"), r.get("account"), f"{r.get('realm_folder')}/{r.get('label')}")
        in opted_in
    ]
    return {**body, "kept": kept, "gear": None, "gear_absent": None, "history": None}


def _trim_addons_list(body: dict[str, Any]) -> dict[str, Any]:
    """`addons list` without each TOC's parsed `document` (every line of every
    TOC file: 1.2 MiB for the owner's 51 addons, over `MAX_REPORT_BYTES`
    alone, M26-38), when the body is over the cap. The site's Addons page reads the report's `sources` and
    `sizes` and takes each addon's TOC facts from `addons check`; `document`
    is nullable in the report's model."""
    addons = body.get("addons")
    if not isinstance(addons, list) or body_bytes(body) <= MAX_REPORT_BYTES:
        return body
    cut: list[Any] = []
    for addon in addons:
        tocs = addon.get("tocs") if isinstance(addon, dict) else None
        if isinstance(tocs, list):
            addon = {
                **addon,
                "tocs": [{**t, "document": None} if isinstance(t, dict) else t for t in tocs],
            }
        cut.append(addon)
    return {**body, "addons": cut}


def _trim(kind: str, body: dict[str, Any]) -> dict[str, Any]:
    """`body` without what a report of `kind` never carries (`ReportKind`)."""
    if kind == "addons list":
        return _trim_addons_list(body)
    if kind == "mcp log":
        return _trim_mcp_log(body)
    if kind == "install show":
        return {**body, "raw_build_info": ""}
    if kind == "log practice":
        return _cut_practice(body)
    if kind == "char advise":
        return {**body, "file": PATH}  # a place in battlehoned's data folder
    return body


def _holds_too_much(kind: str, body: Mapping[str, Any]) -> str | None:
    """What in a validated body of `kind` may not be synced, or None."""
    if kind == "mcp log":
        known = _mcp_tools() | {UNKNOWN_TOOL}
        if any(c["arguments"] or c["tool"] not in known for c in body["calls"]):
            return "a call's arguments or an unknown tool's name"
    if kind == "install show" and body.get("raw_build_info"):
        return "the .build.info file itself"
    if kind == "log practice" and (
        not body.get("of_character") or body.get("summary") or body.get("other")
    ):
        return "more than one character's segments"
    if kind == "log practice" and any(
        (d.get("killing_hit") or {}).get("name") is not None
        and (
            (d.get("killing_hit") or {}).get("source") != "npc"
            or (d.get("killing_hit") or {}).get("npc_id") is None
        )
        for d in body.get("deaths") or []
    ):
        # Only a creature known by its id keeps its name (M28-14 review).
        return "the name of a player who killed you"
    if kind == "live recap":
        match = body.get("match") or {}
        session = body.get("session") or {}
        met = [*match.get("opponents", []), *session.get("opponents", [])]
        if (
            body.get("crew_book") != "left_out"
            or body.get("crew_words")
            or match.get("book_foes")
            or match.get("book_map")
            or match.get("result_from") == "crew_book"
            or session.get("matches")
            or any(o.get("crew") is not None for o in met)
        ):
            return "something of the crew book"
    return None


def _check_body(kind: str, body: dict[str, Any], model: type[BaseModel]) -> None:
    """Refuse a report or crew body the site cannot take: a value `jsonb`
    cannot store, one over `MAX_REPORT_BYTES`, an absolute path, an
    account-level identifier, or a shape that is not `kind`'s `model`."""
    # Postgres's jsonb stores neither (code review of M26-11): the
    # server would refuse the whole packet.
    unstorable = _unstorable(body)
    if unstorable is not None:
        raise ValueError(f"the report holds {unstorable}, which the site cannot store")
    size = body_bytes(body)
    if size > MAX_REPORT_BYTES:
        raise ValueError(f"the report is {size} bytes, over {MAX_REPORT_BYTES}")
    if _first_absolute_path(body) is not None:
        raise ValueError("the report holds an absolute path; rewrite it first (PathSanitizer)")
    if _first_identifier(body) is not None:
        raise ValueError("the report holds an account-level identifier; redact it first")
    try:
        model.model_validate(body)
    except ValidationError as error:
        # Types only: a message or a location can quote the body.
        kinds = sorted({str(e["type"]) for e in error.errors(include_input=False)})
        raise ValueError(f"the body is not a {kind!r} report ({', '.join(kinds)})") from None


class ReportItem(_Model):
    """One allowlisted command's `--json` report for one character (M26-11).

    `body` is the report as the command printed it, after redaction and
    path rewriting (`make_report_item`), and must validate against the
    kind's model. The whole item is private to its uploader (`reports` has
    no public view). Build one with `make_report_item`. An error names what
    is wrong and never shows the body (`hide_input_in_errors`, and the
    model's own errors reduced to their types)."""

    type: Literal["report"] = "report"
    kind: ReportKind
    character: CharacterRef
    schema_version: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{16}$")]
    synced_at: AwareDatetime
    body: dict[str, Any] = Field(json_schema_extra={"x-private": True, "x-report-body": True})

    @model_validator(mode="after")
    def _body_is_the_report(self) -> ReportItem:
        if self.schema_version != report_schema_version(self.kind):
            raise ValueError(f"schema_version is not the current one of {self.kind!r}")
        _check_body(self.kind, self.body, report_model(self.kind))
        if self.kind.startswith("sv list"):
            want = (self.kind == "sv list --orphans", self.kind == "sv list --unreadable")
            if (self.body.get("orphans"), self.body.get("unreadable")) != want:
                raise ValueError(f"the body's orphans and unreadable flags are not {self.kind!r}'s")
        held = _holds_too_much(self.kind, self.body)
        if held is not None:
            raise ValueError(f"a {self.kind!r} report may not hold {held}")
        return self


@dataclass(frozen=True)
class _Scan:
    """What cleaning reads from disk about one install."""

    identities: doctorredact.Identities
    users: list[str]
    flavors: list[str]


_PASS: ContextVar[dict[Path, _Scan] | None] = ContextVar("battlehoned_cleaning_pass", default=None)


@contextlib.contextmanager
def cleaning_pass() -> Iterator[None]:
    """While this is open, `clean_body` reads the names it redacts (every
    snapshot manifest among them) once per install, not once per report
    (M26-46). Scoped to one pass, because names change: the next one reads
    them again. A pass opened inside another shares it."""
    if _PASS.get() is not None:
        yield
        return
    token = _PASS.set({})
    try:
        yield
    finally:
        _PASS.reset(token)


def _scan(root: Path) -> _Scan:
    from battlehoned import doctorredact, install

    held = _PASS.get()
    if held is not None and root in held:
        return held[root]
    identities = doctorredact.identities(root)
    users, _ = doctorredact.machine_names()
    try:
        flavors = [f.folder for f in install.discover(root).flavors]
    except install.InstallError:
        flavors = []
    scan = _Scan(identities, users, flavors)
    if held is not None:
        held[root] = scan
    return scan


def clean_body(
    body: Any,
    *,
    install_root: str | os.PathLike[str],
    accounts: Sequence[str] = (),
    other_roots: Sequence[str | os.PathLike[str]] = (),
) -> Any:
    """`body` (parsed JSON) with no account-level identifier and no absolute
    path left in any string, keys included: each U+0000 replaced with
    U+FFFD (`jsonb` cannot store one), then ADR-0032's redactor
    (`advice.redactor(install_root, accounts)`), then a `PathSanitizer` for
    the install (its flavor folders as discovery finds them) with battlehoned's
    user data and config directories, every spelling of the home folder and
    `other_roots` as the other roots. `make_report_item` and the read
    requests (`syncrequest`) both clean with it."""
    import platformdirs

    from battlehoned import advice, doctorredact

    scan = _scan(Path(install_root))
    replace = advice.redactor(Path(install_root), accounts, found=scan.identities, users=scan.users)
    paths = PathSanitizer(
        install_root,
        flavor_folders=scan.flavors,
        others=[
            platformdirs.user_data_path(names.USER_FOLDER),
            platformdirs.user_config_path(names.USER_FOLDER),
            *doctorredact.home_folders(),
            *other_roots,
        ],
        replace=replace,
    )
    return paths.body(redact_body(_no_nul(body), replace))


def body_problem(body: Any) -> str | None:
    """What in `body` the site must never be sent, in words that never quote
    it: a U+0000 or a number that is not finite, an absolute path, or an
    account-level identifier; None when it holds none of them."""
    unstorable = _unstorable(body)
    if unstorable is not None:
        return unstorable
    if _first_absolute_path(body) is not None:
        return "an absolute path"
    if _first_identifier(body) is not None:
        return "an account-level identifier"
    return None


def make_report_item(
    kind: str,
    character: CharacterRef,
    body: Mapping[str, Any],
    *,
    install_root: str | os.PathLike[str],
    accounts: Sequence[str] = (),
    synced_at: datetime | None = None,
    opted_in: Collection[tuple[str, str, str]] = (),
) -> ReportItem:
    """A `ReportItem` for `body`, `kind`'s parsed `--json` output of the
    install at `install_root`, with no account-level identifier and no path
    in it (M26-11; ADR-0032, ADR-0050 decision 6). It builds both passes
    itself, so no caller can leave one out, and runs them on every string,
    keys included:

    1. ADR-0032's redactor, `advice.redactor(install_root, accounts)`: the
       account folders of the install and of battlehoned's store (and
       `accounts`), email addresses, BattleTags, GUIDs, the home folder,
       the login in a path, keys and tokens;
    0. each U+0000 replaced with U+FFFD, which `jsonb` cannot store;
    2. a `PathSanitizer` for the install (its flavor folders as discovery
       finds them), with battlehoned's user data and config directories and
       every spelling of the home folder as the other roots.

    What `kind` never carries is taken out too (`ReportKind`): the `char
    kept` characters outside `opted_in` before the passes, which replace the
    account folder they are matched by, and the rest after them."""
    held = dict(body)
    if kind == "char kept":
        held = _opted_kept(held, opted_in)
    clean = clean_body(held, install_root=install_root, accounts=accounts)
    if kind in REPORT_MODELS:
        clean = _trim(kind, clean)
    return ReportItem.model_validate(
        {
            "kind": kind,
            "character": character,
            "schema_version": report_schema_version(kind) if kind in REPORT_MODELS else "",
            "synced_at": synced_at if synced_at is not None else datetime.now(UTC),
            "body": clean,
        }
    )


CrewKind = Literal["crew list", "crew show", "crew matches", "crew prices", "spy list"]
CREW_KINDS: Final[tuple[str, ...]] = get_args(CrewKind)
"""The kinds of the `crew` scope (M27-27), `battlehoned.crewsync`'s."""


@functools.cache
def crew_schema_version(kind: str) -> str:
    """The version of a crew kind's body shape, as `report_schema_version`."""
    from battlehoned import crewsync

    schema = crewsync.crew_model(kind).model_json_schema(mode="serialization")
    text = json.dumps(schema, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


class CrewItem(_Model):
    """One part of the player's crew book, under the `crew` scope (M27-27;
    ADR-0050, amendment of 2026-12-14), private to its uploader. `subject`
    tells apart the items of one kind: a `crew list` page number or a
    `crew show` player's key, empty for the others. Build one with
    `make_crew_item`."""

    type: Literal["crew"] = "crew"
    kind: CrewKind
    subject: Annotated[str, StringConstraints(max_length=256)]
    character: CharacterRef
    schema_version: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{16}$")]
    synced_at: AwareDatetime
    body: dict[str, Any] = Field(json_schema_extra={"x-private": True, "x-report-body": True})

    @model_validator(mode="after")
    def _body_is_the_crew(self) -> CrewItem:
        from battlehoned import crewsync

        if self.schema_version != crew_schema_version(self.kind):
            raise ValueError(f"schema_version is not the current one of {self.kind!r}")
        if (self.kind in ("crew list", "crew show")) == (self.subject == ""):
            raise ValueError(f"{self.kind!r} has {'a' if self.subject == '' else 'no'} subject")
        _check_body(self.kind, self.body, crewsync.crew_model(self.kind))
        # The subject is scanned with the body: it must be what the cleaned
        # body names, so it holds nothing the body's scan did not see.
        if self.kind == "crew list":
            named = str(self.body.get("page"))
            if self.subject != named:
                raise ValueError("the subject is not the page the body is")
            if self.subject != "1" and self.body.get("keep"):
                raise ValueError("only page 1 names the items of the book")
            if self.subject == "1" and not self.body.get("keep"):
                raise ValueError("page 1 names the items of the book")
        elif self.kind == "crew show":
            player = self.body.get("player")
            if not isinstance(player, dict) or self.subject != player.get("key"):
                raise ValueError("the subject is not the player the body is")
        return self


def make_crew_item(
    kind: str,
    subject: str,
    character: CharacterRef,
    body: Mapping[str, Any],
    *,
    install_root: str | os.PathLike[str],
    accounts: Sequence[str] = (),
    synced_at: datetime | None = None,
) -> CrewItem:
    """A `CrewItem` for `body`, cleaned as a report is (`clean_body`: no
    account-level identifier, no path, no U+0000), with the same checks."""
    clean = clean_body(dict(body), install_root=install_root, accounts=accounts)
    return CrewItem.model_validate(
        {
            "kind": kind,
            "subject": subject,
            "character": character,
            "schema_version": crew_schema_version(kind) if kind in CREW_KINDS else "",
            "synced_at": synced_at if synced_at is not None else datetime.now(UTC),
            "body": clean,
        }
    )


SyncItem = Annotated[
    MatchSummary | CharacterSnapshot | ReportItem | CrewItem, Field(discriminator="type")
]


class SyncPacket(_Model):
    """The envelope the site's `sync_ingest` accepts."""

    schema_version: Literal[1] = SCHEMA_VERSION
    client_version: Annotated[str, StringConstraints(pattern=r"^[0-9A-Za-z.+-]{1,32}$")]
    scopes: list[Scope] = Field(min_length=1, max_length=5)
    items: list[SyncItem] = Field(max_length=MAX_ITEMS)

    @model_validator(mode="after")
    def _within_scopes(self) -> SyncPacket:
        if len(set(self.scopes)) != len(self.scopes):
            raise ValueError("each scope appears once")
        scopes = set(self.scopes)
        # Reports go to the site's `sync_reports`, everything else to
        # `sync_ingest`: a packet is one or the other.
        if "reports" in scopes and scopes != {"reports"}:
            raise ValueError("the reports scope travels alone, in a packet of its own")
        if "crew" in scopes and scopes != {"crew"}:
            raise ValueError("the crew scope travels alone, in a packet of its own")
        for index, item in enumerate(self.items):
            needed: set[str] = set()
            if isinstance(item, ReportItem):
                needed.add("reports")
            elif isinstance(item, CrewItem):
                needed.add("crew")
            elif "reports" in scopes:
                raise ValueError(f"items[{index}] is not a report, in a reports packet")
            elif "crew" in scopes:
                raise ValueError(f"items[{index}] is not a crew item, in a crew packet")
            elif isinstance(item, MatchSummary):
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
    models: list[type[BaseModel]] = [Killer, OpponentRecord, MatchSummary, ReportItem, CrewItem]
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

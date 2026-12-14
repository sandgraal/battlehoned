"""The sync packet: what the companion and `wowlab sync` send to the site (M26-05).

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
own model (`report_model`), with every account-level identifier replaced
(`make_report_item`; ADR-0032 as amended 2026-11-23: account folders, email
addresses, BattleTags, GUIDs, the home folder and the login name; character,
realm and guild names stay). Only the commands in `REPORT_MODELS` are
allowed. No `crew` command is among them: the crew book never goes up
(ADR-0036; ADR-0050 decision 6). A packet holding reports holds only reports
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

import functools
import hashlib
import json
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from typing import Annotated, Any, Final, Literal, get_args

from pydantic import (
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
    "MAX_REPORT_BYTES",
    "PRIVATE",
    "REPORT_KINDS",
    "REPORT_MODELS",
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
    "ReportItem",
    "ReportKind",
    "SyncItem",
    "SyncPacket",
    "TeamScore",
    "body_bytes",
    "make_match_id",
    "make_report_item",
    "private_fields",
    "redact_body",
    "report_model",
    "report_schema_version",
]

SCHEMA_VERSION: Final = 1
"""The packet version this module writes and the site's `sync_ingest` accepts."""

PRIVATE: dict[str, Any] = {"x-private": True}
"""`json_schema_extra` for a field only its uploader may see (ADR-0050 decision 7)."""

MAX_ITEMS = 200
MAX_PLAYERS = 80
MAX_GEAR = 30

Name = Annotated[str, StringConstraints(min_length=1, max_length=64)]
Label = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Count = Annotated[int, Field(ge=0, le=1_000_000)]
Amount = Annotated[int, Field(ge=0, le=10**12)]
GameId = Annotated[int, Field(ge=1, le=2**31 - 1)]

Region = Literal["us", "eu", "kr", "tw", "cn"]
MatchKind = Literal["battleground", "arena"]
MatchResult = Literal["win", "loss", "draw", "unknown"]
MatchStatus = Literal["provisional", "final"]
Scope = Literal["matches", "gear_talents", "binds_macros", "reports"]

MAX_REPORT_BYTES = 512 * 1024
"""A report body's cap, as JSON text in Postgres's `jsonb` spelling (`", "`
and `": "` between items), which `reports.body` checks again."""

ReportKind = Literal[
    "char show",
    "char gear",
    "char spells",
    "char simc",
    "char pvp",
    "char history",
    "talents char",
    "binds list",
    "binds coach",
    "macros list",
    "macros check",
    "addons list",
    "addons check",
    "addons scan",
    "addons crashes",
    "log practice-trends",
    "market history",
    "state plan",
    "snap list",
    "doctor",
]
"""The read commands whose `--json` report may be synced (M26-11), as the
command is typed after `wowlab`. A closed list: anything else, every `crew`
command first, is refused."""

REPORT_KINDS: Final[tuple[str, ...]] = get_args(ReportKind)

REPORT_MODELS: Final[Mapping[str, str]] = {
    "char show": "wowlab_core.cli._cmd_char:CharShowReport",
    "char gear": "wowlab_core.cli._cmd_char:CharGearReport",
    "char spells": "wowlab_core.cli._cmd_charspells:CharSpellsReport",
    "char simc": "wowlab_core.cli._cmd_char:CharSimcReport",
    "char pvp": "wowlab_core.cli._cmd_charpvp:CharPvpReport",
    "char history": "wowlab_core.cli._cmd_char:CharHistoryReport",
    "talents char": "wowlab_core.cli._cmd_talents:TalentsCharReport",
    "binds list": "wowlab_core.cli._cmd_binds:BindsReport",
    "binds coach": "wowlab_core.cli._cmd_binds:BindsCoachReport",
    "macros list": "wowlab_core.cli._cmd_macros:MacrosReport",
    "macros check": "wowlab_core.cli._cmd_macros:MacrosCheckReport",
    "addons list": "wowlab_core.cli._cmd_addons:AddonsReport",
    "addons check": "wowlab_core.cli._cmd_addons:AddonsCheckReport",
    "addons scan": "wowlab_core.cli._cmd_addons:AddonsScanReport",
    "addons crashes": "wowlab_core.cli._cmd_addoncrashes:AddonsCrashesReport",
    "log practice-trends": "wowlab_core.cli._cmd_practice:PracticeTrendsReport",
    "market history": "wowlab_core.cli._cmd_market:MarketHistoryReport",
    "state plan": "wowlab_core.cli._cmd_state:StatePlanReport",
    "snap list": "wowlab_core.cli._cmd_snap:SnapListReport",
    "doctor": "wowlab_core.cli._cmd_doctor:DoctorReport",
}
"""Each kind's report model, as `module:Name`: the model the command's help
names ("JSON: ..."). Imported only when a report is checked
(`report_model`), so this module does not load the CLI."""


class _Model(BaseModel):
    # Every key is present in what `model_dump(mode="json")` writes, so the
    # serialization schema marks every field required, defaults included.
    model_config = ConfigDict(
        frozen=True, extra="forbid", json_schema_serialization_defaults_required=True
    )


class CharacterRef(_Model):
    """Who the item is about: the player's own character."""

    name: Name
    realm: Name
    region: Region


class PlayerFigures(_Model):
    """The player's own figures for one match. Public on a shared recap."""

    damage: Amount
    healing: Amount
    killing_blows: Count
    deaths: Count


class Killer(_Model):
    """One death of the player: who, with what, and when into the match."""

    name: Name = Field(json_schema_extra=PRIVATE)
    spell: Label | None = None
    spell_id: GameId | None = None
    at_seconds: float = Field(ge=0, le=86_400)


class OpponentRecord(_Model):
    """The player's running record against one opponent in this match."""

    name: Name = Field(json_schema_extra=PRIVATE)
    class_name: Name | None = None
    fights: Count
    wins: Count
    losses: Count


class ClassRecord(_Model):
    """How many opponents of one class were in the match, and the record against them.

    Class-level counts are public (ADR-0050 decision 7)."""

    class_name: Name
    opponents: Count
    wins: Count
    losses: Count


class TeamScore(_Model):
    """The final score where the scoreboard holds one."""

    player_team: Count
    enemy_team: Count


def make_match_id(character: CharacterRef, map_name: str, started_at: datetime) -> str:
    """The stable id of a match: a SHA-256 of the character, the map and the start.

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
    map_name: Label
    map_id: GameId | None = None
    kind: MatchKind
    bracket: Annotated[str, StringConstraints(min_length=1, max_length=16)] | None = None
    level: Annotated[int, Field(ge=1, le=100)] | None = None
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

    slot: Annotated[str, StringConstraints(pattern=r"^[a-z_]{1,24}$")]
    item_id: GameId
    enchant_id: GameId | None = None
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
    class_name: Name
    gear: list[GearItem] | None = Field(default=None, max_length=MAX_GEAR)
    talents: Annotated[str, StringConstraints(max_length=512)] | None = None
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
    from wowlab_core.cli import (
        _cmd_addoncrashes,
        _cmd_addons,
        _cmd_binds,
        _cmd_char,
        _cmd_charpvp,
        _cmd_charspells,
        _cmd_doctor,
        _cmd_macros,
        _cmd_market,
        _cmd_practice,
        _cmd_snap,
        _cmd_state,
        _cmd_talents,
    )

    return {
        "char show": _cmd_char.CharShowReport,
        "char gear": _cmd_char.CharGearReport,
        "char spells": _cmd_charspells.CharSpellsReport,
        "char simc": _cmd_char.CharSimcReport,
        "char pvp": _cmd_charpvp.CharPvpReport,
        "char history": _cmd_char.CharHistoryReport,
        "talents char": _cmd_talents.TalentsCharReport,
        "binds list": _cmd_binds.BindsReport,
        "binds coach": _cmd_binds.BindsCoachReport,
        "macros list": _cmd_macros.MacrosReport,
        "macros check": _cmd_macros.MacrosCheckReport,
        "addons list": _cmd_addons.AddonsReport,
        "addons check": _cmd_addons.AddonsCheckReport,
        "addons scan": _cmd_addons.AddonsScanReport,
        "addons crashes": _cmd_addoncrashes.AddonsCrashesReport,
        "log practice-trends": _cmd_practice.PracticeTrendsReport,
        "market history": _cmd_market.MarketHistoryReport,
        "state plan": _cmd_state.StatePlanReport,
        "snap list": _cmd_snap.SnapListReport,
        "doctor": _cmd_doctor.DoctorReport,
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
    """`body`'s size as Postgres writes a `jsonb` value as text."""
    return len(json.dumps(body, ensure_ascii=False).encode("utf-8"))


def redact_body(value: Any, replace: Callable[[str], str]) -> Any:
    """`value` (parsed JSON) with `replace` applied to every string in it,
    object keys included (as `wowlab mcp` redacts a report)."""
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


class ReportItem(_Model):
    """One allowlisted command's `--json` report for one character (M26-11).

    `body` is the report as the command printed it, after redaction
    (`make_report_item`), and must validate against the kind's model.
    The whole item is private to its uploader (`reports` has no public
    view). Build one with `make_report_item`."""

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
        size = body_bytes(self.body)
        if size > MAX_REPORT_BYTES:
            raise ValueError(f"the report is {size} bytes, over {MAX_REPORT_BYTES}")
        # Before the model, whose errors quote the input: the value itself is
        # what must not leave the machine, and is not quoted here either.
        if _first_identifier(self.body) is not None:
            raise ValueError("the report holds an account-level identifier; redact it first")
        report_model(self.kind).model_validate(self.body)
        return self


def make_report_item(
    kind: str,
    character: CharacterRef,
    body: Mapping[str, Any],
    *,
    replace: Callable[[str], str],
    synced_at: datetime | None = None,
) -> ReportItem:
    """A `ReportItem` for `body`, `kind`'s parsed `--json` output, with
    `replace` run on every string in it first. `replace` is ADR-0032's
    redactor (`advice.redactor(root)`), built for the install the report
    was read from, so the account folders are among what it replaces."""
    redacted = redact_body(dict(body), replace)
    return ReportItem.model_validate(
        {
            "kind": kind,
            "character": character,
            "schema_version": report_schema_version(kind) if kind in REPORT_MODELS else "",
            "synced_at": synced_at if synced_at is not None else datetime.now(UTC),
            "body": redacted,
        }
    )


SyncItem = Annotated[MatchSummary | CharacterSnapshot | ReportItem, Field(discriminator="type")]


class SyncPacket(_Model):
    """The envelope the site's `sync_ingest` accepts."""

    schema_version: Literal[1] = SCHEMA_VERSION
    client_version: Annotated[str, StringConstraints(pattern=r"^[0-9A-Za-z.+-]{1,32}$")]
    scopes: list[Scope] = Field(min_length=1, max_length=4)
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
        for index, item in enumerate(self.items):
            needed: set[str] = set()
            if isinstance(item, ReportItem):
                needed.add("reports")
            elif "reports" in scopes:
                raise ValueError(f"items[{index}] is not a report, in a reports packet")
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
    models: list[type[BaseModel]] = [Killer, OpponentRecord, MatchSummary, ReportItem]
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

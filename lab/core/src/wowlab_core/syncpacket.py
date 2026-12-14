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
own model (`report_model`), with every absolute path rewritten (`PathSanitizer`:
install-relative inside the install, `<path>` elsewhere; ADR-0050 decision 6)
and every account-level identifier replaced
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

import contextlib
import functools
import hashlib
import json
import os
import re
from collections.abc import Callable, Mapping, Sequence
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
    "ABSOLUTE_PATH_RE",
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
    "addons updates",
    "sv list",
    "sv list --orphans",
    "sv list --unreadable",
    "log practice-trends",
    "market history",
    "state plan",
    "snap list",
    "doctor",
]
"""The read commands whose `--json` report may be synced (M26-11), as the
command is typed after `wowlab`. A closed list: anything else, every `crew`
command first, is refused.

`sv list` is three kinds, because its `--orphans` and `--unreadable` cannot
be combined and each is its own view (the site keeps the latest of each);
the body's own `orphans` and `unreadable` flags must agree with the kind.
`addons updates` is the report of a run the player made: a sync sends what
that run found and never runs the command itself, which is the one that
asks GitHub (ADR-0043)."""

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
    "addons updates": "wowlab_core.cli._cmd_addonupdates:AddonsUpdatesReport",
    "sv list": "wowlab_core.cli._cmd_sv:SvListReport",
    "sv list --orphans": "wowlab_core.cli._cmd_sv:SvListReport",
    "sv list --unreadable": "wowlab_core.cli._cmd_sv:SvListReport",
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
        _cmd_addonupdates,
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
        "talents char": _cmd_talents.TalentsCharReport,
        "binds list": _cmd_binds.BindsReport,
        "binds coach": _cmd_binds.BindsCoachReport,
        "macros list": _cmd_macros.MacrosReport,
        "macros check": _cmd_macros.MacrosCheckReport,
        "addons list": _cmd_addons.AddonsReport,
        "addons check": _cmd_addons.AddonsCheckReport,
        "addons scan": _cmd_addons.AddonsScanReport,
        "addons crashes": _cmd_addoncrashes.AddonsCrashesReport,
        "addons updates": _cmd_addonupdates.AddonsUpdatesReport,
        "sv list": _cmd_sv.SvListReport,
        "sv list --orphans": _cmd_sv.SvListReport,
        "sv list --unreadable": _cmd_sv.SvListReport,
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


# ─── paths (ADR-0050 decision 6: paths are never synced) ──────────────────────

INSTALL = "<install>"
"""What the install root itself becomes; a path inside it loses the root."""
PATH = "<path>"
"""What any other absolute path becomes, the user data directory included."""

# Where a path can start: not inside a word, a URL, a placeholder or another path.
_PATH_START = r"(?<![\w.:/\\~<>\[\]-])"
# An absolute path inside text: `/`-rooted with at least two segments (so a
# macro's `/cast` or `/reload` is not one), `//server/` or `\\server\`, `~/`
# or `~name/`, or a drive letter. Each runs to whitespace, a quote, a
# backtick or a bracket.
_PATH_END = r"[^\s'\"`<>|()\[\]{},;]*"
ABSOLUTE_PATH_RE = re.compile(
    _PATH_START
    + r"(?:"
    + r"/(?!/)[^\s/'\"`<>|]+/"
    + r"|//[^\s/'\"`<>|]+/"
    + r"|\\\\[^\s\\'\"`<>|]+\\"
    + r"|~[\w.\-]*[/\\]"
    + r"|[A-Za-z]:[\\/]"
    + r")"
    + _PATH_END
)


def _is_whole_path(text: str) -> bool:
    """`text` starts as an absolute path and is one line: taken as a path
    whole, spaces included (`C:\\Games\\World of Warcraft\\x`)."""
    return ABSOLUTE_PATH_RE.match(text) is not None and "\n" not in text


def _root_forms(roots: Sequence[str | os.PathLike[str]]) -> list[str]:
    forms: set[str] = set()
    for root in roots:
        text = os.fspath(root).rstrip("/\\")
        if not text:
            continue
        forms.add(text)
        with contextlib.suppress(OSError, RuntimeError, ValueError):
            forms.add(os.path.realpath(text).rstrip("/\\"))
    # /var and /private/var name the same folder on macOS; take both spellings.
    for form in list(forms):
        if form.startswith("/private/"):
            forms.add(form.removeprefix("/private"))
    return sorted((f for f in forms if f), key=len, reverse=True)


class PathSanitizer:
    """Rewrites every absolute filesystem path in a report (M26-11).

    A path inside a flavor folder becomes relative to it, as the reports
    already print theirs (`Interface/AddOns/X`, `WTF/...`), and the folder
    itself its name (`_forever_`); any other path inside the install becomes
    relative to the install root, and the root itself `<install>`. Any other
    absolute path becomes `<path>`: first the roots given in `others` (the
    user data directory, the home folder), each with the rest of its path
    up to whitespace or a quote, then anything with an absolute path's shape
    (`ABSOLUTE_PATH_RE`). A string that is a path and nothing else is
    rewritten whole, spaces included. `/` separates the parts of a
    rewritten whole path. Every rule leans toward replacing too much, as
    the redactor does."""

    def __init__(
        self,
        install_root: str | os.PathLike[str] | None,
        *,
        flavor_folders: Sequence[str] = (),
        others: Sequence[str | os.PathLike[str]] = (),
    ) -> None:
        # Each spelling of a root inside the install, longest first, with
        # what it becomes: "" for the root (its paths keep the rest), else
        # the flavor folder's name for a flavor folder.
        self._inside: list[tuple[str, str | None]] = []
        if install_root is not None:
            base = os.fspath(install_root)
            sep = "\\" if "\\" in base and "/" not in base else "/"
            for name in flavor_folders:
                folder = base.rstrip("/\\") + sep + name
                self._inside += [(f, name) for f in _root_forms([folder])]
            self._inside += [(f, None) for f in _root_forms([base])]
        self._inside.sort(key=lambda pair: len(pair[0]), reverse=True)
        self._others = _root_forms(others)
        flags = re.IGNORECASE
        alt = "|".join(re.escape(f) for f, _ in self._inside)
        self._inside_re = (
            re.compile(_PATH_START + "(" + alt + r")(?:([/\\])|(?![\w.\-]))", flags)
            if self._inside
            else None
        )
        others_alt = "|".join(re.escape(f) for f in self._others)
        self._other_re = (
            re.compile(_PATH_START + "(?:" + others_alt + r")(?![\w.\-])" + _PATH_END, flags)
            if self._others
            else None
        )

    def _root(self, matched: str) -> str | None:
        for form, name in self._inside:
            if form.casefold() == matched.casefold():
                return name
        return None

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
        name = self._root(match[1])
        if match[2]:  # a path inside: the rest stays, relative
            return ""
        return name or INSTALL

    def __call__(self, text: str) -> str:
        whole = text.strip()
        relative = self._relative(whole) if whole else None
        if relative is not None:
            return relative
        if _is_whole_path(whole) or any(
            whole.casefold().startswith(f.casefold()) for f in self._others
        ):
            return PATH
        if self._inside_re is not None:
            text = self._inside_re.sub(self._inside_sub, text)
        if self._other_re is not None:
            text = self._other_re.sub(PATH, text)
        return ABSOLUTE_PATH_RE.sub(PATH, text)


def _first_absolute_path(value: Any) -> str | None:
    if isinstance(value, str):
        return value if ABSOLUTE_PATH_RE.search(value) else None
    if isinstance(value, list):
        for v in value:
            found = _first_absolute_path(v)
            if found is not None:
                return found
    if isinstance(value, dict):
        for k, v in value.items():
            found = _first_absolute_path(k)
            if found is None:
                found = _first_absolute_path(v)
            if found is not None:
                return found
    return None


class ReportItem(_Model):
    """One allowlisted command's `--json` report for one character (M26-11).

    `body` is the report as the command printed it, after redaction
    (`make_report_item`), and must validate against the kind's model.
    The whole item is private to its uploader (`reports` has no public
    view). Build one with `make_report_item`."""

    # An error never shows the body: it is what must not leave the machine.
    model_config = ConfigDict(
        frozen=True,
        extra="forbid",
        json_schema_serialization_defaults_required=True,
        hide_input_in_errors=True,
    )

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
        if _first_absolute_path(self.body) is not None:
            raise ValueError("the report holds an absolute path; rewrite it first (PathSanitizer)")
        if _first_identifier(self.body) is not None:
            raise ValueError("the report holds an account-level identifier; redact it first")
        report_model(self.kind).model_validate(self.body)
        if self.kind.startswith("sv list"):
            want = (self.kind == "sv list --orphans", self.kind == "sv list --unreadable")
            if (self.body.get("orphans"), self.body.get("unreadable")) != want:
                raise ValueError(f"the body's orphans and unreadable flags are not {self.kind!r}'s")
        return self


def make_report_item(
    kind: str,
    character: CharacterRef,
    body: Mapping[str, Any],
    *,
    replace: Callable[[str], str],
    paths: Callable[[str], str],
    synced_at: datetime | None = None,
) -> ReportItem:
    """A `ReportItem` for `body`, `kind`'s parsed `--json` output, with
    `paths` and then `replace` run on every string in it, keys included.

    `paths` is a `PathSanitizer` for the install the report was read from
    (and the user data directory and the home folder as `others`), so no
    path goes up (ADR-0050 decision 6). It runs first, while the install
    root is still spelled as it was printed. `replace` is ADR-0032's
    redactor (`advice.redactor(root)`), so the account folders are among
    what it replaces."""
    redacted = redact_body(redact_body(dict(body), paths), replace)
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

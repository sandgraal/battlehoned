"""The plans the site queues for this computer: "Apply on my PC" (M26-16).

ADR-0050 decision 9 and its amendment of 2026-12-14 ("Pull plans, keep
assets"). A signed-in player presses **Apply on my PC** on the site, which
queues a plan in their own account (`web/supabase/migrations/*_plans.sql`).
`battlehoned sync apply` fetches the pending plans with an outgoing request
(`sync.pending_plans`), and each one is applied only after the player says
yes on this computer, with the game closed, through the local tool's own
apply path and so through `guard`, with a snapshot first and `battlehoned undo`.

A plan is a typed description of a change, never a file's bytes. Each
kind is the input of one existing apply path. Three change the install
(M26-16):

- `proposal`: key bindings and macros, `{character, changes}`, the changes of
  a `battlehoned.proposal` document (`bind`, `unbind`, `macro set`, `macro
  add`, `macro remove`); applied as `binds coach --apply` does.
- `addons`: one addon's state for one character, `{character, addon,
  state}`; applied as `addons enable|disable` does.
- `profile`: a saved profile to put back, `{profile}`; applied as `profile
  apply` does.

The rest write only battlehoned's own data folder, never the install (M27-10),
each through its command (`DATA_KINDS`):

- `note`: `{character, text}`, `char note set`, or `char note clear` when
  `text` is null;
- `link`: `{character, address}`, `char link set`, or `{character, forget:
  {site, kind}}`, `char link forget`;
- `practice_save`: `{file, segment, gap, since, until, label}`, `log
  practice-save` (a null `file` is the newest log, a null `gap` the default);
- `practice_goal`: `{metric, spell, target}`, `log practice-goal set`, or
  `remove` when `target` is null;
- `talents_save`: `{name, tree, nodes, replace}`, `talents save`;
- `looks_save`: `{name, race_id, body_type, class_id, choices, replace}`,
  `looks save`;
- `profile_save`: `{profile, presets}`, `profile save` of presets (never a
  path);
- `snap_create`: `{message, screenshots}`, `snap create`;
- `market_sync`: `{}`, `market sync`;
- `share_save`: `{text}`, `share save`.

The last ones change the install (M27-18), each through its command and so
through `guard`, with a snapshot first and `battlehoned undo` (`INSTALL_KINDS`):

- `addons_pin`: `{addon, pinned}`, `addons pin` (`--off` when `pinned` is
  false; this one writes only battlehoned's data folder);
- `addons_update`: `{addons, all}`, `addons update` of the named folders, or
  `--all`;
- `addons_install`: `{addon, tag, asset}`, `addons install` of an installed
  folder's release (never `--repo` or `--file`); the two addon kinds ask
  GitHub only on this computer, after the player's yes here;
- `sv_remove_orphans`: `{character, addon}`, `sv remove-orphans`;
- `cvar_set`: `{name, value}`, `cvar set` (checkAddonVersion, 0 or 1);
- `snap_restore`: `{snapshot, paths}`, `snap restore` of a full snapshot id,
  whole or the paths named, relative to the game folder (never `--into-root`);
- `undo`: `{expect}`, `battlehoned undo`, of the journal record named when one is;
- `addon_lab`: `{action}`, `addon install lab` or `addon remove lab`;
- `sv_merge`: `{character, file, source_character, source_snapshot, base,
  keys, replace, take}`, `sv merge` (never `--force-loader-check`);
- `crew_rate`: `{player, rating}`, `crew rate` (`none` when `rating` is null);
- `crew_note`: `{player, text}`, `crew note` (empty text when `text` is null);
- `crew_forget`: `{player, all}`, `crew forget` of one player or `--all`;
- `crew_send`: `{}`, `crew send`;
- `crew_sync`: `{}`, `crew sync` (this one writes only battlehoned's data folder).

Everything in a plan is the site's text, so it is data: this module refuses
a plan whose shape or text it does not take (a control, format or separator
character anywhere but a line feed in a macro body), and the CLI prints what
it shows through its terminal escaping. The local checks of each apply path
decide the rest, against the character's own data. Nothing here touches the
network or an install.
"""

from __future__ import annotations

import json
import re
import unicodedata
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Final, Literal, get_args

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from battlehoned.errors import BattlehonedError

__all__ = [
    "CREW_KINDS",
    "DATA_KINDS",
    "INSTALL_KINDS",
    "KINDS",
    "LIFETIME",
    "MAX_BODY_BYTES",
    "MAX_CHANGES",
    "MAX_PLANS",
    "MAX_SHARE_CHARS",
    "MAX_SV_KEYS",
    "MAX_SV_KEY_CHARS",
    "SCHEMA_VERSION",
    "SKEW",
    "AddonLabPlan",
    "AddonsInstallPlan",
    "AddonsPinPlan",
    "AddonsPlan",
    "AddonsUpdatePlan",
    "BindChange",
    "CrewForgetPlan",
    "CrewNotePlan",
    "CrewRatePlan",
    "CrewSendPlan",
    "CrewSyncPlan",
    "CvarSetPlan",
    "LinkForget",
    "LinkForgetPlan",
    "LinkSetPlan",
    "LooksSavePlan",
    "MacroAddChange",
    "MacroRemoveChange",
    "MacroSetChange",
    "MarketSyncPlan",
    "NotePlan",
    "Plan",
    "PlanBody",
    "PlanChange",
    "PlanError",
    "PracticeGoalPlan",
    "PracticeSavePlan",
    "ProfilePlan",
    "ProfileSavePlan",
    "ProposalPlan",
    "ShareSavePlan",
    "SnapCreatePlan",
    "SnapRestorePlan",
    "SvMergePlan",
    "SvRemoveOrphansPlan",
    "TalentNode",
    "TalentsSavePlan",
    "UnbindChange",
    "UndoPlan",
    "body_model",
    "character_folder",
    "expired",
    "parse_plan",
    "plan_id_of",
    "proposal_toml",
    "summary",
]

SCHEMA_VERSION: Final = 1
MAX_CHANGES: Final = 500
"""At most this many changes in one proposal plan (`proposal.MAX_CHANGES`)."""
MAX_PLANS: Final = 20
"""The site returns at most this many pending plans at once."""
LIFETIME: Final = timedelta(hours=24)
"""A plan expires this long after it was queued, whatever the site says."""
SKEW: Final = timedelta(minutes=5)
"""How far in this computer's future a plan's queue time may be (clock skew)."""


class PlanError(BattlehonedError, ValueError):
    """A plan battlehoned does not take: its words name what is wrong, never the
    plan's text. `waiting` is True when the refusal depends on this computer
    rather than the plan (its clock, or a battlehoned too old for the plan's
    version or kind): such a plan is left waiting on the site, never marked
    declined, since only the player's own no declines a plan."""

    def __init__(self, message: str, *, waiting: bool = False) -> None:
        super().__init__(message)
        self.waiting = waiting


# ─── text ────────────────────────────────────────────────────────────────────

_UNSAFE_CATEGORIES = frozenset({"Cc", "Cf", "Cs", "Zl", "Zp"})


def _clean(text: str, *, lines: bool = False) -> str:
    """`text`, refused when it holds a control, format, line or paragraph
    separator, or surrogate character (a line feed is allowed with `lines`):
    the site's `copySafe` set, and the surrogates JSON can carry."""
    for ch in text:
        if lines and ch == "\n":
            continue
        if unicodedata.category(ch) in _UNSAFE_CATEGORIES:
            raise ValueError("it holds a control or formatting character")
    return text


def _one_line(text: str) -> str:
    return _clean(text)


def _lines(text: str) -> str:
    return _clean(text, lines=True)


_CHARACTER = re.compile(r"[^/\\]{1,64}/[^/\\]{1,64}")


def _character(text: str) -> str:
    _clean(text)
    if not _CHARACTER.fullmatch(text):
        raise ValueError("a character is <realm folder>/<character folder>")
    return text


def _addon(text: str) -> str:
    _clean(text)
    if "/" in text or "\\" in text or text in (".", ".."):
        raise ValueError("an addon is a folder name")
    return text


Character = Annotated[StrictStr, Field(min_length=3, max_length=129), AfterValidator(_character)]
Key = Annotated[StrictStr, Field(pattern=r"^[!-~]{1,64}$")]
Command = Annotated[StrictStr, Field(pattern=r"^[A-Z0-9_]{1,128}$")]
MacroId = Annotated[StrictStr, Field(pattern=r"^[0-9A-Fa-f]{1,32}$")]
MacroScope = Literal["account", "character"]
MacroBody = Annotated[StrictStr, Field(max_length=255), AfterValidator(_lines)]
MacroName = Annotated[
    StrictStr, Field(min_length=1, max_length=16, pattern=r'^[^"]*$'), AfterValidator(_one_line)
]
AddonName = Annotated[StrictStr, Field(min_length=1, max_length=128), AfterValidator(_addon)]
ProfileName = Annotated[StrictStr, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]


# ─── the plan's shapes ───────────────────────────────────────────────────────


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class BindChange(_Model):
    op: Literal["bind"]
    key: Key
    command: Command


class UnbindChange(_Model):
    op: Literal["unbind"]
    key: Key


class MacroSetChange(_Model):
    op: Literal["macro set"]
    scope: MacroScope
    id: MacroId
    body: MacroBody


class MacroAddChange(_Model):
    op: Literal["macro add"]
    scope: MacroScope
    name: MacroName
    body: MacroBody


class MacroRemoveChange(_Model):
    op: Literal["macro remove"]
    scope: MacroScope
    id: MacroId


PlanChange = Annotated[
    BindChange | UnbindChange | MacroSetChange | MacroAddChange | MacroRemoveChange,
    Field(discriminator="op"),
]


class ProposalPlan(_Model):
    """Key bindings and macros for one character: a proposal's changes."""

    character: Character
    changes: list[PlanChange] = Field(min_length=1, max_length=MAX_CHANGES)


class AddonsPlan(_Model):
    """One addon turned on or off for one character."""

    character: Character
    addon: AddonName
    state: Literal["enabled", "disabled"]


class ProfilePlan(_Model):
    """A saved profile to put back."""

    profile: ProfileName


# ─── kinds that write only battlehoned's data folder (M27-10) ─────────────────────

MAX_NOTE_CHARS: Final = 2000
"""`notestore.MAX_NOTE_CHARS`; a test holds them equal."""
MAX_ADDRESS_CHARS: Final = 2000
MAX_GAP_SECONDS: Final = 600.0
"""`log practice-save --gap`'s largest; a test holds them equal."""
MAX_LABEL_CHARS: Final = 80
"""`practicestore.MAX_LABEL`; a test holds them equal."""
MAX_TALENT_NODES: Final = 1000
MAX_LOOK_CHOICES: Final = 500
MAX_PRESETS: Final = 16
MAX_SNAP_MESSAGE: Final = 200
MAX_BODY_BYTES: Final = 196608
"""The migration's body cap, 192 KiB of the body's JSON as the database
writes it."""
MAX_SHARE_CHARS: Final = 131072
"""The most characters a share string in a plan holds. Its JSON is held to
`MAX_BODY_BYTES` too (`_share`): a quote, a backslash or a line feed is two
bytes there, so a string of many of them is refused under this length."""
_SHARE_BODY_BYTES = len('{"text": }')
"""The bytes of the share body's JSON around the string's own JSON."""
RESERVED_SNAP_PREFIXES: Final = ("profile:", "deleted-profile:")
"""`profiles.RESERVED_LABEL_PREFIXES`; a test holds them equal."""

# The blank characters `str.strip` takes out that `_clean` lets through.
_BLANK = frozenset(" \n") | frozenset(
    chr(c) for c in (0xA0, 0x1680, 0x202F, 0x205F, 0x3000, *range(0x2000, 0x200B))
)


def _note(text: str) -> str:
    _lines(text)
    if all(ch in _BLANK for ch in text):
        raise ValueError("the note is empty")
    return text


def _file_name(text: str) -> str:
    _clean(text)
    if "/" in text or "\\" in text or text in (".", ".."):
        raise ValueError("a log is a file name under Logs/")
    return text


def _snap_message(text: str) -> str:
    _clean(text)
    if text.startswith(RESERVED_SNAP_PREFIXES):
        raise ValueError("this label belongs to saved profiles")
    return text


def _share(text: str) -> str:
    if not re.fullmatch(r"[\x20-\x7e\n]+", text):
        raise ValueError("a share string is printable ASCII")
    # The database's JSON of `{"text": ...}`: ASCII, and the same escapes.
    if _SHARE_BODY_BYTES + len(json.dumps(text)) > MAX_BODY_BYTES:
        raise ValueError("the share string is too long for a plan")
    return text


Id = Annotated[StrictInt, Field(ge=0, le=999_999_999)]
SaveName = Annotated[StrictStr, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")]
NoteText = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_NOTE_CHARS), AfterValidator(_note)
]
Address = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_ADDRESS_CHARS), AfterValidator(_one_line)
]
LinkWord = Annotated[StrictStr, Field(pattern=r"^[a-z0-9][a-z0-9_-]{0,31}$")]
LogFile = Annotated[StrictStr, Field(min_length=1, max_length=255), AfterValidator(_file_name)]
Label = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_LABEL_CHARS), AfterValidator(_one_line)
]
Metric = Literal[
    "gcd-busy", "idle", "pauses", "longest-pause", "dps", "casts", "uptime", "cooldown-use"
]
"""`practicestore.Metric`; a test holds them equal."""
SpellName = Annotated[StrictStr, Field(min_length=1, max_length=128), AfterValidator(_one_line)]
GoalTarget = Annotated[StrictStr, Field(pattern=r"^[0-9]{1,9}(\.[0-9]{1,6})?[%s]?$")]
PresetName = Annotated[StrictStr, Field(pattern=r"^[a-z][a-z0-9_-]{0,31}$")]
SnapMessage = Annotated[
    StrictStr, Field(max_length=MAX_SNAP_MESSAGE), AfterValidator(_snap_message)
]
ShareText = Annotated[
    StrictStr, Field(min_length=8, max_length=MAX_SHARE_CHARS), AfterValidator(_share)
]
ChoiceKey = Annotated[StrictStr, Field(pattern=r"^[0-9]{1,9}$")]


class NotePlan(_Model):
    """Keep a note for one character (`char note set`), or remove it with a
    null `text` (`char note clear`)."""

    character: Character
    text: NoteText | None


class LinkSetPlan(_Model):
    """Keep an address for one character (`char link set`)."""

    character: Character
    address: Address


class LinkForget(_Model):
    """The site and kind of a saved address, as `char link forget` takes them."""

    site: LinkWord
    kind: LinkWord


class LinkForgetPlan(_Model):
    """Drop one saved address of one character (`char link forget`)."""

    character: Character
    forget: LinkForget


class PracticeSavePlan(_Model):
    """Keep one segment of a combat log as a practice session (`log
    practice-save`): `file` is a file name under Logs/ (null: the newest),
    `gap` the seconds that end a segment (null: the default)."""

    file: LogFile | None
    segment: Annotated[StrictInt, Field(ge=1, le=100_000)]
    gap: Annotated[StrictFloat, Field(ge=1.0, le=MAX_GAP_SECONDS, allow_inf_nan=False)] | None
    since: Annotated[StrictInt, Field(ge=0, le=2**40)] | None
    until: Annotated[StrictInt, Field(ge=0, le=2**40)] | None
    label: Label | None


class PracticeGoalPlan(_Model):
    """Set a goal on one practice number (`log practice-goal set`), or
    remove it with a null `target` (`log practice-goal remove`)."""

    metric: Metric
    spell: SpellName | None
    target: GoalTarget | None


class TalentNode(_Model):
    """One ranked node of a talent plan; `entry` is the choice node's pick."""

    node: Id
    rank: Annotated[StrictInt, Field(ge=0, le=999)]
    entry: Id | None


def _distinct_nodes(nodes: list[TalentNode]) -> list[TalentNode]:
    if len({n.node for n in nodes}) != len(nodes):
        raise ValueError("a node is named twice")
    return nodes


class TalentsSavePlan(_Model):
    """A talent plan to check against the tables and save (`talents save`)."""

    name: SaveName
    tree: Id
    nodes: Annotated[
        list[TalentNode], Field(max_length=MAX_TALENT_NODES), AfterValidator(_distinct_nodes)
    ]
    replace: StrictBool


class LooksSavePlan(_Model):
    """A look to check against the tables and save (`looks save`):
    `choices` maps an option id to a choice id."""

    name: SaveName
    race_id: Id
    body_type: Annotated[StrictInt, Field(ge=0, le=1)]
    class_id: Id | None
    choices: Annotated[dict[ChoiceKey, Id], Field(max_length=MAX_LOOK_CHOICES)]
    replace: StrictBool


def _distinct_presets(names: list[str]) -> list[str]:
    if len(set(names)) != len(names):
        raise ValueError("a preset is named twice")
    return names


class ProfileSavePlan(_Model):
    """Save a profile of these presets (`profile save --preset`)."""

    profile: ProfileName
    presets: Annotated[
        list[PresetName],
        Field(min_length=1, max_length=MAX_PRESETS),
        AfterValidator(_distinct_presets),
    ]


class SnapCreatePlan(_Model):
    """Take a snapshot into the store (`snap create`)."""

    message: SnapMessage
    screenshots: StrictBool


class MarketSyncPlan(_Model):
    """Copy Auctionator's prices into battlehoned's price history (`market sync`)."""


class ShareSavePlan(_Model):
    """Keep a dated copy of a share string (`share save`)."""

    text: ShareText


# ─── kinds that change the install (M27-18) ──────────────────────────────────

MAX_UPDATE_ADDONS: Final = 200
"""The most addon folders one `addons_update` plan names."""
MAX_RESTORE_PATHS: Final = 256
"""The most paths one `snap_restore` plan names."""
MAX_PATH_CHARS: Final = 512
MAX_SV_KEYS: Final = 32
"""The most `--key` strings one `sv_merge` plan carries."""
MAX_SV_KEY_CHARS: Final = 512
"""The longest `--key` string an `sv_merge` plan carries."""


_ASCII_FOLD: Final = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")


def _ascii_folded(text: str) -> str:
    """`text` with A to Z lowered and nothing else changed: the migration's
    `translate` does the same, where Python's `lower` and Postgres's differ
    on other letters (U+0130)."""
    return text.translate(_ASCII_FOLD)


def _distinct_folded(names: list[str]) -> list[str]:
    if len({_ascii_folded(n) for n in names}) != len(names):
        raise ValueError("a name is given twice")
    return names


def _distinct(names: list[str]) -> list[str]:
    if len(set(names)) != len(names):
        raise ValueError("a name is given twice")
    return names


def _asset(text: str) -> str:
    _clean(text)
    if "/" in text or "\\" in text or text in (".", ".."):
        raise ValueError("an asset is a file name")
    return text


def _sv_file(text: str) -> str:
    """A SavedVariables file's bare name, `<name>.lua`: never a path, a
    drive or a stream (`sv merge` would read a path as one)."""
    _clean(text)
    if any(ch in text for ch in "/\\:") or not text.lower().endswith(".lua") or len(text) < 5:
        raise ValueError("a SavedVariables file is a file name ending .lua")
    return text


def _sv_addon(text: str) -> str:
    _clean(text)
    if any(ch in text for ch in "/\\:") or text in (".", ".."):
        raise ValueError("an addon is the name before .lua")
    return text


def _game_path(text: str) -> str:
    """A path relative to the game folder, `/`-separated, that stays inside
    it: no leading `/`, no `\\`, no `:` (a drive or a stream), no empty, `.`
    or `..` part. The write gate holds the allowlist; this holds the shape."""
    _clean(text)
    if text.startswith("/") or "\\" in text or ":" in text:
        raise ValueError("a path is relative to the game folder")
    if any(part in ("", ".", "..") for part in text.split("/")):
        raise ValueError("a path stays inside the game folder")
    return text


SnapshotId = Annotated[StrictStr, Field(pattern=r"^[0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}$")]
"""A full snapshot id (`snapshot._ID_RE`): never a prefix, `latest` or `~N`."""
JournalId = Annotated[StrictStr, Field(pattern=r"^[0-9]{8,12}-[0-9a-f]{8}$")]
ReleaseTag = Annotated[StrictStr, Field(min_length=1, max_length=128), AfterValidator(_one_line)]
AssetName = Annotated[StrictStr, Field(min_length=1, max_length=255), AfterValidator(_asset)]
SvFileName = Annotated[StrictStr, Field(min_length=5, max_length=132), AfterValidator(_sv_file)]
SvAddonName = Annotated[StrictStr, Field(min_length=1, max_length=128), AfterValidator(_sv_addon)]
GamePath = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_PATH_CHARS), AfterValidator(_game_path)
]
SvKey = Annotated[
    StrictStr, Field(min_length=1, max_length=MAX_SV_KEY_CHARS), AfterValidator(_one_line)
]


class AddonsPinPlan(_Model):
    """Pin an installed addon at its version, or unpin it (`addons pin`,
    `--off` when `pinned` is false)."""

    addon: AddonName
    pinned: StrictBool


class AddonsUpdatePlan(_Model):
    """Update the named addon folders to their latest GitHub release, or
    every one battlehoned installed with `all` (`addons update`)."""

    addons: Annotated[
        list[AddonName],
        Field(max_length=MAX_UPDATE_ADDONS),
        AfterValidator(_distinct_folded),
    ]
    all: StrictBool

    @model_validator(mode="after")
    def _one_of(self) -> AddonsUpdatePlan:
        if bool(self.addons) == self.all:
            raise ValueError("name addon folders or give all, not both")
        return self


class AddonsInstallPlan(_Model):
    """Install a release of an installed addon folder from its GitHub
    repository (`addons install`): the latest, or `tag`'s; `asset` picks the
    zip when the release has more than one."""

    addon: AddonName
    tag: ReleaseTag | None
    asset: AssetName | None


class SvRemoveOrphansPlan(_Model):
    """Remove the saved data no installed addon declares (`sv
    remove-orphans`), only one character's and only one addon's when named."""

    character: Character | None
    addon: SvAddonName | None


class CvarSetPlan(_Model):
    """Set the game's "Load out of date AddOns" box (`cvar set`)."""

    name: Literal["checkAddonVersion"]
    value: Literal["0", "1"]


class SnapRestorePlan(_Model):
    """Put back files from a snapshot (`snap restore`): all of it, or only
    the paths named, relative to the game folder."""

    snapshot: SnapshotId
    paths: (
        Annotated[
            list[GamePath],
            Field(min_length=1, max_length=MAX_RESTORE_PATHS),
            AfterValidator(_distinct),
        ]
        | None
    )


class UndoPlan(_Model):
    """Undo the last change battlehoned made (`battlehoned undo`), only when it is the
    journal record `expect` names, when one is."""

    expect: JournalId | None


class AddonLabPlan(_Model):
    """Install or remove the lab-addon (`addon install lab`, `addon remove lab`)."""

    action: Literal["install", "remove"]


class SvMergePlan(_Model):
    """Merge one SavedVariables file into a character's (`sv merge`): from
    another character, a snapshot (three-way with `base`), or within the
    file by `keys` (`SRC=DST`)."""

    character: Character
    file: SvFileName
    source_character: Character | None
    source_snapshot: SnapshotId | None
    base: SnapshotId | None
    keys: Annotated[list[SvKey], Field(max_length=MAX_SV_KEYS)]
    replace: StrictBool
    take: Literal["ours", "theirs"] | None

    @model_validator(mode="after")
    def _sources(self) -> SvMergePlan:
        if self.source_character is not None and self.source_snapshot is not None:
            raise ValueError("one source: a character or a snapshot")
        if self.base is not None and self.source_snapshot is None:
            raise ValueError("a base goes with a source snapshot")
        if self.replace and (not self.keys or self.base is not None):
            raise ValueError("replace needs keys and no base")
        if self.source_character is None and self.source_snapshot is None and not self.keys:
            raise ValueError("a source or keys")
        return self


def _crew_note(text: str) -> str:
    _clean(text)
    if "|" in text:
        raise ValueError("a note holds no |")
    if len(text.encode("utf-8")) > 2000:
        raise ValueError("a note holds at most 2,000 bytes")
    return text


def _crew_key(text: str) -> str:
    _clean(text)
    if len(text.encode("utf-8")) > 256:
        raise ValueError("a key holds at most 256 bytes")
    return text


CrewKey = Annotated[StrictStr, Field(min_length=1, max_length=256), AfterValidator(_crew_key)]
CrewNoteText = Annotated[
    StrictStr, Field(min_length=1, max_length=2000), AfterValidator(_crew_note)
]


class CrewRatePlan(_Model):
    """Rate one crew-book player good or bad, or take the rating away with a
    null `rating` (`crew rate`)."""

    player: CrewKey
    rating: Literal["good", "bad"] | None


class CrewNotePlan(_Model):
    """Write the note about one crew-book player, or take it away with a null
    `text` (`crew note`)."""

    player: CrewKey
    text: CrewNoteText | None


class CrewForgetPlan(_Model):
    """Forget one crew-book player, or every one with `all` (`crew forget`)."""

    player: CrewKey | None
    all: StrictBool

    @model_validator(mode="after")
    def _one_of(self) -> CrewForgetPlan:
        if (self.player is None) == (not self.all):
            raise ValueError("name one player, or give all, not both")
        return self


class CrewSendPlan(_Model):
    """Write each player's record into the game (`crew send`)."""


class CrewSyncPlan(_Model):
    """Copy what is new in the crew book into battlehoned's crew database (`crew
    sync`)."""


LinkPlan = LinkSetPlan | LinkForgetPlan

PlanBody = (
    ProposalPlan
    | AddonsPlan
    | ProfilePlan
    | NotePlan
    | LinkSetPlan
    | LinkForgetPlan
    | PracticeSavePlan
    | PracticeGoalPlan
    | TalentsSavePlan
    | LooksSavePlan
    | ProfileSavePlan
    | SnapCreatePlan
    | MarketSyncPlan
    | ShareSavePlan
    | AddonsPinPlan
    | AddonsUpdatePlan
    | AddonsInstallPlan
    | SvRemoveOrphansPlan
    | CvarSetPlan
    | SnapRestorePlan
    | UndoPlan
    | AddonLabPlan
    | SvMergePlan
    | CrewRatePlan
    | CrewNotePlan
    | CrewForgetPlan
    | CrewSendPlan
    | CrewSyncPlan
)

_BODY_OF: Final[dict[str, Any]] = {
    "proposal": ProposalPlan,
    "addons": AddonsPlan,
    "profile": ProfilePlan,
    "note": NotePlan,
    "link": LinkPlan,
    "practice_save": PracticeSavePlan,
    "practice_goal": PracticeGoalPlan,
    "talents_save": TalentsSavePlan,
    "looks_save": LooksSavePlan,
    "profile_save": ProfileSavePlan,
    "snap_create": SnapCreatePlan,
    "market_sync": MarketSyncPlan,
    "share_save": ShareSavePlan,
    "addons_pin": AddonsPinPlan,
    "addons_update": AddonsUpdatePlan,
    "addons_install": AddonsInstallPlan,
    "sv_remove_orphans": SvRemoveOrphansPlan,
    "cvar_set": CvarSetPlan,
    "snap_restore": SnapRestorePlan,
    "undo": UndoPlan,
    "addon_lab": AddonLabPlan,
    "sv_merge": SvMergePlan,
    "crew_rate": CrewRatePlan,
    "crew_note": CrewNotePlan,
    "crew_forget": CrewForgetPlan,
    "crew_send": CrewSendPlan,
    "crew_sync": CrewSyncPlan,
}
_ADAPTERS: Final[dict[str, TypeAdapter[Any]]] = {k: TypeAdapter(t) for k, t in _BODY_OF.items()}

PlanKind = Literal[
    "proposal",
    "addons",
    "profile",
    "note",
    "link",
    "practice_save",
    "practice_goal",
    "talents_save",
    "looks_save",
    "profile_save",
    "snap_create",
    "market_sync",
    "share_save",
    "addons_pin",
    "addons_update",
    "addons_install",
    "sv_remove_orphans",
    "cvar_set",
    "snap_restore",
    "undo",
    "addon_lab",
    "sv_merge",
    "crew_rate",
    "crew_note",
    "crew_forget",
    "crew_send",
    "crew_sync",
]
KINDS: Final[tuple[str, ...]] = tuple(_BODY_OF)
"""Every plan kind, in the migrations' order."""
DATA_KINDS: Final[tuple[str, ...]] = KINDS[3:13]
"""The kinds that write only battlehoned's own data folder, never the install."""
INSTALL_KINDS: Final[tuple[str, ...]] = KINDS[13:22]
"""The kinds added to change the install, each through its command (M27-18)."""
CREW_KINDS: Final[tuple[str, ...]] = KINDS[22:]
"""The crew book's kinds (M27-27): all but `crew_sync` write the game's `Battlehoned.lua`
through its command and so through `guard`; `crew_sync` writes only battlehoned's own
crew database."""


def body_model(kind: str) -> Any:
    """The body type of a kind: a model, or a union of two (`link`)."""
    return _BODY_OF[kind]


class Plan(_Model):
    """One pending plan, as `plans_pending` returns it, checked."""

    id: str
    kind: PlanKind
    created_at: datetime
    expires_at: datetime
    body: PlanBody


_STAMP = TypeAdapter(datetime)


def plan_id_of(raw: object) -> str | None:
    """The plan's id when `raw` carries a well-formed one (a UUID), so even a
    plan battlehoned refuses can be marked declined; None otherwise."""
    if not isinstance(raw, dict):
        return None
    value = raw.get("id")
    if not isinstance(value, str) or len(value) != 36:
        return None
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return None


def _stamp(raw: dict[str, Any], key: str) -> datetime:
    try:
        when = _STAMP.validate_python(raw.get(key))
    except ValidationError:
        raise PlanError(f"its {key.replace('_', ' ')} is not a time") from None
    if when.tzinfo is None:
        raise PlanError(f"its {key.replace('_', ' ')} has no time zone")
    return when.astimezone(UTC)


def _field_names() -> frozenset[str]:
    """Every field name of every body model, and the ops a proposal's change
    is told apart by: the only words of a body that an error's location may
    quote."""
    names: set[str] = set()
    todo: list[type[BaseModel]] = list(_MODELS)
    while todo:
        model = todo.pop()
        for name, field in model.model_fields.items():
            names.add(name)
            if name == "op":
                names.update(str(op) for op in get_args(field.annotation))
            todo.extend(_models_in(field.annotation))
    return frozenset(names)


def _models_in(annotation: object) -> list[type[BaseModel]]:
    if isinstance(annotation, type) and issubclass(annotation, BaseModel):
        return [annotation]
    return [m for arg in get_args(annotation) for m in _models_in(arg)]


_MODELS: Final = tuple(m for t in _BODY_OF.values() for m in _models_in(t))
_FIELDS: Final = _field_names()
_PLACEHOLDER: Final = "<key>"


def _where(kind: str, loc: tuple[int | str, ...]) -> str:
    """Where in the body an error is, without the shape a union tried, and
    without the plan's own text: a key that is no field name (an unknown
    key, a key of a map such as a look's choices) is shown as `<key>`."""
    if kind == "link" and loc and loc[0] in ("LinkSetPlan", "LinkForgetPlan"):
        loc = loc[1:]
    parts = [str(p) if isinstance(p, int) or p in _FIELDS else _PLACEHOLDER for p in loc]
    return ".".join(parts) or "body"


def parse_plan(raw: object) -> Plan:
    """One plan from the site's answer, or `PlanError` saying why not (a
    malformed plan is refused whole; its text is never quoted)."""
    plan_id = plan_id_of(raw)
    if plan_id is None or not isinstance(raw, dict):
        raise PlanError("it has no plan id battlehoned reads")
    extra = set(raw) - {"id", "schema_version", "kind", "body", "created_at", "expires_at"}
    if extra:
        raise PlanError("it carries fields battlehoned does not read")
    version = raw.get("schema_version")
    if type(version) is not int or version != SCHEMA_VERSION:
        raise PlanError(
            f"it is not a version {SCHEMA_VERSION} plan; update battlehoned to read newer plans",
            waiting=True,
        )
    kind = raw.get("kind")
    if not isinstance(kind, str) or kind not in _BODY_OF:
        raise PlanError(
            "its kind is not one this battlehoned applies; a newer battlehoned may", waiting=True
        )
    created = _stamp(raw, "created_at")
    expires = _stamp(raw, "expires_at")
    if expires <= created or expires - created > LIFETIME:
        raise PlanError("its expiry is not within 24 hours of when it was queued")
    if created > datetime.now(UTC) + SKEW:
        raise PlanError(
            "it says it was queued in the future, by this computer's clock; this computer's "
            "clock may be wrong",
            waiting=True,
        )
    try:
        body = _ADAPTERS[kind].validate_python(raw.get("body"))
    except ValidationError as exc:
        where = sorted({_where(kind, e["loc"]) for e in exc.errors()})
        raise PlanError(
            f"its {kind} change is not one battlehoned takes (at {', '.join(where[:5])})"
        ) from None
    return Plan.model_validate(
        {"id": plan_id, "kind": kind, "created_at": created, "expires_at": expires, "body": body}
    )


def expired(plan: Plan, now: datetime | None = None) -> bool:
    """Whether the plan is over by this computer's clock: at its expiry, or
    24 hours after it was queued, whichever is first."""
    end = min(plan.expires_at, plan.created_at + LIFETIME)
    return (now or datetime.now(UTC)) >= end


# ─── what the apply paths take ───────────────────────────────────────────────


def character_folder(spec: str) -> str:
    """The character folder of a `<realm folder>/<character folder>` spec."""
    return spec.rsplit("/", 1)[-1]


def _toml_string(text: str) -> str:
    """A TOML basic string holding `text` exactly."""
    out = ['"']
    for ch in text:
        code = ord(ch)
        if ch == "\\":
            out.append("\\\\")
        elif ch == '"':
            out.append('\\"')
        elif ch == "\n":
            out.append("\\n")
        elif code < 0x20 or code == 0x7F:
            out.append(f"\\u{code:04X}")
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def proposal_toml(body: ProposalPlan) -> bytes:
    """The plan as the proposal document `battlehoned.proposal` reads: the
    character folder, then one `[[change]]` table per change, in order."""
    lines = [
        "# A plan queued on the site (Apply on my PC), as a battlehoned proposal.",
        f"character = {_toml_string(character_folder(body.character))}",
    ]
    for change in body.changes:
        lines += ["", "[[change]]"]
        for field, value in change.model_dump().items():
            lines.append(f"{field} = {_toml_string(str(value))}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def summary(plan: Plan) -> str:
    """What the plan changes, in one line of battlehoned's words with the plan's
    names in it (the caller escapes the line for the terminal)."""
    body = plan.body
    if isinstance(body, ProposalPlan):
        binds = sum(isinstance(c, BindChange | UnbindChange) for c in body.changes)
        macros = len(body.changes) - binds
        parts = []
        if binds:
            parts.append(f"{binds} key binding change{'s' if binds != 1 else ''}")
        if macros:
            parts.append(f"{macros} macro change{'s' if macros != 1 else ''}")
        return f"{' and '.join(parts)} for {body.character}"
    if isinstance(body, AddonsPlan):
        verb = "turn on" if body.state == "enabled" else "turn off"
        return f"{verb} the addon {body.addon} for {body.character}"
    if isinstance(body, ProfilePlan):
        return f"put back the saved profile {body.profile}"
    if plan.kind in (*INSTALL_KINDS, *CREW_KINDS):
        return _install_summary(body)
    return _data_summary(body)


def _install_summary(body: PlanBody) -> str:
    """`summary` for the kinds that change the install (M27-18)."""
    if isinstance(body, AddonsPinPlan):
        if body.pinned:
            return f"pin the addon {body.addon} at its installed version"
        return f"unpin the addon {body.addon}"
    if isinstance(body, AddonsUpdatePlan):
        if body.all:
            return "update every addon battlehoned installed to its latest GitHub release"
        return f"update {', '.join(body.addons)} to the latest GitHub release"
    if isinstance(body, AddonsInstallPlan):
        release = f"release {body.tag}" if body.tag is not None else "the latest release"
        asset = f" ({body.asset})" if body.asset is not None else ""
        return f"install {release}{asset} of the addon {body.addon} from GitHub"
    if isinstance(body, SvRemoveOrphansPlan):
        whose = f" of {body.character}" if body.character is not None else ""
        which = f" of {body.addon}" if body.addon is not None else ""
        return f"remove the saved data{which}{whose} that no installed addon declares"
    if isinstance(body, CvarSetPlan):
        box = "ticked" if body.value == "0" else "not ticked"
        return f'set {body.name} to "{body.value}" ("Load out of date AddOns" {box})'
    if isinstance(body, SnapRestorePlan):
        what = "every file" if body.paths is None else _count(len(body.paths), "path")
        return f"put back {what} from snapshot {body.snapshot}"
    if isinstance(body, UndoPlan):
        which = f" ({body.expect})" if body.expect is not None else ""
        return f"undo the last change battlehoned made to your game files{which}"
    if isinstance(body, AddonLabPlan):
        if body.action == "install":
            return "install the lab-addon into the game"
        return "remove the lab-addon's files from the game"
    if isinstance(body, SvMergePlan):
        if body.source_character is not None:
            source = f"from {body.source_character}"
        elif body.source_snapshot is not None:
            source = f"from snapshot {body.source_snapshot}"
        else:
            source = "within the file"
        keys = f", {_count(len(body.keys), 'key')}" if body.keys else ""
        return f"merge {body.file} into {body.character} {source}{keys}"
    if isinstance(body, CrewRatePlan):
        if body.rating is None:
            return f"take the rating away from {body.player} in the crew book"
        return f"rate {body.player} {body.rating} in the crew book"
    if isinstance(body, CrewNotePlan):
        if body.text is None:
            return f"take the note away from {body.player} in the crew book"
        return f"write a note of {_count(len(body.text), 'character')} about {body.player}"
    if isinstance(body, CrewForgetPlan):
        if body.player is None:
            return "forget every player in the crew book"
        return f"forget {body.player} in the crew book"
    if isinstance(body, CrewSendPlan):
        return "write your record against each crew-book player into the game"
    if isinstance(body, CrewSyncPlan):
        return "copy what is new in the crew book into battlehoned's crew database"
    raise TypeError(type(body).__name__)  # pragma: no cover - every kind is above


def _count(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _data_summary(body: PlanBody) -> str:
    """`summary` for the kinds that write only battlehoned's data folder."""
    if isinstance(body, NotePlan):
        if body.text is None:
            return f"remove the note kept for {body.character}"
        return f"keep a note of {_count(len(body.text), 'character')} for {body.character}"
    if isinstance(body, LinkSetPlan):
        return f"keep an address for {body.character}: {body.address}"
    if isinstance(body, LinkForgetPlan):
        return f"drop the {body.forget.site} {body.forget.kind} address kept for {body.character}"
    if isinstance(body, PracticeSavePlan):
        log = body.file or "the newest combat log"
        label = f" as {body.label}" if body.label else ""
        return f"keep segment {body.segment} of {log} as a practice session{label}"
    if isinstance(body, PracticeGoalPlan):
        what = body.metric if body.spell is None else f"{body.metric} of {body.spell}"
        if body.target is None:
            return f"remove the practice goal on {what}"
        return f"set the practice goal on {what} to {body.target}"
    if isinstance(body, TalentsSavePlan):
        how = ", replacing a saved plan of that name" if body.replace else ""
        return (
            f"save the talent plan {body.name} (tree {body.tree}, "
            f"{_count(len(body.nodes), 'ranked node')}){how}"
        )
    if isinstance(body, LooksSavePlan):
        how = ", replacing a saved look of that name" if body.replace else ""
        return (
            f"save the look {body.name} (race {body.race_id}, body type {body.body_type}, "
            f"{_count(len(body.choices), 'choice')}){how}"
        )
    if isinstance(body, ProfileSavePlan):
        return f"save the profile {body.profile} of {', '.join(body.presets)}"
    if isinstance(body, SnapCreatePlan):
        label = f" labelled {body.message}" if body.message else ""
        shots = ", screenshots included" if body.screenshots else ""
        return f"take a snapshot{label}{shots}"
    if isinstance(body, MarketSyncPlan):
        return "copy Auctionator's prices into your price history"
    if isinstance(body, ShareSavePlan):
        return f"keep a copy of a share string of {_count(len(body.text), 'character')}"
    raise TypeError(type(body).__name__)  # pragma: no cover - every kind is above

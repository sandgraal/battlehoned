"""Read requests: the site asks, this computer answers (M27-23).

ADR-0050 decision 6 and the owner's approval of 2026-12-14. A signed-in
player asks the site for a read of their own install (a folder's listing, a
SavedVariables file's values, a snapshot): the site queues a *read request*
(`web/supabase/migrations/*_requests.sql`), and `battlehoned sync` fetches the
pending ones with an outgoing request, runs each as the allowlisted read
command it names, and sends back its `--json` report, cleaned. Nothing here
talks to the network; `battlehoned.sync` makes the two calls
(`requests_pending`, `request_answer`), and `cli/_cmd_sync.py` runs the
command.

The rules, each held here and again by the database:

- **Off until the player turns it on.** `battlehoned sync requests on`, in a
  terminal on this computer; the site cannot turn it on.
- **An allowlist** (`COMMANDS`): `tree`, `explain`, `sv dump`, `cvar list`,
  `binds list`, `macros list`, `lookup` (the cached tables only: never
  `--fetch`), `share show`, `share diff`, `talents decode` (the string's own
  header: never `--tree`, which may download the talent tables), `snap show`
  and `snap diff`. Each reads; none writes or makes a network call. `log
  tail` is not on it, and no command on it prints a combat log line.
- **Arguments by pattern.** Each command takes a fixed set of arguments
  (`args_model`), each held to a pattern: a path is relative to the game
  version folder and never leaves it (no leading `/`, no `\\`, no `:`, no
  empty, `.` or `..` part), a name is never a path, text holds no control or
  formatting character. The argv is built here, each value joined to its
  option (`--character=NAME`) or after `--`, and no shell ever sees it; a
  share string is handed over in a file, never as an argument.
- **Only for characters opted in here.** A request is answered only when a
  character on this computer is opted into the `reports` scope. A character
  it names must be one of them, and the account and game version folder it
  reads are theirs (`invocation`). A listing never names another account's
  folder: entries under one are left out, and a report that still names one
  is refused (`clean_result`).
- **No other players.** The crew book (`BattlehonedCrewDB`), the lab-addon's
  tooltip records (`BattlehonedDeskDB`) and Spy's players (`SpyDB`,
  `SpyPerCharDB`) never leave in a read: a request whose value path names
  one, or for Spy's file, is refused, and every result is stripped of them
  (`clean_result`). They wait for the `crew` scope.
- **Cleaned like a report.** `syncpacket.clean_body`: account folders,
  email addresses, BattleTags, GUIDs, the home folder and the login are
  replaced, and every absolute path rewritten; a result that still holds an
  identifier or a path, or is over `MAX_RESULT_BYTES`, is refused, never
  sent.
- **Bounded.** At most `MAX_PENDING` requests wait per player, and at most
  `MAX_PER_HOUR` are queued in an hour; each expires 24 hours after it was
  queued, and one past its expiry is not answered.

A refusal is sent back as one of `REASONS`, never with the request's text.
"""

from __future__ import annotations

import dataclasses
import re
import unicodedata
import uuid
from collections.abc import Collection, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any, Final, Literal, get_args

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictInt,
    StrictStr,
    TypeAdapter,
    ValidationError,
    model_validator,
)

from battlehoned import names, syncpacket
from battlehoned.errors import BattlehonedError

__all__ = [
    "COMMANDS",
    "CREW_FILES",
    "CREW_VARIABLES",
    "LIFETIME",
    "MAX_ARGS_BYTES",
    "MAX_PENDING",
    "MAX_PER_HOUR",
    "MAX_RESULT_BYTES",
    "MAX_SHARE_CHARS",
    "REASONS",
    "SCHEMA_VERSION",
    "SKEW",
    "BindsListArgs",
    "CvarListArgs",
    "ExplainArgs",
    "Invocation",
    "LookupArgs",
    "MacrosListArgs",
    "Opted",
    "Reason",
    "Request",
    "RequestCommand",
    "RequestError",
    "ShareDiffArgs",
    "ShareShowArgs",
    "SnapDiffArgs",
    "SnapShowArgs",
    "SvDumpArgs",
    "TalentsDecodeArgs",
    "TreeArgs",
    "args_model",
    "clean_result",
    "expired",
    "invocation",
    "parse_request",
    "request_id_of",
]

SCHEMA_VERSION: Final = 1
MAX_PENDING: Final = 5
"""At most this many requests wait per player; the site refuses a sixth."""
MAX_PER_HOUR: Final = 30
"""At most this many requests are queued per player in an hour."""
MAX_ARGS_BYTES: Final = 196608
"""A request's arguments, as the database writes their JSON: 192 KiB, so a
page of pending requests stays under what `sync` reads of a reply."""
MAX_RESULT_BYTES: Final = syncpacket.MAX_REPORT_BYTES
"""A result's JSON as the database writes it: 512 KiB, a report's cap."""
MAX_SHARE_CHARS: Final = 131072
"""The most characters a share string in a request holds (a plan's too)."""
LIFETIME: Final = timedelta(hours=24)
SKEW: Final = timedelta(minutes=5)
"""How far in this computer's future a request's queue time may be."""

RequestCommand = Literal[
    "tree",
    "explain",
    "sv dump",
    "cvar list",
    "binds list",
    "macros list",
    "lookup",
    "share show",
    "share diff",
    "talents decode",
    "snap show",
    "snap diff",
]
COMMANDS: Final[tuple[str, ...]] = get_args(RequestCommand)

Reason = Literal["not_opted_in", "invalid", "failed", "too_large", "withheld", "other_account"]
"""Why a request was refused, as the site records it:

- `not_opted_in`: no character on this computer is opted into reports, or
  the request names one that is not;
- `invalid`: its arguments are not ones battlehoned takes, or say too little
  (no game version folder when several have characters opted in);
- `failed`: the command did not print a report (it refused, or took too
  long);
- `too_large`: the report is over `MAX_RESULT_BYTES`;
- `withheld`: the cleaned report still held an account-level identifier or
  an absolute path, so it was not sent;
- `other_account`: the report names an account folder no character opted in
  here belongs to."""
REASONS: Final[tuple[str, ...]] = get_args(Reason)


class RequestError(BattlehonedError, ValueError):
    """A request battlehoned does not answer: its words name what is wrong, never
    the request's text. `reason` is what the site is told; `waiting` is True
    when the refusal depends on this computer (its clock, or a battlehoned too old
    for the request), and the request is then left waiting, not refused."""

    def __init__(self, message: str, *, reason: Reason = "invalid", waiting: bool = False) -> None:
        super().__init__(message)
        self.reason: Reason = reason
        self.waiting = waiting


# ─── text ────────────────────────────────────────────────────────────────────

_UNSAFE_CATEGORIES = frozenset({"Cc", "Cf", "Cs", "Zl", "Zp"})


def _clean(text: str) -> str:
    """`text`, refused when it holds a control, format, line or paragraph
    separator, or surrogate character."""
    if any(unicodedata.category(ch) in _UNSAFE_CATEGORIES for ch in text):
        raise ValueError("it holds a control or formatting character")
    return text


_CHARACTER = re.compile(r"[^/\\]{1,64}/[^/\\]{1,64}")


def _character(text: str) -> str:
    _clean(text)
    if not _CHARACTER.fullmatch(text) or any(p in (".", "..") for p in text.split("/")):
        raise ValueError("a character is <realm folder>/<character folder>")
    return text


def _game_path(text: str) -> str:
    """A path relative to the game version folder that stays inside it."""
    _clean(text)
    if text.startswith("/") or "\\" in text or ":" in text:
        raise ValueError("a path is relative to the game version folder")
    if any(part in ("", ".", "..") for part in text.split("/")):
        raise ValueError("a path stays inside the game version folder")
    return text


def _sv_file(text: str) -> str:
    """An addon's or a SavedVariables file's name: never a path."""
    _clean(text)
    if any(ch in text for ch in "/\\:") or text.startswith(("-", ".")):
        raise ValueError("a SavedVariables file is named, never a path")
    return text


CREW_VARIABLES: Final[tuple[str, ...]] = (*names.CREW_VARIABLES, "SpyDB", "SpyPerCharDB")
"""The SavedVariables that hold other players (the crew book, ADR-0036; the
lab-addon's tooltip records, both under the addon's new and old names;
Spy's players and notes): never in a result.
They go to the site only under the `crew` scope, never as a read request."""
CREW_FILES: Final[tuple[str, ...]] = ("spy", "spy.lua")
"""SavedVariables files that are nothing but other players (Spy's), by name
folded to lower case; a request for one is refused."""
_CREW_IN_TEXT = re.compile("|".join(re.escape(v) for v in CREW_VARIABLES), re.IGNORECASE)
_CREW_PATH = re.compile(r"^(?:" + "|".join(re.escape(v) for v in CREW_VARIABLES) + r")(?:[.\[]|$)")
# A crew variable named as a value's path anywhere in a text (`snap diff`'s
# lines, `  BattlehonedCrewDB.players["x"]: 1 -> 2`): the name, not inside a longer
# one, then `.`, `[`, `:` or `=`, or the end. Prose that names one in
# backquotes (the file map's notes) is not a value of it.
_CREW_REF = re.compile(
    r"(?<![A-Za-z0-9_])(?:"
    + "|".join(re.escape(v) for v in CREW_VARIABLES)
    + r")(?:[.\[]|\s*[:=]|$)"
)


def _no_crew_file(text: str) -> str:
    if text.lower() in CREW_FILES:
        raise ValueError("that file holds other players")
    return text


def _no_crew_path(text: str) -> str:
    if _CREW_IN_TEXT.search(text):
        raise ValueError("that value holds other players")
    return text


def _words(text: str) -> str:
    _clean(text)
    if not text.strip():
        raise ValueError("it is empty")
    return text


def _share(text: str) -> str:
    if not re.fullmatch(r"[\x20-\x7e\n]+", text):
        raise ValueError("a share string is printable ASCII")
    return text


_FLAVOR_PATTERN = r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$"
_SNAP_PATTERN = r"^([0-9]{8}T[0-9]{6}\.[0-9]{6}Z-[0-9a-f]{8}|latest|latest-user)$"
_TALENTS_PATTERN = r"^[A-Za-z0-9+/=._:-]{1,512}$"

Flavor = Annotated[StrictStr, Field(pattern=_FLAVOR_PATTERN)]
Character = Annotated[StrictStr, Field(min_length=3, max_length=129), AfterValidator(_character)]
GamePath = Annotated[StrictStr, Field(min_length=1, max_length=512), AfterValidator(_game_path)]
SvFile = Annotated[
    StrictStr,
    Field(min_length=1, max_length=132),
    AfterValidator(_sv_file),
    AfterValidator(_no_crew_file),
]
SvPath = Annotated[
    StrictStr,
    Field(min_length=1, max_length=512),
    AfterValidator(_words),
    AfterValidator(_no_crew_path),
]
LookupText = Annotated[StrictStr, Field(min_length=1, max_length=100), AfterValidator(_words)]
ShareText = Annotated[
    StrictStr, Field(min_length=8, max_length=MAX_SHARE_CHARS), AfterValidator(_share)
]
TalentText = Annotated[StrictStr, Field(pattern=_TALENTS_PATTERN)]
SnapRef = Annotated[StrictStr, Field(pattern=_SNAP_PATTERN)]


# ─── each command's arguments ────────────────────────────────────────────────


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class TreeArgs(_Model):
    """`tree`: a game version folder, or one path under it; `explain` adds
    each path's file-map entry."""

    flavor: Flavor | None
    path: GamePath | None
    explain: StrictBool


class ExplainArgs(_Model):
    """`explain`: what one path of a game version folder is."""

    flavor: Flavor | None
    path: GamePath


class SvDumpArgs(_Model):
    """`sv dump`: one SavedVariables file's values, by the addon's or the
    file's name (the account's, or `character`'s), or one value of it."""

    flavor: Flavor | None
    character: Character | None
    file: SvFile
    path: SvPath | None


class CvarListArgs(_Model):
    """`cvar list`: every setting of one config file: the game's, the
    account's, or `character`'s (named exactly when `scope` is `character`)."""

    flavor: Flavor | None
    scope: Literal["global", "account", "character"]
    character: Character | None

    @model_validator(mode="after")
    def _character_with_its_scope(self) -> CvarListArgs:
        if (self.scope == "character") != (self.character is not None):
            raise ValueError("a character is named with the character scope only")
        return self


class BindsListArgs(_Model):
    """`binds list`: the account's key bindings, or `character`'s."""

    flavor: Flavor | None
    character: Character | None


class MacrosListArgs(_Model):
    """`macros list`: the account's macros, or `character`'s."""

    flavor: Flavor | None
    character: Character | None


class LookupArgs(_Model):
    """`lookup`: items, NPCs, quests or objects by name, in the tables
    already cached here (nothing is downloaded)."""

    flavor: Flavor | None
    text: LookupText
    kind: Literal["item", "npc", "quest", "object"] | None
    limit: Annotated[StrictInt, Field(ge=1, le=50)]


class ShareShowArgs(_Model):
    """`share show`: what a pasted share string is and the values it holds."""

    text: ShareText


class ShareDiffArgs(_Model):
    """`share diff`: two share strings compared, or (with `config`) one
    GRIP-EMS CVar profile compared with the game version's Config.wtf."""

    flavor: Flavor | None
    texts: list[ShareText] = Field(min_length=1, max_length=2)
    config: StrictBool

    @model_validator(mode="after")
    def _one_or_two(self) -> ShareDiffArgs:
        if len(self.texts) != (1 if self.config else 2):
            raise ValueError("two strings, or one with config")
        return self


class TalentsDecodeArgs(_Model):
    """`talents decode`: a talent loadout string's header (its version and
    specialization), read with no game table."""

    text: TalentText


class SnapShowArgs(_Model):
    """`snap show`: one snapshot and every path in it."""

    id: SnapRef


class SnapDiffArgs(_Model):
    """`snap diff`: what changed from snapshot `a` to snapshot `b`."""

    a: SnapRef
    b: SnapRef


RequestArgs = (
    TreeArgs
    | ExplainArgs
    | SvDumpArgs
    | CvarListArgs
    | BindsListArgs
    | MacrosListArgs
    | LookupArgs
    | ShareShowArgs
    | ShareDiffArgs
    | TalentsDecodeArgs
    | SnapShowArgs
    | SnapDiffArgs
)

_ARGS_OF: Final[dict[str, type[_Model]]] = {
    "tree": TreeArgs,
    "explain": ExplainArgs,
    "sv dump": SvDumpArgs,
    "cvar list": CvarListArgs,
    "binds list": BindsListArgs,
    "macros list": MacrosListArgs,
    "lookup": LookupArgs,
    "share show": ShareShowArgs,
    "share diff": ShareDiffArgs,
    "talents decode": TalentsDecodeArgs,
    "snap show": SnapShowArgs,
    "snap diff": SnapDiffArgs,
}


def args_model(command: str) -> type[BaseModel]:
    """The arguments model of an allowlisted command."""
    return _ARGS_OF[command]


# ─── a request ───────────────────────────────────────────────────────────────


class Request(_Model):
    """One pending read request, as `requests_pending` returns it, checked."""

    id: str
    command: RequestCommand
    created_at: datetime
    expires_at: datetime
    args: RequestArgs


_STAMP = TypeAdapter(datetime)
_FIELDS: Final = frozenset(
    name for model in _ARGS_OF.values() for name in model.model_fields
) | frozenset({"args"})


def request_id_of(raw: object) -> str | None:
    """The request's id when `raw` carries a well-formed one (a UUID), so even
    a request battlehoned refuses can be answered as refused; None otherwise."""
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
        raise RequestError(f"its {key.replace('_', ' ')} is not a time") from None
    if when.tzinfo is None:
        raise RequestError(f"its {key.replace('_', ' ')} has no time zone")
    return when.astimezone(UTC)


def parse_request(raw: object) -> Request:
    """One request from the site's answer, or `RequestError` saying why not
    (its text is never quoted). A request nested deeper than battlehoned walks is
    refused as malformed, never a crash."""
    try:
        return _parse_request(raw)
    except RecursionError:
        raise RequestError("its arguments are nested too deeply") from None


def _parse_request(raw: object) -> Request:
    request_id = request_id_of(raw)
    if request_id is None or not isinstance(raw, dict):
        raise RequestError("it has no request id battlehoned reads")
    if set(raw) - {"id", "schema_version", "command", "args", "created_at", "expires_at"}:
        raise RequestError("it carries fields battlehoned does not read")
    version = raw.get("schema_version")
    if type(version) is not int or version != SCHEMA_VERSION:
        raise RequestError(
            f"it is not a version {SCHEMA_VERSION} request; a newer battlehoned may answer it",
            waiting=True,
        )
    command = raw.get("command")
    if not isinstance(command, str) or command not in _ARGS_OF:
        raise RequestError("it asks for a command this battlehoned does not answer", waiting=True)
    created = _stamp(raw, "created_at")
    expires = _stamp(raw, "expires_at")
    if expires <= created or expires - created > LIFETIME:
        raise RequestError("its expiry is not within 24 hours of when it was queued")
    if created > datetime.now(UTC) + SKEW:
        raise RequestError(
            "it says it was queued in the future, by this computer's clock; this computer's "
            "clock may be wrong",
            waiting=True,
        )
    args = raw.get("args")
    if not isinstance(args, dict) or syncpacket.body_bytes(args) > MAX_ARGS_BYTES:
        raise RequestError(f"its {command} arguments are not ones battlehoned takes")
    try:
        checked = _ARGS_OF[command].model_validate(args)
    except ValidationError as exc:
        where = sorted(
            {
                ".".join(
                    str(p) if isinstance(p, int) or p in _FIELDS else "<key>" for p in e["loc"]
                )
                or "args"
                for e in exc.errors(include_input=False)
            }
        )
        raise RequestError(
            f"its {command} arguments are not ones battlehoned takes (at {', '.join(where[:5])})"
        ) from None
    return Request.model_validate(
        {
            "id": request_id,
            "command": command,
            "created_at": created,
            "expires_at": expires,
            "args": checked,
        }
    )


def expired(request: Request, now: datetime | None = None) -> bool:
    """Whether the request is over by this computer's clock: at its expiry,
    or 24 hours after it was queued, whichever is first."""
    end = min(request.expires_at, request.created_at + LIFETIME)
    return (now or datetime.now(UTC)) >= end


# ─── what runs ───────────────────────────────────────────────────────────────


@dataclasses.dataclass(frozen=True)
class Opted:
    """A character opted into the `reports` scope on this computer: its game
    version folder, account folder and `<realm folder>/<character folder>`."""

    flavor: str
    account: str
    character: str


@dataclasses.dataclass(frozen=True)
class Invocation:
    """What answering a request runs: `battlehoned <argv>` in the run folder, with
    each of `files` (a name in that folder, and its text) written there
    first; and the account folder it reads, when it reads one."""

    argv: tuple[str, ...]
    files: tuple[tuple[str, str], ...] = ()
    account: str | None = None


_NOT_OPTED = (
    "no character opted into reports on this computer is in that game version folder, or "
    "is that character"
)


def _flavor(given: str | None, opted: Sequence[Opted]) -> str:
    flavors = sorted({o.flavor for o in opted})
    if given is None:
        if len(flavors) == 1:
            return flavors[0]
        raise RequestError(
            "it names no game version folder, and characters of more than one are opted in"
        )
    if given not in flavors:
        raise RequestError(_NOT_OPTED, reason="not_opted_in")
    return given


def _account(flavor: str, character: str | None, opted: Sequence[Opted]) -> str:
    rows = [o for o in opted if o.flavor == flavor]
    if character is not None:
        accounts = sorted({o.account for o in rows if o.character == character})
        if not accounts:
            raise RequestError(_NOT_OPTED, reason="not_opted_in")
    else:
        accounts = sorted({o.account for o in rows})
    if len(accounts) != 1:
        raise RequestError(
            "characters of more than one account are opted in there; name a character"
        )
    return accounts[0]


def invocation(request: Request, opted: Sequence[Opted], install_root: Path) -> Invocation:
    """The command line that answers `request` for the install at
    `install_root`, as one argv list: the command's words, each value joined
    to its option or after `--`, `--json`; a share string goes in a file of
    the run folder (`--file=NAME`, relative to it). The game version folder,
    account and character are those of `opted`, the characters opted into
    reports here; a request that names another, or none when it must, is
    `RequestError`."""
    if not opted:
        raise RequestError(
            "no character on this computer is opted into reports", reason="not_opted_in"
        )
    args = request.args
    root = f"--root={install_root}"
    words = request.command.split()

    def at(flavor: str | None) -> list[str]:
        return [root, f"--flavor={_flavor(flavor, opted)}"]

    def who(flavor: str | None, character: str | None) -> tuple[list[str], str]:
        folder = _flavor(flavor, opted)
        account = _account(folder, character, opted)
        out = [f"--account={account}"]
        if character is not None:
            out.append(f"--character={character}")
        return [*out, root, f"--flavor={folder}"], account

    if isinstance(args, TreeArgs):
        argv = [*words, *at(args.flavor), *(["--explain"] if args.explain else []), "--json"]
        if args.path is not None:
            argv += ["--", args.path]
        return Invocation(tuple(argv))
    if isinstance(args, ExplainArgs):
        return Invocation((*words, *at(args.flavor), "--json", "--", args.path))
    if isinstance(args, SvDumpArgs):
        options, account = who(args.flavor, args.character)
        argv = [*words, "--install-only", *options]
        if args.path is not None:
            argv.append(f"--path={args.path}")
        return Invocation((*argv, "--json", "--", args.file), account=account)
    if isinstance(args, CvarListArgs):
        if args.scope == "global":
            folder = _flavor(args.flavor, opted)
            return Invocation((*words, "--scope=global", root, f"--flavor={folder}", "--json"))
        options, account = who(args.flavor, args.character)
        return Invocation((*words, f"--scope={args.scope}", *options, "--json"), account=account)
    if isinstance(args, BindsListArgs | MacrosListArgs):
        options, account = who(args.flavor, args.character)
        return Invocation((*words, *options, "--json"), account=account)
    if isinstance(args, LookupArgs):
        # Never --fetch: only the tables already cached are read.
        kind = [f"--kind={args.kind}"] if args.kind is not None else []
        return Invocation(
            (*words, *at(args.flavor), *kind, f"--limit={args.limit}", "--json", "--", args.text)
        )
    if isinstance(args, ShareShowArgs):
        return Invocation(
            (*words, "--file=share-1.txt", "--json"), files=(("share-1.txt", args.text),)
        )
    if isinstance(args, ShareDiffArgs):
        files = tuple((f"share-{n}.txt", text) for n, text in enumerate(args.texts, 1))
        argv = [*words, *(f"--file={name}" for name, _ in files)]
        if args.config:
            argv += ["--config", *at(args.flavor)]
        return Invocation((*argv, "--json"), files=files)
    if isinstance(args, TalentsDecodeArgs):
        # Never --tree or --build: the header is read with no game table.
        return Invocation((*words, "--json", "--", args.text))
    if isinstance(args, SnapShowArgs):
        return Invocation((*words, "--json", "--", args.id))
    assert isinstance(args, SnapDiffArgs)
    return Invocation((*words, "--json", "--", args.a, args.b))


# ─── the result ──────────────────────────────────────────────────────────────


def _account_pattern(others: Collection[str]) -> re.Pattern[str] | None:
    names = sorted({o for o in others if o}, key=len, reverse=True)
    if not names:
        return None
    alt = "|".join(re.escape(n) for n in names)
    return re.compile(r"(?:^|[/\\])WTF[/\\]+Account[/\\]+(?:" + alt + r")(?:[/\\]|$)", re.I)


def _names(value: Any, pattern: re.Pattern[str]) -> bool:
    if isinstance(value, str):
        return pattern.search(value) is not None
    if isinstance(value, list):
        return any(_names(v, pattern) for v in value)
    if isinstance(value, dict):
        return any(_names(k, pattern) or _names(v, pattern) for k, v in value.items())
    return False


def _entry_names(value: Any, pattern: re.Pattern[str]) -> bool:
    """Whether a list entry is a path of another account: a string, or an
    object whose `path` is one."""
    if isinstance(value, str):
        return pattern.search(value) is not None
    if isinstance(value, dict):
        path = value.get("path")
        return isinstance(path, str) and pattern.search(path) is not None
    return False


def _without(value: Any, pattern: re.Pattern[str], dropped: list[int]) -> Any:
    if isinstance(value, list):
        kept = []
        for v in value:
            if _entry_names(v, pattern):
                dropped.append(1)
                continue
            kept.append(_without(v, pattern, dropped))
        return kept
    if isinstance(value, dict):
        return {k: _without(v, pattern, dropped) for k, v in value.items()}
    return value


def _crew_rows(values: list[Any]) -> set[int]:
    """The ids of `sv dump` rows under a crew variable: each such variable's
    row and every row whose chain of parents reaches one."""
    parent: dict[int, int | None] = {}
    crew: set[int] = set()
    for row in values:
        if not isinstance(row, dict) or not isinstance(row.get("id"), int):
            continue
        up = row.get("parent")
        parent[row["id"]] = up if isinstance(up, int) else None
        name = row.get("name")
        if up is None and isinstance(name, str) and _CREW_PATH.match(name):
            crew.add(row["id"])
    out = set(crew)
    for row_id in parent:
        seen: set[int] = set()
        at: int | None = row_id
        while at is not None and at not in seen:
            if at in crew:
                out.add(row_id)
                break
            seen.add(at)
            at = parent.get(at)
    return out


def _without_crew(value: Any) -> Any:
    """`value` with every crew variable taken out: `sv dump` rows under one,
    list entries whose `path` is one of its values (`snap diff`'s Lua
    changes, and the lines of its `plan_lines` that name one), and object
    keys that name one."""
    if isinstance(value, list):
        return [
            _without_crew(v)
            for v in value
            if not (
                isinstance(v, dict)
                and isinstance(v.get("path"), str)
                and _CREW_PATH.match(v["path"])
            )
        ]
    if isinstance(value, dict):
        out = {k: _without_crew(v) for k, v in value.items() if not _CREW_PATH.match(str(k))}
        lines = out.get("plan_lines")
        if isinstance(lines, list):
            out["plan_lines"] = [
                line for line in lines if not (isinstance(line, str) and _CREW_REF.search(line))
            ]
        rows = out.get("values")
        if isinstance(rows, list):
            gone = _crew_rows(rows)
            if gone:
                out["values"] = [
                    r for r in rows if not (isinstance(r, dict) and r.get("id") in gone)
                ]
        return out
    return value


def _names_crew(value: Any) -> bool:
    if isinstance(value, str):
        return _CREW_REF.search(value) is not None
    if isinstance(value, list):
        return any(_names_crew(v) for v in value)
    if isinstance(value, dict):
        return any(_names_crew(k) or _names_crew(v) for k, v in value.items())
    return False


def clean_result(
    body: Any,
    *,
    install_root: Path,
    accounts: Sequence[str],
    other_accounts: Collection[str],
    other_roots: Sequence[Path] = (),
) -> dict[str, Any]:
    """The report `body` as the site may be sent it, or `RequestError`.

    0. Other players are taken out (`CREW_VARIABLES`: the crew book, the
       lab-addon's tooltip records, Spy's players): `sv dump` rows under
       such a variable, `snap diff` changes to one, keys that name one. A
       report that still names one is refused (`withheld`).
    1. Entries of a listing that are another account's (`other_accounts`:
       folders under `WTF/Account/` no character opted in here belongs to)
       are left out: a string, or an object whose `path` is one. When any is,
       `plan_lines` (`snap diff`'s text, which names files and then their
       keys) is emptied too. A report that still names one is refused
       (`other_account`).
    2. `syncpacket.clean_body`: identifiers replaced, paths rewritten (the
       run folder among `other_roots`).
    3. A report that still holds an identifier or a path is refused
       (`withheld`), one over `MAX_RESULT_BYTES` too (`too_large`)."""
    if not isinstance(body, dict):
        raise RequestError("the command printed no report", reason="failed")
    # Other players never leave in a read (ADR-0036; ADR-0050 decision 6).
    body = _without_crew(body)
    if _names_crew(body):
        raise RequestError("the report holds other players' records", reason="withheld")
    pattern = _account_pattern(set(other_accounts) - set(accounts))
    held: dict[str, Any] = body
    if pattern is not None:
        dropped: list[int] = []
        held = _without(body, pattern, dropped)
        if dropped and isinstance(held.get("plan_lines"), list):
            held = {**held, "plan_lines": []}
        if _names(held, pattern):
            raise RequestError("the report names another account's folder", reason="other_account")
    clean = syncpacket.clean_body(
        held, install_root=install_root, accounts=accounts, other_roots=other_roots
    )
    if not isinstance(clean, dict):
        raise RequestError("the command printed no report", reason="failed")
    problem = syncpacket.body_problem(clean)
    if problem is not None:
        raise RequestError(f"the cleaned report still holds {problem}", reason="withheld")
    if syncpacket.body_bytes(clean) > MAX_RESULT_BYTES:
        raise RequestError(f"the report is over {MAX_RESULT_BYTES // 1024} KiB", reason="too_large")
    return clean

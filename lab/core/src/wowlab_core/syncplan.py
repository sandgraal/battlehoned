"""The plans the site queues for this computer: "Apply on my PC" (M26-16).

ADR-0050 decision 9 and its amendment of 2026-12-14 ("Pull plans, keep
assets"). A signed-in player presses **Apply on my PC** on the site, which
queues a plan in their own account (`web/supabase/migrations/*_plans.sql`).
`wowlab sync apply` fetches the pending plans with an outgoing request
(`sync.pending_plans`), and each one is applied only after the player says
yes on this computer, with the game closed, through the local tool's own
apply path and so through `guard`, with a snapshot first and `wowlab undo`.

A plan is a typed description of a change, never a file's bytes. Three
kinds, each the input of one existing apply path:

- `proposal`: key bindings and macros, `{character, changes}`, the changes of
  a `wowlab_core.proposal` document (`bind`, `unbind`, `macro set`, `macro
  add`, `macro remove`); applied as `binds coach --apply` does.
- `addons`: one addon's state for one character, `{character, addon,
  state}`; applied as `addons enable|disable` does.
- `profile`: a saved profile to put back, `{profile}`; applied as `profile
  apply` does.

Everything in a plan is the site's text, so it is data: this module refuses
a plan whose shape or text it does not take (a control, format or separator
character anywhere but a line feed in a macro body), and the CLI prints what
it shows through its terminal escaping. The local checks of each apply path
decide the rest, against the character's own data. Nothing here touches the
network or an install.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Final, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StrictStr,
    TypeAdapter,
    ValidationError,
)

from wowlab_core.errors import WowlabError

__all__ = [
    "LIFETIME",
    "MAX_CHANGES",
    "MAX_PLANS",
    "SCHEMA_VERSION",
    "SKEW",
    "AddonsPlan",
    "BindChange",
    "MacroAddChange",
    "MacroRemoveChange",
    "MacroSetChange",
    "Plan",
    "PlanBody",
    "PlanChange",
    "PlanError",
    "ProfilePlan",
    "ProposalPlan",
    "UnbindChange",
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


class PlanError(WowlabError, ValueError):
    """A plan wowlab does not take: its words name what is wrong, never the
    plan's text. `waiting` is True when the refusal depends on this computer
    rather than the plan (its clock, or a wowlab too old for the plan's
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


PlanBody = ProposalPlan | AddonsPlan | ProfilePlan

_BODY_OF: Final[dict[str, type[_Model]]] = {
    "proposal": ProposalPlan,
    "addons": AddonsPlan,
    "profile": ProfilePlan,
}


class Plan(_Model):
    """One pending plan, as `plans_pending` returns it, checked."""

    id: str
    kind: Literal["proposal", "addons", "profile"]
    created_at: datetime
    expires_at: datetime
    body: PlanBody


_STAMP = TypeAdapter(datetime)


def plan_id_of(raw: object) -> str | None:
    """The plan's id when `raw` carries a well-formed one (a UUID), so even a
    plan wowlab refuses can be marked declined; None otherwise."""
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


def parse_plan(raw: object) -> Plan:
    """One plan from the site's answer, or `PlanError` saying why not (a
    malformed plan is refused whole; its text is never quoted)."""
    plan_id = plan_id_of(raw)
    if plan_id is None or not isinstance(raw, dict):
        raise PlanError("it has no plan id wowlab reads")
    extra = set(raw) - {"id", "schema_version", "kind", "body", "created_at", "expires_at"}
    if extra:
        raise PlanError("it carries fields wowlab does not read")
    version = raw.get("schema_version")
    if type(version) is not int or version != SCHEMA_VERSION:
        raise PlanError(
            f"it is not a version {SCHEMA_VERSION} plan; update wowlab to read newer plans",
            waiting=True,
        )
    kind = raw.get("kind")
    if not isinstance(kind, str) or kind not in _BODY_OF:
        raise PlanError("its kind is not one this wowlab applies; a newer wowlab may", waiting=True)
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
        body = _BODY_OF[kind].model_validate(raw.get("body"))
    except ValidationError as exc:
        where = sorted({".".join(str(p) for p in e["loc"]) or "body" for e in exc.errors()})
        raise PlanError(
            f"its {kind} change is not one wowlab takes (at {', '.join(where[:5])})"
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
    """The plan as the proposal document `wowlab_core.proposal` reads: the
    character folder, then one `[[change]]` table per change, in order."""
    lines = [
        "# A plan queued on the site (Apply on my PC), as a wowlab proposal.",
        f"character = {_toml_string(character_folder(body.character))}",
    ]
    for change in body.changes:
        lines += ["", "[[change]]"]
        for field, value in change.model_dump().items():
            lines.append(f"{field} = {_toml_string(str(value))}")
    return ("\n".join(lines) + "\n").encode("utf-8")


def summary(plan: Plan) -> str:
    """What the plan changes, in one line of wowlab's words with the plan's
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
    return f"put back the saved profile {body.profile}"

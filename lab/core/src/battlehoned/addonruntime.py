"""addonruntime: addon errors and resource use, as the lab-addon kept them (M25-23).

The lab-addon (ADR-0047) keeps, in each character's `Battlehoned.lua`, the Lua
errors the client's error handler saw (`errors`) and, when the player turned
it on, per-addon memory and CPU samples (`resources`). `labaddon` reads each
file into its models; this module puts the characters together:

- `errors_of` groups every kept error by the addon it names, the same error
  (message and stack) on several characters counted once with every
  character named, and takes the file and line inside the addon from the
  message, else from the first stack line that names one.
- `usage_of` takes the newest samples any character holds and ranks the
  addons by memory at the last sample, with the peak, and CPU time per
  minute over the samples when `scriptProfile` was on.

Nothing here reads a file or writes anything: `survey` (labaddon) has read
the files read-only (L1), and the text is kept as the client gave it.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass, field
from typing import Literal

from pydantic import BaseModel, ConfigDict

from battlehoned import labaddon

__all__ = [
    "ErrorGroup",
    "ErrorsSummary",
    "HeavyAddon",
    "KeptError",
    "RecordState",
    "UsageSummary",
    "errors_of",
    "place_of",
    "usage_of",
]

# `Interface/AddOns/<folder>/<file>:<line>:`, either slash, as Lua names a
# chunk; a long path is cut at its start (`...ce/AddOns/...`), which leaves
# the folder. The file is the path inside the addon folder.
_PLACE = re.compile(r"[Aa][Dd][Dd][Oo][Nn][Ss][/\\]([^/\\:\s]+)[/\\]([^:\n]{1,256}?):(\d{1,9})\b")
NO_ADDON = ""
# The game's own interface ships as addon folders named so.
INTERFACE_PREFIX = "Blizzard_"


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


def place_of(text: str | None) -> tuple[str, str, int] | None:
    """The addon folder, the file inside it and the line the first
    `AddOns/<folder>/<file>:<line>` in `text` names, or None."""
    if not text:
        return None
    match = _PLACE.search(text)
    if match is None:
        return None
    folder = match.group(1)[: labaddon.ADDON_FOLDER_LIMIT]
    return folder, match.group(2).replace("\\", "/"), int(match.group(3))


class KeptError(_Model):
    """One distinct error: the message and stack as kept, where it was
    raised (`file` inside the addon folder and `line`, when the message or
    stack names one), how many times it was seen on every character
    together, `time()` first and last seen, and the characters
    (`<realm or digits folder>/<character folder>`) whose file holds it."""

    message: str
    stack: str | None
    file: str | None
    line: int | None
    count: int
    first_seen: int | None
    last_seen: int | None
    clipped: bool
    characters: list[str]


class ErrorGroup(_Model):
    """The errors one addon raised (`addon`; "" when no folder is named in
    the message or stack), the most seen first, and their count together.
    `interface`: the folder is one of the game's own interface addons
    (`Blizzard_*`)."""

    addon: str
    count: int
    errors: list[KeptError]
    interface: bool = False


class RecordState(_Model):
    """What one character's record says about the switch: `state` is
    `kept` (the record is there), `off` (switched off with /battlehoned skip),
    `absent` (another reason) or `none` (a lab-addon from before M25-23);
    `handler` and `paused` as the record holds them."""

    character: str
    state: Literal["kept", "off", "absent", "none"]
    handler: str | None = None
    paused: bool = False
    seen: int = 0
    dropped: int = 0
    missed: int = 0
    secret: int = 0


class ErrorsSummary(_Model):
    groups: list[ErrorGroup]
    records: list[RecordState]
    files_read: int
    files_not_read: int


def _readable(files: Iterable[labaddon.CharacterFile]) -> tuple[list[labaddon.CharacterFile], int]:
    kept, not_read = [], 0
    for f in files:
        if f.record is not None:
            kept.append(f)
        elif f.error is not None:
            not_read += 1
    return kept, not_read


@dataclass
class _Merged:
    error: labaddon.AddonError
    count: int
    first: int | None
    last: int | None
    clipped: bool
    characters: list[str] = field(default_factory=list)


def _least(a: int | None, b: int | None) -> int | None:
    values = [v for v in (a, b) if v is not None]
    return min(values) if values else None


def _most(a: int | None, b: int | None) -> int | None:
    values = [v for v in (a, b) if v is not None]
    return max(values) if values else None


def _state(who: str, section: object) -> RecordState:
    if section is None:
        return RecordState(character=who, state="none")
    if isinstance(section, labaddon.AbsentSection):
        off = section.absent == labaddon.SWITCHED_OFF
        return RecordState(character=who, state="off" if off else "absent")
    assert isinstance(section, labaddon.Errors)
    return RecordState(
        character=who,
        state="kept",
        handler=section.handler,
        paused=bool(section.paused),
        seen=section.seen or 0,
        dropped=section.dropped or 0,
        missed=section.missed or 0,
        secret=section.secret or 0,
    )


def errors_of(files: Iterable[labaddon.CharacterFile]) -> ErrorsSummary:
    """Every error the characters' records keep, grouped per addon."""
    readable, not_read = _readable(files)
    records: list[RecordState] = []
    merged: dict[tuple[str, str], _Merged] = {}
    for f in readable:
        section = getattr(f.record, "errors", None)
        who = f.character
        records.append(_state(who, section))
        if not isinstance(section, labaddon.Errors):
            continue
        for error in section.list_:
            key = (error.message, error.stack or "")
            held = merged.get(key)
            if held is None:
                merged[key] = _Merged(
                    error,
                    error.count,
                    error.first_seen,
                    error.last_seen,
                    bool(error.clipped),
                    [who],
                )
                continue
            held.count += error.count
            held.first = _least(held.first, error.first_seen)
            held.last = _most(held.last, error.last_seen)
            held.clipped = held.clipped or bool(error.clipped)
            if who not in held.characters:
                held.characters.append(who)
    groups: dict[str, list[KeptError]] = {}
    for held in merged.values():
        error = held.error
        where = place_of(error.message) or place_of(error.stack)
        addon = error.addon or (where[0] if where else NO_ADDON)
        groups.setdefault(addon, []).append(
            KeptError(
                message=error.message,
                stack=error.stack,
                file=where[1] if where else None,
                line=where[2] if where else None,
                count=held.count,
                first_seen=held.first,
                last_seen=held.last,
                clipped=held.clipped,
                characters=held.characters,
            )
        )
    out = [
        ErrorGroup(
            addon=addon,
            interface=addon.startswith(INTERFACE_PREFIX),
            count=sum(e.count for e in errors),
            errors=sorted(errors, key=lambda e: (-e.count, -(e.last_seen or 0))),
        )
        for addon, errors in groups.items()
    ]
    out.sort(key=lambda g: (-g.count, g.addon == NO_ADDON, g.addon.casefold()))
    return ErrorsSummary(
        groups=out, records=records, files_read=len(readable), files_not_read=not_read
    )


class HeavyAddon(_Model):
    """One addon in the newest samples: memory at the last sample and at
    its peak (KiB), and, where `scriptProfile` was on, CPU time per minute
    over its samples (milliseconds; None with fewer than two samples) and
    in all since the UI loaded."""

    name: str
    kib: int
    peak_kib: int
    samples: int
    cpu_ms: int | None
    cpu_ms_per_minute: float | None


class UsageSummary(_Model):
    """The newest samples any character's record holds (`character`), or
    none: whether any record has the switch on (`on`), whether CPU was
    sampled (`cpu`: "on", "off", or None when not known; `cpu_absent`, why
    not when it was on), the first and last sample time, and the addons ranked
    by memory at the last sample."""

    character: str | None
    on: bool
    cpu: Literal["on", "off"] | None
    cpu_absent: str | None
    first_at: int | None
    last_at: int | None
    samples: int
    dormant: str | None
    addons: list[HeavyAddon]
    files_read: int
    files_not_read: int


def usage_of(files: Iterable[labaddon.CharacterFile]) -> UsageSummary:
    """The newest resource samples among the characters, ranked."""
    readable, not_read = _readable(files)
    best: tuple[int, str, labaddon.Resources] | None = None
    any_on = False
    for f in readable:
        section = getattr(f.record, "resources", None)
        if not isinstance(section, labaddon.Resources):
            continue
        any_on = any_on or section.on
        times = section.sampled_at or []
        last = times[-1] if times else -1
        if times and (best is None or last > best[0]):
            best = (last, f.character, section)
    if best is None:
        return UsageSummary(
            character=None,
            on=any_on,
            cpu=None,
            cpu_absent=None,
            first_at=None,
            last_at=None,
            samples=0,
            dormant=None,
            addons=[],
            files_read=len(readable),
            files_not_read=not_read,
        )
    _, who, section = best
    times = section.sampled_at or []
    rows: list[HeavyAddon] = []
    for row in section.addons or []:
        if not row.kib:
            continue
        per_minute = None
        cpu_total = None
        if row.cpu_ms:
            cpu_total = row.cpu_ms[-1]
            span_times = times[-len(row.cpu_ms) :]
            if len(row.cpu_ms) >= 2 and span_times[-1] > span_times[0]:
                spent = max(0, row.cpu_ms[-1] - row.cpu_ms[0])
                per_minute = round(spent * 60 / (span_times[-1] - span_times[0]), 1)
        rows.append(
            HeavyAddon(
                name=row.name,
                kib=row.kib[-1],
                peak_kib=max(row.kib),
                samples=len(row.kib),
                cpu_ms=cpu_total,
                cpu_ms_per_minute=per_minute,
            )
        )
    rows.sort(key=lambda r: (-r.kib, r.name.casefold()))
    return UsageSummary(
        character=who,
        on=section.on,
        cpu=section.cpu,
        cpu_absent=section.cpu_absent,
        first_at=times[0],
        last_at=times[-1],
        samples=len(times),
        dormant=section.dormant,
        addons=rows,
        files_read=len(readable),
        files_not_read=not_read,
    )

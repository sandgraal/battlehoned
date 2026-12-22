"""deaths: what you did in the fight before each of your deaths, read from
the combat log (M28-14).

For each `UNIT_DIED` of your character, the fight that led to it: from your
first cast, failed cast, hit or hit taken after a pause longer than `gap`
seconds (or after your previous death, or a new log header) to the death.
In that fight, each spell you cast (`SPELL_CAST_SUCCESS`) and each one you
tried that did not go off (`SPELL_CAST_FAILED`, with the client's reasons as
written: "Can't do that while stunned"), the debuffs others put on you, and
the hit that killed you.

What the log cannot prove is not said: it writes no cooldown, no range and
no resource, so a spell you did not cast was "not used", never "available".
An item's use is written as its effect's spell, not as the item, so the
spells listed may be an item's (a Field Ration); which item it was is not
known. Who killed you is the last hit on you within `KILL_WINDOW_SECONDS`
of the death: its source's kind from the unit flags (a player, a player's
pet or guardian, a creature, the environment), the creature's id from its
GUID, and its spell. A creature's kind (beast, humanoid) is not in the log.
A unit with a `Player-` GUID is a player whatever its flags say (a
mind-controlled player can be flagged as a creature's). Without
`player_names`, a name is kept only for a creature known by the id in its
`Creature-`, `Vehicle-` or `Pet-` GUID; a player's name, or their pet's, is
kept only when `player_names` is True:
`log practice --character` (what `battlehoned sync` sends) leaves it out, as it
leaves other players out of the units hit.

Pure and read-only (L1): the lines come from `combatlog.read_log`, one at a
time, and nothing is written anywhere. Nothing here names a flavor (L6).

**Who you are.** A unit whose flags say affiliation "mine", controller
"player" and type "player", as `practice.find_segments` reads them, or the
GUIDs given (`guids`).

**Bounds.** The newest `MAX_DEATHS` deaths are kept (`deaths_left_out`
counts the older ones), `MAX_DEATH_SPELLS` spells and `MAX_DEATH_DEBUFFS`
debuffs per death, `MAX_REASONS` failure reasons per spell, `MAX_TEXT`
characters of any name, reason or debuff, and the fights of at most
`MAX_PLAYERS` of your characters at once.
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from typing import Literal

from pydantic import BaseModel, ConfigDict

from battlehoned import combatlog, practice, worldpvp
from battlehoned.combatlog import Quoted, Record, Skipped, Unparsed

__all__ = [
    "DEATH_EVENTS",
    "KILL_WINDOW_SECONDS",
    "MAX_DEATHS",
    "MAX_DEATH_DEBUFFS",
    "MAX_DEATH_SPELLS",
    "MAX_PLAYERS",
    "MAX_REASONS",
    "MAX_TEXT",
    "Death",
    "DeathScan",
    "DeathSpell",
    "KillingHit",
    "SourceKind",
    "find_deaths",
]

MAX_DEATHS = 30
MAX_DEATH_SPELLS = 24
MAX_DEATH_DEBUFFS = 10
MAX_REASONS = 3
MAX_PLAYERS = 64
MAX_TEXT = 128
"""The most characters kept of any name, reason or debuff from the log."""
KILL_WINDOW_SECONDS = 5.0
"""The killing hit is the last hit on you at most this long before the death."""

_HEADER = "COMBAT_LOG_VERSION"
_DIED = "UNIT_DIED"
_CAST = "SPELL_CAST_SUCCESS"
_FAILED = "SPELL_CAST_FAILED"
_APPLIED = "SPELL_AURA_APPLIED"
_LANDED = "SWING_DAMAGE_LANDED"
_ENVIRONMENT = "ENVIRONMENTAL_DAMAGE"
_HITS = frozenset({*practice.DAMAGE_EVENTS, _LANDED, _ENVIRONMENT})
DEATH_EVENTS = frozenset({_HEADER, _DIED, _CAST, _FAILED, _APPLIED, *_HITS})
"""The events read (`events=` on `combatlog.read_log`)."""

_SOURCE, _SOURCE_NAME, _SOURCE_FLAGS = 0, 1, 2
_TARGET, _TARGET_FLAGS = 4, 6
_SPELL_ID, _SPELL_NAME = 8, 9
_AURA_TYPE = 11
_FAIL_REASON = 11
_BLOCK = practice.ADVANCED_FIELDS
_GUID = re.compile(r"[A-Za-z]+(?:-[0-9A-Fa-f]+)+|0{16}", re.ASCII)
_INT = re.compile(r"-?[0-9]{1,12}", re.ASCII)
_NUMBER = re.compile(r"[0-9]{1,10}", re.ASCII)
_HEX = re.compile(r"0x[0-9A-Fa-f]{1,8}", re.ASCII)
_WORD = re.compile(r"[A-Za-z][A-Za-z ]{0,31}", re.ASCII)

# Unit flags (the client's COMBATLOG_OBJECT_*): controller and type.
_CONTROL_NPC = 0x200
_TYPE_NPC = 0x800
_TYPE_PET = 0x1000
_TYPE_GUARDIAN = 0x2000

SourceKind = Literal["player", "pet", "npc", "environment", "unknown"]


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class DeathSpell(_Model):
    """One spell of yours in the fight before a death: how often it went
    off (`casts`), how often it was tried and did not (`failed`), and up to
    `MAX_REASONS` of the client's reasons for the failures, as written."""

    spell_id: int
    name: str
    casts: int = 0
    failed: int = 0
    reasons: tuple[str, ...] = ()


class KillingHit(_Model):
    """The last hit on you before a death (within `KILL_WINDOW_SECONDS`).

    `source`: who hit, by the unit flags: "player", "pet" (a player's pet or
    guardian), "npc" (a creature, or a creature's pet), "environment" (a
    fall, lava, drowning), or "unknown". `name` is a creature's name; a
    player's or their pet's only when the scan keeps player names. `npc_id`
    is the creature's id from its GUID. `spell_id` and `spell_name` are the
    hit's spell, both None for a melee swing (`melee`). `environment` is the
    kind the log names ("Falling"). `amount` is the hit's damage as
    written; `seconds_before` how long before the death it landed."""

    source: SourceKind
    name: str | None = None
    npc_id: int | None = None
    spell_id: int | None = None
    spell_name: str | None = None
    melee: bool = False
    environment: str | None = None
    amount: int | None = None
    seconds_before: float = 0.0


class Death(_Model):
    """One death of yours: its number in the log's deaths (from 1), whose
    it was (the GUID), its line (1-based) and time as written; the fight
    before it (`fight_start`, as written, and its length); your spells in
    that fight (`spells`, most cast first, `spells_left_out` past
    `MAX_DEATH_SPELLS`); the debuffs others put on you in it, by name, first
    applied first; and the killing hit, None when the log shows none."""

    index: int
    guid: str
    line: int
    at: str
    fight_start: str
    fight_seconds: float
    spells: tuple[DeathSpell, ...] = ()
    spells_left_out: int = 0
    debuffs: tuple[str, ...] = ()
    killing_hit: KillingHit | None = None


class DeathScan(_Model):
    """The deaths of a log (`find_deaths`), oldest first, and how many older
    ones were left out past `MAX_DEATHS`."""

    deaths: tuple[Death, ...] = ()
    deaths_left_out: int = 0


def _flags(value: object) -> int | None:
    if isinstance(value, str) and _HEX.fullmatch(value):
        return int(value, 16)
    return None


def _is_you(flags: int | None) -> bool:
    return (
        flags is not None
        and flags & combatlog.AFFILIATION_MASK == combatlog.AFFILIATION_MINE
        and flags & combatlog.CONTROL_MASK == combatlog.CONTROL_PLAYER
        and flags & combatlog.TYPE_MASK == combatlog.TYPE_PLAYER
    )


def _kind(flags: int | None) -> SourceKind:
    if flags is None:
        return "unknown"
    kind = flags & combatlog.TYPE_MASK
    if kind == combatlog.TYPE_PLAYER:
        return "player"
    if kind in (_TYPE_PET, _TYPE_GUARDIAN):
        return "npc" if flags & combatlog.CONTROL_MASK == _CONTROL_NPC else "pet"
    if kind == _TYPE_NPC:
        return "npc"
    return "unknown"


def _clip(text: str) -> str:
    """A log-derived string held to `MAX_TEXT` characters, so a hostile log
    cannot grow the report past the site's limit."""
    return text if len(text) <= MAX_TEXT else text[: MAX_TEXT - 1] + "\u2026"


def _npc_id(guid: object) -> int | None:
    """A creature's id from its GUID (`Creature-0-14-0-15-2408-…`: the sixth
    part), or None for any other unit."""
    if not isinstance(guid, str):
        return None
    parts = guid.split("-")
    if len(parts) < 7 or parts[0] not in ("Creature", "Vehicle", "Pet"):
        return None
    return int(parts[5]) if _NUMBER.fullmatch(parts[5]) and int(parts[5]) > 0 else None


def _spell(rec: Record) -> tuple[int, str] | None:
    f = rec.fields
    if len(f) <= _SPELL_NAME:
        return None
    sid, name = f[_SPELL_ID], f[_SPELL_NAME]
    if not isinstance(sid, str) or not _NUMBER.fullmatch(sid) or not isinstance(name, Quoted):
        return None
    return int(sid), _clip(name.text)


def _hit(rec: Record) -> tuple[int | None, str | None, int | None, str | None]:
    """A hit's spell id, spell name, amount and environment kind. A swing
    has no spell; an environmental hit names its kind after the advanced
    block (or after the target, with no block)."""
    f = rec.fields
    first = f[8] if len(f) > 8 else None
    block = isinstance(first, str) and _GUID.fullmatch(first) is not None
    if rec.event == _ENVIRONMENT:
        at = 8
        if block and len(f) > at + _BLOCK + 1:
            at += _BLOCK
        if len(f) <= at + 1:
            return None, None, None, None
        kind, amount = f[at], f[at + 1]
        return (
            None,
            None,
            int(amount) if isinstance(amount, str) and _INT.fullmatch(amount) else None,
            kind if isinstance(kind, str) and _WORD.fullmatch(kind) else None,
        )
    if rec.event.startswith("SWING_"):
        adv = 8
        at = adv + _BLOCK if block and len(f) > adv + _BLOCK else adv
        value = f[at] if len(f) > at else None
        return (
            None,
            None,
            int(value) if isinstance(value, str) and _INT.fullmatch(value) else None,
            None,
        )
    spell = _spell(rec)
    damage = practice.damage_amount(rec)
    return (spell[0] if spell else None, spell[1] if spell else None, damage, None)


class _Row:
    def __init__(self, name: str) -> None:
        self.name = name
        self.casts = 0
        self.failed = 0
        self.reasons: list[str] = []


class _Fight:
    def __init__(self, ts: str, t: float) -> None:
        self.start = ts
        self.t0 = self.t1 = t
        self.spells: dict[int, _Row] = {}
        self.debuffs: dict[str, None] = {}
        self.last_hit: tuple[float, KillingHit] | None = None  # (time, the hit)


def find_deaths(
    entries: Iterable[combatlog.Entry | Skipped],
    gap: float = practice.DEFAULT_GAP_SECONDS,
    guids: Iterable[str] | None = None,
    since: int | None = None,
    until: int | None = None,
    player_names: bool = True,
) -> DeathScan:
    """Your deaths in a log (`entries`: its lines in order, as
    `combatlog.read_log` yields them, with or without
    `events=DEATH_EVENTS`), each with the fight before it. `guids`: read
    these units' deaths instead of the player's own (found by the flags).
    `since`, `until`: only deaths inside this window, in whole seconds since
    the epoch as `worldpvp.seconds_of` reads a line's time, both ends
    included. `player_names`: False leaves out the name of a player, or of a
    player's pet, that killed you."""
    fixed = guids is not None
    mine: dict[str, str] = {g.upper(): g for g in guids or ()}
    fights: dict[str, _Fight] = {}
    # Your characters dead since their last death line: a cast they try
    # then fails because they are dead, and starts no fight. Anything that
    # shows them alive again ends it: a cast or a hit of theirs, or a hit or
    # a debuff on them from another unit (a resurrection is not read).
    dead: set[str] = set()
    done: list[Death] = []
    left_out = seen = 0

    def fight_of(who: str, ts: str, t: float) -> _Fight:
        cur = fights.get(who)
        if cur is None or t - cur.t1 > gap or t < cur.t1:
            if cur is None and len(fights) >= MAX_PLAYERS:
                fights.pop(next(iter(fights)))
            cur = fights[who] = _Fight(ts, t)
        cur.t1 = t
        return cur

    for line, entry in enumerate(entries, 1):
        if isinstance(entry, (Skipped, Unparsed)):
            continue
        rec = entry
        if rec.event == _HEADER:
            fights.clear()
            dead.clear()
            continue
        if rec.event not in DEATH_EVENTS:
            continue
        f = rec.fields
        if len(f) <= _TARGET_FLAGS:
            continue
        source, target = f[_SOURCE], f[_TARGET]
        src = source.upper() if isinstance(source, str) else ""
        tgt = target.upper() if isinstance(target, str) else ""
        if not fixed:
            for guid, flags in ((source, f[_SOURCE_FLAGS]), (target, f[_TARGET_FLAGS])):
                if (
                    isinstance(guid, str)
                    and guid.upper() not in mine
                    and _is_you(_flags(flags))
                    and len(mine) < MAX_PLAYERS
                ):
                    mine[guid.upper()] = guid
        by_you = src in mine
        on_you = tgt in mine
        if not by_you and not on_you:
            continue
        t = practice.moment(rec.timestamp)
        if t is None:
            continue
        event = rec.event
        if event == _DIED:
            if not on_you:
                continue
            cur = fights.pop(tgt, None)
            dead.add(tgt)
            when = worldpvp.seconds_of(rec.timestamp)
            if (since is not None or until is not None) and (
                when is None
                or (since is not None and when < since)
                or (until is not None and when > until)
            ):
                continue
            if cur is None or t - cur.t1 > gap:
                cur = _Fight(rec.timestamp, t)
            killing = None
            if cur.last_hit is not None and t - cur.last_hit[0] <= KILL_WINDOW_SECONDS:
                killing = cur.last_hit[1].model_copy(
                    update={"seconds_before": round(t - cur.last_hit[0], 3)}
                )
            ranked = sorted(
                cur.spells.items(), key=lambda kv: (-kv[1].casts, -kv[1].failed, kv[1].name)
            )
            spells = tuple(
                DeathSpell(
                    spell_id=sid,
                    name=row.name,
                    casts=row.casts,
                    failed=row.failed,
                    reasons=tuple(row.reasons),
                )
                for sid, row in ranked[:MAX_DEATH_SPELLS]
            )
            seen += 1
            if len(done) >= MAX_DEATHS:
                done.pop(0)
                left_out += 1
            done.append(
                Death(
                    index=seen,
                    guid=mine[tgt],
                    line=line,
                    at=rec.timestamp,
                    fight_start=cur.start,
                    fight_seconds=round(t - cur.t0, 3),
                    spells=spells,
                    spells_left_out=max(0, len(ranked) - MAX_DEATH_SPELLS),
                    debuffs=tuple(cur.debuffs),
                    killing_hit=killing,
                )
            )
            continue
        if event in (_CAST, _FAILED) and by_you:
            spell = _spell(rec)
            if spell is None or (event == _FAILED and src in dead):
                continue
            dead.discard(src)
            cur = fight_of(src, rec.timestamp, t)
            row = cur.spells.get(spell[0])
            if row is None:
                if len(cur.spells) >= MAX_DEATH_SPELLS * 4:
                    continue
                row = cur.spells[spell[0]] = _Row(spell[1])
            if event == _CAST:
                row.casts += 1
            else:
                row.failed += 1
                reason = f[_FAIL_REASON] if len(f) > _FAIL_REASON else None
                if (
                    isinstance(reason, Quoted)
                    and _clip(reason.text) not in row.reasons
                    and len(row.reasons) < MAX_REASONS
                ):
                    row.reasons.append(_clip(reason.text))
            continue
        if event == _APPLIED:
            if not on_you or by_you or src == tgt:
                continue
            aura = f[_AURA_TYPE] if len(f) > _AURA_TYPE else None
            spell = _spell(rec)
            if aura != "DEBUFF" or spell is None:
                continue
            dead.discard(tgt)
            cur = fight_of(tgt, rec.timestamp, t)
            if len(cur.debuffs) < MAX_DEATH_DEBUFFS:
                cur.debuffs.setdefault(spell[1], None)
            continue
        if event in _HITS:
            if on_you and not by_you:
                dead.discard(tgt)
                cur = fight_of(tgt, rec.timestamp, t)
                sid, sname, amount, env = _hit(rec)
                if event == _ENVIRONMENT:
                    kind: SourceKind = "environment"
                elif isinstance(source, str) and source.startswith("Player-"):
                    kind = "player"  # a player's GUID, whatever its flags say
                else:
                    kind = _kind(_flags(f[_SOURCE_FLAGS]))
                npc = _npc_id(source) if kind == "npc" else None
                name_field = f[_SOURCE_NAME]
                name = _clip(name_field.text) if isinstance(name_field, Quoted) else None
                # A name is kept for a creature known by its GUID's id; a
                # player's or a player's pet's only when asked.
                if kind == "environment" or (not player_names and (kind != "npc" or npc is None)):
                    name = None
                cur.last_hit = (
                    t,
                    KillingHit(
                        source=kind,
                        name=name,
                        npc_id=npc,
                        spell_id=sid,
                        spell_name=sname,
                        melee=event.startswith("SWING_"),
                        environment=env,
                        amount=amount,
                    ),
                )
            elif by_you and not on_you:
                dead.discard(src)
                fight_of(src, rec.timestamp, t)
    return DeathScan(deaths=tuple(done), deaths_left_out=left_out)

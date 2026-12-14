"""recap: battleground matches cut from the combat log, and the local recap (M26-06).

Read-only (L1): every log is read through `combatlog.read_log`, which opens
it read-only, one chunk at a time; nothing is written anywhere. Nothing here
parses a line itself: the zone stays are `live`'s (`live._stays`), the
killing blows, the deaths and who is credited with each are `worldpvp`'s
(`worldpvp.scan_entries`), and this module only adds up what those give, plus
the player's damage and healing from the fields `combatlog` tokenized.

**Cutting** (ADR-0050, amendment of 2026-12-13; the M26-01 spike). A match
is a run of `ZONE_CHANGE` stays (`live._stays`) with the same zone name,
compared without case: the client writes a battleground's zone line again
when the log is switched back on inside it, sometimes with another instance
id (the real `macos-71139` log writes `ZONE_CHANGE,489,"Warsong Gulch",0`,
then `ZONE_CHANGE,0,"Warsong Gulch",0` after its header). The run is a
match when one of its zone lines is on a battleground or arena (`is_pvp`:
the caller's rule, from the crew book's maps and the game's map table), its
name is a map the crew book holds a match on, or it shows an arena line.
It starts at its first zone line and ends at the zone line that leaves it
(its *exit*). A match shorter than `MIN_SECONDS` is a blip (the spike's
3-second "Warsong Gulch", joined and left at once) and is left out.

**Provisional and final.** The client writes the log when its buffer fills
or every 5 minutes, so a match's exit line can reach disk minutes after
the scoreboard. A match whose exit is not written yet is `provisional`,
ending at its last line on disk; it becomes `final` once the exit is there,
or once a newer log exists (the client starts one at the next login, so a
later segment began). The id (`syncpacket.make_match_id`) is the same for
both, so the final summary replaces the provisional one.

**The scoreboard** is the lab-addon's crew book (`crewbook.CrewMatch`, the
matches `wowlab crew matches` lists): the book's match on the same map (its
`map_id` one of the run's instance ids, else its name equal without case)
whose `at` falls inside the match (from its start to its exit; a
provisional match has no end yet). It gives the result, the two teams by
stored key, the kind (an arena or a solo shuffle is an `arena`), and the
classes of the players it keeps. The game saves the book only at `/reload`
or logout, so a provisional match usually has no scoreboard yet: its result
is `unknown`.

**What is counted**, for the character writing the log (`ZoneState.logging`,
else the one of your characters the log shows, else your only one):

- damage: the amount of each `SWING_DAMAGE`, `RANGE_DAMAGE`, `SPELL_DAMAGE`
  and `SPELL_PERIODIC_DAMAGE` the character dealt to another unit, overkill
  included, as the line's amount field gives it (after the advanced block
  when the line carries one). `SWING_DAMAGE_LANDED` is not counted: the
  client writes a swing as both (docs/LAB_FORMATS.md §8). A pet's or
  guardian's damage is not counted;
- healing: each `SPELL_HEAL` and `SPELL_PERIODIC_HEAL` by the character,
  less its overhealing (the second field after the amount);
- killing blows: `worldpvp`'s `PARTY_KILL` by the character (or its pet) on
  a hostile player; deaths: every `UNIT_DIED` of the character, credited or
  not;
- killers: each death `worldpvp` credits to a hostile player, with the
  crediting hit's spell (none for a melee swing) and the seconds from the
  match's start;
- opponents: each player on the enemy team of the scoreboard, and each
  player a killing blow or a death names: `wins` are your killing blows on
  them, `losses` their kills of you, `fights` the two together (deaths in
  this match only); `classes` adds them up by the class the crew book keeps
  for them.

When the log was off for the match (`logged` 0: no line in it but zone and
header lines, as in the real `macos-71139` slice), every count is 0 and
says only that nothing was logged.

**Bounds.** The newest `MAX_LOGS` logs are read, newest first, within
`MAX_BYTES` in all (a log past the budget is named in `notes`); a match keeps
at most `syncpacket.MAX_PLAYERS` opponents and killers.
"""

from __future__ import annotations

import contextlib
import dataclasses
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from wowlab_core import combatlog, crewbook, live, worldpvp
from wowlab_core.combatlog import Quoted, Record, Skipped, Unparsed
from wowlab_core.syncpacket import (
    MAX_PLAYERS,
    CharacterRef,
    ClassRecord,
    Killer,
    MatchKind,
    MatchResult,
    MatchStatus,
    MatchSummary,
    OpponentRecord,
    PlayerFigures,
    make_match_id,
)

__all__ = [
    "DAMAGE_COUNTED",
    "HEAL_EVENTS",
    "MAX_BYTES",
    "MAX_LOGS",
    "MIN_SECONDS",
    "Character",
    "RecapMatch",
    "Segment",
    "cut",
    "matches",
    "recap_segment",
]

MIN_SECONDS = 60
"""A match shorter than this is a blip and is left out (the M26-01 spike)."""

MAX_LOGS = 30
"""The newest combat logs `matches` reads."""

MAX_BYTES = live.RECAP_MAX_BYTES
"""The bytes of combat log `matches` reads in all, newest first."""

DAMAGE_COUNTED = frozenset(
    {"SWING_DAMAGE", "RANGE_DAMAGE", "SPELL_DAMAGE", "SPELL_PERIODIC_DAMAGE"}
)
HEAL_EVENTS = frozenset({"SPELL_HEAL", "SPELL_PERIODIC_HEAL"})
_EVENTS = worldpvp.WORLD_EVENTS | HEAL_EVENTS
_NOT_LOGGED = frozenset({"ZONE_CHANGE", "MAP_CHANGE", "COMBAT_LOG_VERSION"})
_SWING_AT = 8  # the advanced block's first field on a swing (worldpvp's)
_SPELL_AT = 11  # and on a spell or ranged line, after id, name and school
_BLOCK = 19  # the advanced block's width on every real line that has one
_AMOUNT_MAX = 10**9  # one hit or heal; anything larger is not read

_KINDS: dict[crewbook.MatchKind, MatchKind] = {
    "bg": "battleground",
    "arena": "arena",
    "shuffle": "arena",
}


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Character(_Model):
    """What the lab-addon's record gives of one of your characters, by its
    game id: the name as the summary keys it (`<First>-<Second>` on a flavor
    with second names), the realm when the record holds one, and the level
    at the last save."""

    name: str | None = None
    realm: str | None = None
    level: int | None = None


class RecapMatch(_Model):
    """One match as `wowlab recap` shows it.

    `number`: its place in the list, 1 the newest. `log`: the log's file
    name. `map_name` and `map_ids`: the zone name and every instance id its
    zone lines gave. `started_at` and `ended_at`: seconds since the epoch of
    its first zone line and of its exit line, or of its last line on disk
    while there is no exit (`ended_by` `left`, `new_log`, or None while
    provisional). `status`: `provisional` until the exit or a newer log
    exists, then `final`. `owner_guid`: which of your characters the log
    counted. `scoreboard`: a crew-book match was joined (`scoreboard_at`
    its time), which gives `result`, `team` and `foes` (stored keys).
    `logged`: lines in the match other than zone and header lines (0: the
    log was off). `player`, `killers`, `opponents` and `classes` are as the
    summary has them. `summary`: the M26-05 `MatchSummary`, when the
    character, its realm, its region and its level are known;
    `summary_words` says why there is none."""

    number: int
    log: str
    map_name: str
    map_ids: list[int]
    kind: MatchKind
    status: MatchStatus
    started_at: int
    ended_at: int
    ended_by: Literal["left", "new_log"] | None
    duration_seconds: int
    owner_guid: str | None
    scoreboard: bool
    scoreboard_at: int | None = None
    result: MatchResult
    team: list[str] = Field(default_factory=list)
    foes: list[str] = Field(default_factory=list)
    logged: int
    player: PlayerFigures
    killers: list[Killer] = Field(default_factory=list)
    opponents: list[OpponentRecord] = Field(default_factory=list)
    classes: list[ClassRecord] = Field(default_factory=list)
    summary: MatchSummary | None = None
    summary_words: str | None = None


@dataclasses.dataclass
class Segment:
    """One run of stays with one zone name in one log (see the module
    docstring): its byte span, its start, and its exit when written."""

    log: Path
    begin: int
    stop: int
    zone: str
    map_ids: list[int]
    start: int
    exit_at: int | None
    left: bool
    arena: bool
    newer: bool  # a newer log exists, so the match is over


# ─── cutting ─────────────────────────────────────────────────────────────────


def _key(zone: str | None) -> str | None:
    return zone.casefold() if zone is not None else None


def cut(
    log: Path,
    *,
    is_pvp: Callable[[worldpvp.ZoneState], bool],
    book_maps: Iterable[str] = (),
    newer: bool = False,
) -> list[Segment]:
    """Every battleground or arena run of stays in `log`, oldest first,
    blips included (see the module docstring). `is_pvp` says whether a
    zone line is on a battleground or arena; `book_maps` the map names the
    crew book holds a match on; `newer`: a newer log exists."""
    named = {m.casefold() for m in book_maps}
    runs: list[list[live._Stay]] = []
    for stay in live._stays(log):
        if (
            runs
            and stay.state.zone is not None
            and _key(runs[-1][0].state.zone) == _key(stay.state.zone)
        ):
            runs[-1].append(stay)
        else:
            runs.append([stay])
    out: list[Segment] = []
    for run in runs:
        first, last = run[0], run[-1]
        zone = first.state.zone
        if zone is None or first.start is None:
            continue
        arena = any(s.arena for s in run)
        if not (arena or zone.casefold() in named or any(is_pvp(s.state) for s in run)):
            continue
        ids = list(
            dict.fromkeys(s.state.instance_id for s in run if s.state.instance_id is not None)
        )
        out.append(
            Segment(
                log=log,
                begin=first.begin,
                stop=last.stop,
                zone=zone,
                map_ids=ids,
                start=first.start,
                exit_at=last.ended_at if last.left else None,
                left=last.left,
                arena=arena,
                newer=newer,
            )
        )
    return out


# ─── counting one match ──────────────────────────────────────────────────────


def _amount(value: object) -> int | None:
    if isinstance(value, str) and 0 < len(value) <= 10 and value.isascii() and value.isdigit():
        n = int(value)
        return n if n <= _AMOUNT_MAX else None
    return None


def _suffix(f: tuple[object, ...], at: int, src: str, dst: str) -> int:
    """Where a line's suffix (its amount) begins: after the advanced block
    when the line carries one (its first field names the source or the
    target, as `worldpvp` tells it)."""
    block = len(f) >= at + _BLOCK and f[at] in (src, dst)
    return at + (_BLOCK if block else 0)


@dataclasses.dataclass
class _Tally:
    owners: frozenset[str]  # upper case
    damage: dict[str, int] = dataclasses.field(default_factory=dict)
    healing: dict[str, int] = dataclasses.field(default_factory=dict)
    names: dict[str, str] = dataclasses.field(default_factory=dict)  # owner -> unit name
    hits: dict[int, tuple[int | None, str | None]] = dataclasses.field(default_factory=dict)
    last: int | None = None
    logged: int = 0

    def see(
        self, entries: Iterable[Record | Unparsed | Skipped]
    ) -> Iterator[Record | Unparsed | Skipped]:
        for entry in entries:
            if isinstance(entry, Unparsed) or entry.event not in _NOT_LOGGED:
                self.logged += 1
            if isinstance(entry, Record):
                when = worldpvp.seconds_of(entry.timestamp)
                if when is not None:
                    self.last = when if self.last is None else max(self.last, when)
                # A line's content never stops a read.
                with contextlib.suppress(IndexError, TypeError, ValueError):
                    self._record(entry)
            yield entry

    def _record(self, rec: Record) -> None:
        f = rec.fields
        if len(f) < 8 or not isinstance(f[0], str) or not isinstance(f[4], str):
            return
        src, dst = f[0], f[4]
        up_src, up_dst = src.upper(), dst.upper()
        if up_src in self.owners and isinstance(f[1], Quoted):
            self.names.setdefault(up_src, f[1].text)
        event = rec.event
        if event in worldpvp.DAMAGE_EVENTS and up_dst in self.owners:
            spell = event not in worldpvp.SWING_EVENTS and len(f) > 9
            spell_id = _amount(f[8]) if spell else None
            name = f[9].text if spell and isinstance(f[9], Quoted) else None
            self.hits[rec.offset] = (spell_id or None, name)
        if up_src not in self.owners:
            return
        if event in DAMAGE_COUNTED and up_dst != up_src:
            at = _suffix(f, _SWING_AT if event == "SWING_DAMAGE" else _SPELL_AT, src, dst)
            amount = _amount(f[at]) if len(f) > at else None
            if amount is not None:
                self.damage[up_src] = self.damage.get(up_src, 0) + amount
        elif event in HEAL_EVENTS:
            at = _suffix(f, _SPELL_AT, src, dst)
            amount = _amount(f[at]) if len(f) > at else None
            over = _amount(f[at + 2]) if len(f) > at + 2 else None
            if amount is not None:
                gained = max(0, amount - (over or 0))
                self.healing[up_src] = self.healing.get(up_src, 0) + gained


def _span(seg: Segment) -> Iterator[Record | Unparsed | Skipped]:
    for entry in combatlog.read_log(seg.log, events=_EVENTS, start=seg.begin):
        if entry.offset >= seg.stop:
            return
        yield entry


def _book_match(
    seg: Segment, end: int | None, book: Sequence[crewbook.CrewMatch]
) -> crewbook.CrewMatch | None:
    """The crew book's match on the segment's map whose `at` falls inside
    it (from its start to `end`; no end while provisional); the latest of
    several."""
    found: crewbook.CrewMatch | None = None
    for m in book:
        if m.at < seg.start or (end is not None and m.at > end):
            continue
        if m.map_id is not None and seg.map_ids:
            if m.map_id not in seg.map_ids:
                continue
        elif m.map is None or m.map.casefold() != seg.zone.casefold():
            continue
        if found is None or m.at >= found.at:
            found = m
    return found


def _owner(tally: _Tally, scan: worldpvp.WorldScan, owners: Mapping[str, object]) -> str | None:
    """Which of your characters the match counts, as spelled in `owners`."""
    spelled = {g.upper(): g for g in owners}
    if scan.state.logging is not None and scan.state.logging in spelled:
        return spelled[scan.state.logging]
    for seen in (tally.names, tally.damage, tally.healing):
        for up in seen:
            return spelled.get(up)
    for k in scan.battleground:
        return k.owner_guid
    if len(owners) == 1:
        return next(iter(owners))
    return None


def _summary_ref(
    who: Character | None,
    unit_name: str | None,
    region: str | None,
    second_names: bool,
) -> tuple[CharacterRef | None, str | None]:
    """The summary's character, or why there is none."""
    if region is None:
        return (
            None,
            "the game's region is not known (no portal in Config.wtf, none in the crew book)",
        )
    parts = worldpvp.unit_parts(unit_name, second_names=second_names) if unit_name else None
    name = who.name if who is not None and who.name else None
    if name is None and parts is not None:
        name = f"{parts.name}-{parts.second}" if parts.second else parts.name
    realm = who.realm if who is not None and who.realm else None
    if realm is None and parts is not None and parts.realm:
        realm = parts.realm
    if name is None:
        return None, "the character's name is not known: the lab-addon's record holds none"
    if realm is None:
        return None, (
            "the character's realm is not known: the record holds none and the log does not "
            "name the character in this match"
        )
    try:
        return CharacterRef.model_validate({"name": name, "realm": realm, "region": region}), None
    except ValueError:
        return None, "the character's name or realm does not fit the summary"


def recap_segment(
    seg: Segment,
    number: int,
    owners: Mapping[str, str | None],
    *,
    book: Sequence[crewbook.CrewMatch] = (),
    players: Mapping[str, crewbook.CrewPlayer] | None = None,
    characters: Mapping[str, Character] | None = None,
    region: str | None = None,
    second_names: bool = False,
) -> RecapMatch | None:
    """One segment's recap, or None for a blip (shorter than `MIN_SECONDS`).
    `owners`: your characters' GUIDs with their realms (`worldpvp`'s);
    `book` the crew book's matches and `players` its players by key;
    `characters` what the lab-addon's records give, by GUID; `region` the
    game's region (`syncpacket.Region`)."""
    if seg.exit_at is not None and seg.exit_at - seg.start < MIN_SECONDS:
        return None
    tally = _Tally(frozenset(g.upper() for g in owners))
    scan = worldpvp.scan_entries(
        tally.see(_span(seg)),
        owners,
        start=seg.begin,
        pvp_maps=seg.map_ids,
        second_names=second_names,
    )
    final = seg.left or seg.newer
    ended_by: Literal["left", "new_log"] | None = (
        "left" if seg.left else "new_log" if seg.newer else None
    )
    end = seg.exit_at if seg.exit_at is not None else tally.last
    if end is None or end < seg.start:
        end = seg.start
    if end - seg.start < MIN_SECONDS:
        return None
    # The scoreboard falls between the start and the exit; a match ended by
    # a newer log ends at its last line; a provisional one has no end yet.
    window: int | None = seg.exit_at if seg.left else end if seg.newer else None
    found = _book_match(seg, window, book)
    guid = _owner(tally, scan, owners)
    up = guid.upper() if guid is not None else None
    mine = [k for k in scan.battleground if guid is not None and k.owner_guid == guid]
    kills = [k for k in mine if k.kind == "kill"]
    deaths = [k for k in mine if k.kind == "death"]
    uncredited = sum(1 for d in scan.battleground_uncredited if d.owner_guid == guid)
    figures = PlayerFigures(
        damage=min(tally.damage.get(up, 0), 10**12) if up else 0,
        healing=min(tally.healing.get(up, 0), 10**12) if up else 0,
        killing_blows=len(kills),
        deaths=len(deaths) + uncredited,
    )
    killers: list[Killer] = []
    for d in deaths[:MAX_PLAYERS]:
        spell_id, spell = (
            tally.hits.get(d.credit_offset, (None, None))
            if d.credit_offset is not None
            else (None, None)
        )
        killers.append(
            Killer(
                name=d.key[:64],
                spell=spell[:128] if spell else None,
                spell_id=spell_id if spell_id and spell_id < 2**31 else None,
                at_seconds=float(min(max(d.at - seg.start, 0), 86_400)),
            )
        )
    team = list(found.team) if found is not None else []
    foes = list(found.foes) if found is not None else []
    known = players or {}
    wins: dict[str, int] = {}
    losses: dict[str, int] = {}
    for k in kills:
        wins[k.key] = wins.get(k.key, 0) + 1
    for d in deaths:
        losses[d.key] = losses.get(d.key, 0) + 1
    keys = list(dict.fromkeys([*foes, *wins, *losses]))
    records: list[OpponentRecord] = []
    for key in keys:
        held = known.get(key)
        cls = held.class_token if held is not None else None
        w, lo = wins.get(key, 0), losses.get(key, 0)
        records.append(
            OpponentRecord(
                name=key[:64],
                class_name=cls[:64] if cls else None,
                fights=w + lo,
                wins=w,
                losses=lo,
            )
        )
    records.sort(key=lambda o: (-o.fights, o.name))
    records = records[:MAX_PLAYERS]
    by_class: dict[str, list[int]] = {}
    for o in records:
        if o.class_name is None:
            continue
        held_counts = by_class.setdefault(o.class_name, [0, 0, 0])
        held_counts[0] += 1
        held_counts[1] += o.wins
        held_counts[2] += o.losses
    classes = [
        ClassRecord(class_name=c, opponents=n[0], wins=n[1], losses=n[2])
        for c, n in sorted(by_class.items())
    ]
    result: MatchResult = "unknown"
    if found is not None and found.won is not None:
        result = "win" if found.won else "loss"
    kind: MatchKind = (
        _KINDS[found.kind] if found is not None else ("arena" if seg.arena else "battleground")
    )
    status: MatchStatus = "final" if final else "provisional"
    duration = min(end - seg.start, 86_400)
    who = (characters or {}).get(guid) if guid is not None else None
    ref, words = _summary_ref(who, tally.names.get(up) if up else None, region, second_names)
    summary: MatchSummary | None = None
    if ref is not None:
        level = who.level if who is not None else None
        if level is None or not 1 <= level <= 100:
            words = "the character's level is not known: the lab-addon's record holds none"
        else:
            started = datetime.fromtimestamp(seg.start, tz=UTC)
            summary = MatchSummary(
                match_id=make_match_id(ref, seg.zone, started),
                character=ref,
                map_name=seg.zone[:128],
                map_id=seg.map_ids[0] if seg.map_ids and seg.map_ids[0] >= 1 else None,
                kind=kind,
                level=level,
                started_at=started,
                duration_seconds=duration,
                result=result,
                status=status,
                player=figures,
                killers=killers,
                opponents=records,
                classes=classes,
            )
    return RecapMatch(
        number=number,
        log=seg.log.name,
        map_name=seg.zone,
        map_ids=seg.map_ids,
        kind=kind,
        status=status,
        started_at=seg.start,
        ended_at=end,
        ended_by=ended_by,
        duration_seconds=duration,
        owner_guid=guid,
        scoreboard=found is not None,
        scoreboard_at=found.at if found is not None else None,
        result=result,
        team=team,
        foes=foes,
        logged=tally.logged,
        player=figures,
        killers=killers,
        opponents=records,
        classes=classes,
        summary=summary,
        summary_words=words,
    )


# ─── every match ─────────────────────────────────────────────────────────────


def matches(
    logs: Sequence[Path],
    owners: Mapping[str, str | None],
    *,
    is_pvp: Callable[[worldpvp.ZoneState], bool],
    book: Sequence[crewbook.CrewMatch] = (),
    players: Mapping[str, crewbook.CrewPlayer] | None = None,
    characters: Mapping[str, Character] | None = None,
    region: str | None = None,
    second_names: bool = False,
    max_logs: int = MAX_LOGS,
    max_bytes: int = MAX_BYTES,
    notes: list[str] | None = None,
) -> list[RecapMatch]:
    """Every match in `logs` (oldest first, as `combatlog.find_logs` gives
    them), newest first and numbered from 1, blips left out. Only the newest
    `max_logs` logs are read, within `max_bytes` in all; a log left out for
    the budget is said in `notes`, when given."""
    chosen = list(logs)[-max_logs:] if max_logs > 0 else []
    budget = max_bytes
    found: list[Segment] = []
    book_maps = [m.map for m in book if m.map]
    for index in range(len(chosen) - 1, -1, -1):
        log = chosen[index]
        try:
            size = log.stat().st_size
        except OSError:
            continue
        if size > budget:
            if notes is not None:
                notes.append(
                    f"{log.name} and older combat logs were not read: more than "
                    f"{max_bytes // (1024 * 1024):,} MiB in all"
                )
            break
        budget -= size
        try:
            segs = cut(log, is_pvp=is_pvp, book_maps=book_maps, newer=index < len(chosen) - 1)
        except OSError:
            continue
        found.extend(reversed(segs))
    out: list[RecapMatch] = []
    for seg in found:
        try:
            m = recap_segment(
                seg,
                len(out) + 1,
                owners,
                book=book,
                players=players,
                characters=characters,
                region=region,
                second_names=second_names,
            )
        except OSError:
            continue
        if m is not None:
            out.append(m)
    return out

"""recap: battleground matches cut from the combat log, and the local recap (M26-06).

Read-only (L1): every log is read through `combatlog.read_log`, which opens
it read-only, one chunk at a time; nothing is written anywhere. Nothing here
parses a line itself: the zone stays are `live`'s (`live._stays`), the
killing blows, the deaths and who is credited with each are `worldpvp`'s
(`worldpvp.scan_entries`), and this module only adds up what those give, plus
the player's damage and healing from the fields `combatlog` tokenized.

**Cutting** (ADR-0050, amendment of 2026-12-13; the M26-01 spike). A match
is a run of `ZONE_CHANGE` stays (`live._stays`) on a battleground or arena:

- *Agreeing lines.* A stay counts for a battleground only when its zone
  name agrees with its instance id. When the queue pops, the Forever client
  writes the zone line twice, about 60 ms apart, the first with the
  battleground's id and the city's name (the owner's log of 2026-12-13:
  `ZONE_CHANGE,489,"Orgrimmar",0`, then `ZONE_CHANGE,489,"Warsong Gulch",0`).
  Such a *lead-in* (a stay with nothing in it but its zone line, followed
  within `LEAD_SECONDS` by a stay on the same id under another name) is the
  next run's first line, never a run of its own and never a city match.
- *A run* is one stay, joined by the next stay with the same zone name
  (without case) only when the log was switched back on in between:
  the later stay's zone line follows a header that came at most
  `live.REJOIN_SECONDS` after the line before it, or the earlier stay is
  nothing but a zone line right after a header and the later one began at
  most that long after the header (the real `macos-71139` slice writes
  `ZONE_CHANGE,489,"Warsong Gulch",0` with the time it was entered, then
  `ZONE_CHANGE,0,"Warsong Gulch",0` with the header's time). Two stays with
  one name and the log off for longer between are two matches.
- *Which runs.* A run is a match when one of its stays is on a battleground
  or arena (`is_pvp`: the caller's rule, from the crew book's maps and the
  game's map table), its name is a map the crew book holds a match on, or it
  shows an arena line. Its instance ids for the reader (`bg_ids`) are those
  of the stays `is_pvp` holds; a stay in it on another id (the `0` of the
  rejoin) is read as on the battleground's id, so a kill there counts.
- *Times.* It starts at the earliest time of its zone lines (the rejoin
  line is written later than the line before it) and ends at the zone line
  that leaves it (its *exit*). A match shorter than `MIN_SECONDS` is a blip
  (the spike's 3-second "Warsong Gulch", joined and left at once) and is
  left out. When a match is still open at the end of one log and the next
  log's first stay has the same name and began at most `REJOIN_SECONDS`
  after the older log's last line, the two parts are one match.

**Provisional and final.** The client writes the log when its buffer fills
or every 5 minutes, so a match's exit line can reach disk minutes after
the scoreboard. A match whose exit is not written yet is `provisional`,
ending at its last line on disk; it becomes `final` once the exit is there,
once a newer log exists (the client starts one at the next login), or once
the client is not running (`client_running` False, the write gate's own
read-only process check, so nothing more will be written). The id
(`syncpacket.make_match_id`, its character from `syncpacket.character_ref`)
is the same for both, so the final summary replaces the provisional one.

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
  and `SPELL_PERIODIC_DAMAGE` the character, its pet or its guardian dealt
  to another unit, overkill included, as the line's amount field gives it
  (after the advanced block when the line carries one). The scoreboard
  counts a pet's damage for its owner (seen on 2026-12-13); whether it
  counts overkill is not yet confirmed. A pet or guardian is a unit whose
  flags say affiliation "mine" and type pet or guardian, or a swinging unit
  whose advanced block names the character as its owner.
  `SWING_DAMAGE_LANDED` is not counted: the client writes a swing as both
  (docs/LAB_FORMATS.md §8);
- healing: each `SPELL_HEAL` and `SPELL_PERIODIC_HEAL` by the character,
  less its overhealing (the second field after the amount; not yet
  confirmed: no fixture shows a heal that was partly over, nor what the
  scoreboard counts);
- killing blows: `worldpvp`'s `PARTY_KILL` by the character (or its pet) on
  a hostile player, which is likely what the scoreboard counts (the spike's
  AB match logged 18 kills: 8 on players, 2 on pets and 8 on guardians named
  Hawk); deaths: every `UNIT_DIED` of the character, credited or not;
- killers: each death `worldpvp` credits to a hostile player, with the
  crediting hit's spell (none for a melee swing) and the seconds from the
  match's start;
- opponents: each player on the enemy team of the scoreboard, and each
  player a killing blow or a death names: `wins` are your killing blows on
  them, `losses` their kills of you, `fights` the two together (deaths in
  this match only); `classes` adds them up by the class the crew book keeps
  for them.

When the log was off for the match (`logged` 0: no line in it but zone and
header lines), every count is 0 and says only that nothing was logged.

**Level.** The summary's level is the lab-addon record's, used only for a
match of the current or last session (in the newest log). Saved after the
match ended (the save at logout or `/reload`), it is the level then. Saved
before (the client is still running, or the match came after the last
save), it is the level as of that save, and the summary says so
(`MatchSummary.level_as_of_last_save`); the final recap after the next save
replaces it in place. A twink is locked out of experience, so this is
usually exact. A match in an older log is sent with no level, marked
unknown (M26-42): never guessed from the record's current level.

**Bounds.** The newest `MAX_LOGS` logs are read, newest first, within
`MAX_BYTES` in all (a log past the budget is named in `notes`); a match keeps
at most `syncpacket.MAX_PLAYERS` opponents and killers.
"""

from __future__ import annotations

import contextlib
import dataclasses
import re
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

from wowlab_core import combatlog, crewbook, live, worldpvp
from wowlab_core.combatlog import Quoted, Record, Skipped, Unparsed
from wowlab_core.syncpacket import (
    MAX_PLAYERS,
    ClassRecord,
    Killer,
    MatchKind,
    MatchResult,
    MatchStatus,
    MatchSummary,
    OpponentRecord,
    PlayerFigures,
    character_ref,
    make_match_id,
)

__all__ = [
    "DAMAGE_COUNTED",
    "HEAL_EVENTS",
    "LEAD_SECONDS",
    "MAX_BYTES",
    "MAX_LOGS",
    "MIN_SECONDS",
    "REJOIN_SECONDS",
    "Character",
    "Part",
    "RecapMatch",
    "Segment",
    "cut",
    "matches",
    "recap_segment",
]

MIN_SECONDS = 60
"""A match shorter than this is a blip and is left out (the M26-01 spike)."""

LEAD_SECONDS = 5
"""A zone line on a battleground's id under another name at most this long
before the battleground's own is the match's first line (the queue pop)."""

REJOIN_SECONDS = live.REJOIN_SECONDS
"""The log switched back on at most this long after its last line goes on
with the same match."""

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
_MINE = 0x00000001  # flags: affiliation "mine" (combatlog.AFFILIATION_MASK)
_PET_OR_GUARDIAN = 0x00001000 | 0x00002000
_PETS = "@pets"  # the tally's key for your pets' and guardians' damage
_HEX = re.compile(r"0x[0-9A-Fa-f]{1,8}", re.ASCII)
_CLASS_TOKEN = re.compile(r"[A-Z]{2,16}", re.ASCII)

_KINDS: dict[crewbook.MatchKind, MatchKind] = {
    "bg": "battleground",
    "arena": "arena",
    "shuffle": "arena",
}

EndedBy = Literal["left", "new_log", "client_closed"]


class _Model(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")


class Character(_Model):
    """What the lab-addon's record gives of one of your characters, by its
    game id: the game name as the readers give it (`<First>-<Second>` on a
    flavor with second names), the realm when the record holds one, the
    level at the last save, and when that save was written (`saved_at`,
    seconds since the epoch: the file's modification time)."""

    name: str | None = None
    realm: str | None = None
    level: int | None = None
    saved_at: int | None = None


class RecapMatch(_Model):
    """One match as `wowlab recap` shows it.

    `number`: its place in the list, 1 the newest. `log`: the log's file
    name (the newer one of a match in two logs). `map_name` and `map_ids`:
    the zone name and every instance id its zone lines gave. `started_at`
    and `ended_at`: seconds since the epoch of its earliest zone line and of
    its exit line, or of its last line on disk while there is no exit.
    `ended_by`: `left` (the exit), `new_log`, `client_closed` (the client is
    not running, so nothing more will be written), or None while
    provisional. `status`: `provisional` until one of those, then `final`.
    `owner_guid`: which of your characters the log counted. `scoreboard`: a
    crew-book match was joined (`scoreboard_at` its time), which gives
    `result`, `team` and `foes` (stored keys). `logged`: lines in the match
    other than zone and header lines (0: the log was off). `uncredited`:
    your deaths no player was credited with. `player`, `killers`,
    `opponents` and `classes` are as the summary has them. `summary`: the
    M26-05 `MatchSummary`, when the character, its realm, its region and
    its level then are known; `summary_words` says why there is none."""

    number: int
    log: str
    map_name: str
    map_ids: list[int]
    kind: MatchKind
    status: MatchStatus
    started_at: int
    ended_at: int
    ended_by: EndedBy | None
    duration_seconds: int
    owner_guid: str | None
    scoreboard: bool
    scoreboard_at: int | None = None
    result: MatchResult
    team: list[str] = Field(default_factory=list)
    foes: list[str] = Field(default_factory=list)
    logged: int
    uncredited: int = 0
    player: PlayerFigures
    killers: list[Killer] = Field(default_factory=list)
    opponents: list[OpponentRecord] = Field(default_factory=list)
    classes: list[ClassRecord] = Field(default_factory=list)
    summary: MatchSummary | None = None
    summary_words: str | None = None


@dataclasses.dataclass
class Part:
    """One log's bytes of a match: from its first zone line to `stop`."""

    log: Path
    begin: int
    stop: int


@dataclasses.dataclass
class Segment:
    """One match before it is counted (see the module docstring): its parts
    (two when it runs on into the next log), its name, the instance ids of
    its zone lines (`map_ids`) and of those on a battleground (`bg_ids`),
    its start, and its exit when written."""

    parts: list[Part]
    zone: str
    map_ids: list[int]
    bg_ids: list[int]
    start: int
    exit_at: int | None
    left: bool
    arena: bool
    newer: bool = False  # a newer log exists, so the match is over
    first_in_log: bool = False  # its first stay is its log's first
    newest: bool = False  # it ends in the newest log

    @property
    def log(self) -> Path:
        return self.parts[-1].log


# ─── cutting ─────────────────────────────────────────────────────────────────


def _key(zone: str | None) -> str | None:
    return zone.casefold() if zone is not None else None


def _lead_in(a: live._Stay, b: live._Stay, is_pvp: Callable[[worldpvp.ZoneState], bool]) -> bool:
    """`a` is the queue pop's first zone line before `b` (see the module docstring)."""
    return (
        a.lines == 0
        and a.state.instance_id is not None
        and a.state.instance_id == b.state.instance_id
        and _key(a.state.zone) != _key(b.state.zone)
        and a.start is not None
        and b.start is not None
        and 0 <= b.start - a.start <= LEAD_SECONDS
        and is_pvp(b.state)
    )


def _rejoins(a: live._Stay, b: live._Stay) -> bool:
    """`b` goes on with `a`'s match: the log was switched back on (see the
    module docstring)."""
    if _key(a.state.zone) != _key(b.state.zone) or b.state.zone is None:
        return False
    if b.after_header and b.header_gap is not None and 0 <= b.header_gap <= REJOIN_SECONDS:
        return True
    return (
        a.after_header
        and a.lines == 0
        and a.header_at is not None
        and b.start is not None
        and 0 <= b.start - a.header_at <= REJOIN_SECONDS
    )


def cut(
    log: Path,
    *,
    is_pvp: Callable[[worldpvp.ZoneState], bool],
    book_maps: Iterable[str] = (),
    newer: bool = False,
    start: int = 0,
) -> list[Segment]:
    """Every battleground or arena run of stays in `log`, oldest first,
    blips included (see the module docstring). `is_pvp` says whether a
    zone line is on a battleground or arena; `book_maps` the map names the
    crew book holds a match on; `newer`: a newer log exists. `start`: a line
    start to read from (`live.tail_start`): only the runs whose zone line is
    at or after it."""
    named = {m.casefold() for m in book_maps}
    stays = live._stays(log, start)
    runs: list[tuple[list[live._Stay], list[live._Stay]]] = []  # (lead-ins, stays)
    lead: list[live._Stay] = []
    for i, stay in enumerate(stays):
        after = stays[i + 1] if i + 1 < len(stays) else None
        if after is not None and _lead_in(stay, after, is_pvp):
            lead.append(stay)
            continue
        if not lead and runs and _rejoins(runs[-1][1][-1], stay):
            runs[-1][1].append(stay)
        else:
            runs.append((lead, [stay]))
        lead = []
    out: list[Segment] = []
    for index, (leads, run) in enumerate(runs):
        first, last = run[0], run[-1]
        zone = first.state.zone
        if zone is None:
            continue
        arena = any(s.arena for s in run)
        pvp = [s for s in run if is_pvp(s.state)]
        if not (arena or pvp or zone.casefold() in named):
            continue
        starts = [s.start for s in (*leads, *run) if s.start is not None]
        if not starts:
            continue
        ids = list(
            dict.fromkeys(s.state.instance_id for s in run if s.state.instance_id is not None)
        )
        bg = list(
            dict.fromkeys(s.state.instance_id for s in pvp if s.state.instance_id is not None)
        )
        if not bg:
            bg = [i for i in ids if i >= 1]
        begin = leads[0].begin if leads else first.begin
        out.append(
            Segment(
                parts=[Part(log=log, begin=begin, stop=last.stop)],
                zone=zone,
                map_ids=ids,
                bg_ids=bg,
                start=min(starts),
                exit_at=last.ended_at if last.left else None,
                left=last.left,
                arena=arena,
                newer=newer,
                first_in_log=start == 0
                and index == 0
                and stays[0] is (leads[0] if leads else first),
            )
        )
    return out


# ─── counting one match ──────────────────────────────────────────────────────


def _amount(value: object) -> int | None:
    if isinstance(value, str) and 0 < len(value) <= 10 and value.isascii() and value.isdigit():
        n = int(value)
        return n if n <= _AMOUNT_MAX else None
    return None


def _flags(value: object) -> int | None:
    if isinstance(value, str) and _HEX.fullmatch(value):
        return int(value, 16)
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

    def _whose(self, event: str, f: tuple[object, ...], up_src: str) -> str | None:
        """Whose damage this line is: yours, your pet's or guardian's, or
        None."""
        if up_src in self.owners:
            return up_src
        if event == "SWING_DAMAGE" and len(f) > _SWING_AT + 1 and f[_SWING_AT] == f[0]:
            owner = f[_SWING_AT + 1]
            if isinstance(owner, str) and owner.upper() in self.owners:
                return owner.upper()
        flags = _flags(f[2])
        if flags is not None and flags & 0xF == _MINE and flags & _PET_OR_GUARDIAN:
            return _PETS
        return None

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
        if event in DAMAGE_COUNTED and up_dst != up_src:
            who = self._whose(event, f, up_src)
            if who is None or up_dst in self.owners:
                return
            at = _suffix(f, _SWING_AT if event == "SWING_DAMAGE" else _SPELL_AT, src, dst)
            amount = _amount(f[at]) if len(f) > at else None
            if amount is not None:
                self.damage[who] = self.damage.get(who, 0) + amount
        elif event in HEAL_EVENTS and up_src in self.owners:
            at = _suffix(f, _SPELL_AT, src, dst)
            amount = _amount(f[at]) if len(f) > at else None
            over = _amount(f[at + 2]) if len(f) > at + 2 else None
            if amount is not None:
                gained = max(0, amount - (over or 0))
                self.healing[up_src] = self.healing.get(up_src, 0) + gained


def _span(part: Part, seg: Segment) -> Iterator[Record | Unparsed | Skipped]:
    """A part's lines, each zone line of the match read as on the
    battleground's own id (the rejoin's `0`, see the module docstring)."""
    bg = seg.bg_ids[0] if seg.bg_ids else None
    for entry in combatlog.read_log(part.log, events=_EVENTS, start=part.begin):
        if entry.offset >= part.stop:
            return
        if (
            bg is not None
            and isinstance(entry, Record)
            and entry.event == "ZONE_CHANGE"
            and len(entry.fields) > 1
            and isinstance(entry.fields[1], Quoted)
            and entry.fields[1].text.casefold() == seg.zone.casefold()
            and entry.fields[0] not in {str(i) for i in seg.bg_ids}
        ):
            entry = entry.model_copy(update={"fields": (str(bg), *entry.fields[1:])})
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


def _owner(
    tally: _Tally, scans: Sequence[worldpvp.WorldScan], owners: Mapping[str, object]
) -> str | None:
    """Which of your characters the match counts, as spelled in `owners`."""
    spelled = {g.upper(): g for g in owners}
    for scan in reversed(scans):
        # `final_state` gives the GUID as `owners` spells it: compare it upper case.
        logging = scan.state.logging.upper() if scan.state.logging is not None else None
        if logging is not None and logging in spelled:
            return spelled[logging]
    for seen in (tally.names, tally.damage, tally.healing):
        for up in seen:
            if up in spelled:
                return spelled[up]
    for scan in scans:
        for k in scan.battleground:
            return k.owner_guid
    if len(owners) == 1:
        return next(iter(owners))
    return None


def _seen(guid: str, tally: _Tally, scans: Sequence[worldpvp.WorldScan]) -> bool:
    """Whether the match's own lines show `guid`, rather than `_owner`
    having taken it as the only character there is."""
    up = guid.upper()
    if any(up in found for found in (tally.names, tally.damage, tally.healing)):
        return True
    return any(k.owner_guid.upper() == up for scan in scans for k in scan.battleground)


def _class(token: str | None) -> str | None:
    return token if token is not None and _CLASS_TOKEN.fullmatch(token) else None


def recap_segment(
    seg: Segment,
    number: int,
    owners: Mapping[str, str | None],
    *,
    book: Sequence[crewbook.CrewMatch] = (),
    players: Mapping[str, crewbook.CrewPlayer] | None = None,
    characters: Mapping[str, Character] | None = None,
    region: str | None = None,
    book_region: str | None = None,
    second_names: bool = False,
    client_running: bool | None = None,
) -> RecapMatch | None:
    """One segment's recap, or None for a blip (shorter than `MIN_SECONDS`).
    `owners`: your characters' GUIDs with their realms (`worldpvp`'s);
    `book` the crew book's matches and `players` its players by key;
    `characters` what the lab-addon's records give, by GUID; `region` the
    `portal` CVar's region and `book_region` the crew book's;
    `client_running` False when the client is known not to be running."""
    if seg.exit_at is not None and seg.exit_at - seg.start < MIN_SECONDS:
        return None
    tally = _Tally(frozenset(g.upper() for g in owners))
    scans: list[worldpvp.WorldScan] = []
    state: worldpvp.ZoneState | None = None
    hits: dict[tuple[int, int], tuple[int | None, str | None]] = {}
    for index, part in enumerate(seg.parts):
        tally.hits = {}
        scan = worldpvp.scan_entries(
            tally.see(_span(part, seg)),
            owners,
            start=part.begin,
            state=state,
            pvp_maps=seg.bg_ids,
            second_names=second_names,
        )
        state = scan.state
        scans.append(scan)
        hits.update({(index, k): v for k, v in tally.hits.items()})
    ended_by: EndedBy | None = (
        "left"
        if seg.left
        else "new_log"
        if seg.newer
        else "client_closed"
        if client_running is False
        else None
    )
    end = seg.exit_at if seg.exit_at is not None else tally.last
    if end is None or end < seg.start:
        end = seg.start
    if end - seg.start < MIN_SECONDS:
        return None
    # The scoreboard falls between the start and the exit; a match ended
    # otherwise ends at its last line; a provisional one has no end yet.
    window: int | None = seg.exit_at if seg.left else end if ended_by is not None else None
    found = _book_match(seg, window, book)
    guid = _owner(tally, scans, owners)
    up = guid.upper() if guid is not None else None
    kills: list[tuple[int, worldpvp.BattlegroundKill]] = []
    deaths: list[tuple[int, worldpvp.BattlegroundKill]] = []
    uncredited = 0
    for index, scan in enumerate(scans):
        for k in scan.battleground:
            if guid is None or k.owner_guid != guid:
                continue
            (kills if k.kind == "kill" else deaths).append((index, k))
        uncredited += sum(1 for d in scan.battleground_uncredited if d.owner_guid == guid)
    damage = (tally.damage.get(up, 0) + tally.damage.get(_PETS, 0)) if up else 0
    figures = PlayerFigures(
        damage=min(damage, 10**12),
        healing=min(tally.healing.get(up, 0), 10**12) if up else 0,
        killing_blows=len(kills),
        deaths=len(deaths) + uncredited,
    )
    killers: list[Killer] = []
    for index, d in deaths[:MAX_PLAYERS]:
        spell_id, spell = (
            hits.get((index, d.credit_offset), (None, None))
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
    for _, k in kills:
        wins[k.key] = wins.get(k.key, 0) + 1
    for _, d in deaths:
        losses[d.key] = losses.get(d.key, 0) + 1
    records: list[OpponentRecord] = []
    for key in dict.fromkeys([*foes, *wins, *losses]):
        held = known.get(key)
        w, lo = wins.get(key, 0), losses.get(key, 0)
        records.append(
            OpponentRecord(
                name=key[:64],
                class_name=_class(held.class_token if held is not None else None),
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
        counts = by_class.setdefault(o.class_name, [0, 0, 0])
        counts[0] += 1
        counts[1] += o.wins
        counts[2] += o.losses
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
    status: MatchStatus = "final" if ended_by is not None else "provisional"
    duration = min(end - seg.start, 86_400)
    summary: MatchSummary | None = None
    words: str | None
    if guid is None:
        words = "the log does not show which of your characters played it"
    else:
        who = (characters or {}).get(guid)
        ref = character_ref(
            name=who.name if who is not None else None,
            realm=who.realm if who is not None else None,
            unit_name=tally.names.get(guid.upper()),
            second_names=second_names,
            region=region,
            book_region=book_region,
        )
        level = who.level if who is not None else None
        saved = who.saved_at if who is not None else None
        # The level at the time is known only for a match of the current or
        # last session; any other match is sent with no level, marked unknown
        # (M26-42), and only when its own lines show that character played it.
        at_time = seg.newest and saved is not None
        if isinstance(ref, str):
            words = ref
        elif not at_time and not _seen(guid, tally, scans):
            words = "the log does not show which of your characters played it"
        elif seg.newest and saved is not None and (level is None or not 1 <= level <= 100):
            words = "the character's level is not known: the lab-addon's record holds none"
        else:
            # Never guessed from the record's current level.
            level = level if at_time else None
            started = datetime.fromtimestamp(seg.start, tz=UTC)
            map_id = next((i for i in seg.map_ids if i >= 1), None)
            try:
                summary = MatchSummary(
                    match_id=make_match_id(ref, seg.zone, started),
                    character=ref,
                    map_name=seg.zone,
                    map_id=map_id,
                    kind=kind,
                    level=level,
                    level_as_of_last_save=at_time and saved is not None and saved < end,
                    started_at=started,
                    duration_seconds=duration,
                    result=result,
                    status=status,
                    player=figures,
                    killers=killers,
                    opponents=records,
                    classes=classes,
                )
                words = None
            except ValidationError:
                words = "the map's name does not fit the summary"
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
        uncredited=uncredited,
        player=figures,
        killers=killers,
        opponents=records,
        classes=classes,
        summary=summary,
        summary_words=words,
    )


# ─── every match ─────────────────────────────────────────────────────────────


def _last_time(log: Path) -> int | None:
    """The time of a log's last whole line, or None."""
    try:
        entries, _ = combatlog.tail(log, 1)
    except OSError:
        return None
    for entry in reversed(entries):
        return worldpvp.seconds_of(entry.raw.split("  ", 1)[0])
    return None


def matches(
    logs: Sequence[Path],
    owners: Mapping[str, str | None],
    *,
    is_pvp: Callable[[worldpvp.ZoneState], bool],
    book: Sequence[crewbook.CrewMatch] = (),
    players: Mapping[str, crewbook.CrewPlayer] | None = None,
    characters: Mapping[str, Character] | None = None,
    region: str | None = None,
    book_region: str | None = None,
    second_names: bool = False,
    client_running: bool | None = None,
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
    per_log: list[tuple[Path, list[Segment]]] = []  # newest first
    book_maps = [m.map for m in book if m.map]
    spent = False  # the budget ended in a log's tail: older logs are past it
    for index in range(len(chosen) - 1, -1, -1):
        if spent:
            break
        log = chosen[index]
        try:
            size = log.stat().st_size
        except OSError:
            continue
        start = 0
        if size > budget:
            # Too large to read whole: read its newest part within what is
            # left of the budget (M30-08), then stop.
            start_at = live.tail_start(log, size, budget)
            if notes is not None:
                words = (
                    f"only its newest {budget // (1024 * 1024):,} MiB was read, the first place in "
                    "that part is left out (it may be a match that began earlier), and older "
                    "combat logs were not read"
                    if start_at is not None
                    else "it and older combat logs were not read"
                )
                notes.append(
                    f"{log.name} is more than the {max_bytes // (1024 * 1024):,} MiB budget "
                    f"in all: {words}"
                )
            if start_at is None:
                break
            start = start_at
            budget = 0
            spent = True
        else:
            budget -= size
        try:
            segs = cut(
                log,
                is_pvp=is_pvp,
                book_maps=book_maps,
                newer=index < len(chosen) - 1,
                start=start,
            )
        except OSError:
            continue
        for seg in segs:
            seg.newest = index == len(chosen) - 1
        per_log.append((log, segs))
    # A match still open at the end of a log, going on in the next one.
    for i in range(len(per_log) - 1, 0, -1):
        older_log, older = per_log[i]
        _, newer_segs = per_log[i - 1]
        if not older or not newer_segs or older[-1].left or not newer_segs[0].first_in_log:
            continue
        tail, head = older[-1], newer_segs[0]
        last = _last_time(older_log)
        if _key(tail.zone) != _key(head.zone) or last is None:
            continue
        if not 0 <= head.start - last <= REJOIN_SECONDS:
            continue
        joined = dataclasses.replace(
            head,
            parts=[*tail.parts, *head.parts],
            map_ids=list(dict.fromkeys([*tail.map_ids, *head.map_ids])),
            bg_ids=list(dict.fromkeys([*tail.bg_ids, *head.bg_ids])),
            start=min(tail.start, head.start),
            arena=tail.arena or head.arena,
        )
        newer_segs[0] = joined
        older.pop()
    out: list[RecapMatch] = []
    for _, segs in per_log:
        for seg in reversed(segs):
            try:
                m = recap_segment(
                    seg,
                    len(out) + 1,
                    owners,
                    book=book,
                    players=players,
                    characters=characters,
                    region=region,
                    book_region=book_region,
                    second_names=second_names,
                    client_running=client_running,
                )
            except OSError:
                continue
            if m is not None:
                out.append(m)
    return out

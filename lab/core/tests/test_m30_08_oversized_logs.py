"""M30-08: the lab-addon now logs dungeons and raids, so one session is one
combat log, and a log can be larger than a match recap's byte budget.
`live.match_recap` and `recap.matches` read the newest part of such a log
within what is left of the budget instead of giving up.

CONSTRUCTED INPUT (L8: boundary cases, labelled), built from `_world_lines`.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))

from _world_lines import (
    FOE_A,
    FOE_B,
    FOE_D,
    OWNER_GUID,
    hits_you,
    log,
    you_die,
    you_hit,
    you_kill,
    zone,
)

from wowlab_core import live, recap

OWNERS: dict[str, str | None] = {OWNER_GUID: None}
BG = 489
BG_NAME = "Invented Test Valley"
MAPS = {0: 0, BG: 3}


def _match(t: int) -> list[str]:
    return [
        zone(t, instance=BG, name=BG_NAME),
        you_hit(FOE_D, t + 5),
        you_kill(FOE_D, t + 6),
        hits_you(FOE_B, t + 10),
        hits_you(FOE_D, t + 11, overkill=0),
        you_die(t + 12),
        zone(t + 100),
    ]


def _padding(start: int, count: int) -> list[str]:
    return [you_hit(FOE_A, start + n % 50) for n in range(count)]


def _session(*, last_match_after_padding: bool) -> bytes:
    lines = [*_match(10), *_padding(200, 4000)]
    if last_match_after_padding:
        # A place of its own first: the first place of a tail is left out.
        lines += [zone(900), you_hit(FOE_A, 901), *_match(1000)]
    return log(*lines)


def test_constructed_the_tail_start_is_a_line_start_within_the_budget(tmp_path: Path) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    data = _session(last_match_after_padding=True)
    path.write_bytes(data)
    size = len(data)
    assert live.tail_start(path, size, size) == 0
    assert live.tail_start(path, size, 0) is None
    start = live.tail_start(path, size, size // 4)
    assert start is not None and size - size // 4 <= start < size
    assert data[start - 1 : start] == b"\n"  # a line begins there
    # No line ends in the last bytes of a file with one long line: nothing to read.
    one = tmp_path / "one.txt"
    one.write_bytes(b"x" * 1000)
    assert live.tail_start(one, 1000, 10) is None


def test_constructed_a_log_past_the_budget_is_read_from_its_newest_part(tmp_path: Path) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    data = _session(last_match_after_padding=True)
    path.write_bytes(data)
    notes: list[str] = []
    budget = len(data) // 3  # the last match (and some padding) fits, the first match does not
    got = live.match_recap([path], OWNERS, pvp_maps=[BG], maps=MAPS, max_bytes=budget, notes=notes)
    assert got is not None and got.instance_id == BG
    assert len(notes) == 1 and "only its newest" in notes[0]


def test_constructed_a_tail_with_no_match_in_it_gives_none_and_says_so(tmp_path: Path) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(_session(last_match_after_padding=False))  # the match is at the start
    notes: list[str] = []
    budget = path.stat().st_size // 3
    got = live.match_recap([path], OWNERS, pvp_maps=[BG], maps=MAPS, max_bytes=budget, notes=notes)
    assert got is None and notes and "only its newest" in notes[0]


def test_constructed_older_logs_are_past_the_budget_once_a_tail_was_read(tmp_path: Path) -> None:
    old = tmp_path / "WoWCombatLog-040126_010000.txt"
    old.write_bytes(log(*_match(10)))
    new = tmp_path / "WoWCombatLog-040126_021630.txt"
    new.write_bytes(_session(last_match_after_padding=False))
    budget = new.stat().st_size // 2
    notes: list[str] = []
    got = live.match_recap(
        [old, new], OWNERS, pvp_maps=[BG], maps=MAPS, max_bytes=budget, notes=notes
    )
    assert got is None  # the old log's match is past the budget
    assert len(notes) == 1


def test_constructed_recap_matches_reads_the_newest_part_of_an_oversized_log(
    tmp_path: Path,
) -> None:
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    data = _session(last_match_after_padding=True)
    path.write_bytes(data)
    notes: list[str] = []

    def is_pvp(state: object) -> bool:
        return getattr(state, "instance_id", None) == BG

    found = recap.matches([path], OWNERS, is_pvp=is_pvp, max_bytes=len(data) // 3, notes=notes)
    assert [m.map_name for m in found] == [BG_NAME]  # only the match in the newest part
    assert len(notes) == 1 and "only its newest" in notes[0]
    whole = recap.matches([path], OWNERS, is_pvp=is_pvp)
    assert len(whole) == 2


def test_constructed_every_tail_of_a_reconnecting_match_gives_only_what_the_whole_read_gives(
    tmp_path: Path,
) -> None:
    """Sweep: a match with two reconnects (a header, then zone lines on the
    battleground and on 0 at the same time), a tail starting at every line
    start; each match a tail returns is one the whole read returns, with the
    same start and figures."""
    from _world_lines import HEADER, _at  # type: ignore[attr-defined]

    def rejoin(t: int) -> list[str]:
        return [
            _at(HEADER, t),
            zone(t, instance=BG, name=BG_NAME),
            zone(t, instance=0, name=BG_NAME),
            you_hit(FOE_D, t + 2),
            you_kill(FOE_D, t + 3),
        ]

    between = [you_hit(FOE_B, 80 + n % 5) for n in range(5)]
    lines = [
        zone(10, instance=BG, name=BG_NAME),
        you_hit(FOE_D, 15),
        you_kill(FOE_D, 16),
        *[you_hit(FOE_B, 20 + n % 50) for n in range(30)],
        *rejoin(75),
        *between,
        *rejoin(90),
        *between,
        *rejoin(100),
        you_hit(FOE_B, 105),
        zone(2000),
    ]
    data = log(*lines)
    path = tmp_path / "WoWCombatLog-040126_021630.txt"
    path.write_bytes(data)

    def is_pvp(state: object) -> bool:
        return getattr(state, "instance_id", None) == BG

    def figures(budget: int | None) -> set[tuple[int | None, int]]:
        found = (
            recap.matches([path], OWNERS, is_pvp=is_pvp)
            if budget is None
            else recap.matches([path], OWNERS, is_pvp=is_pvp, max_bytes=budget)
        )
        return {(m.started_at, m.player.killing_blows) for m in found}

    whole = figures(None)
    assert whole  # the control: the whole read gives the match
    starts = [0]
    for line in data.split(b"\n")[:-1]:
        starts.append(starts[-1] + len(line) + 1)
    for begin in starts[1:-1]:
        got = figures(len(data) - begin + 1)
        assert got <= whole, (begin, got, whole)

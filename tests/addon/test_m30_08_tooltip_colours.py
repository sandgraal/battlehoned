"""M30-08, part B: the crew book's tooltip block stands out (owner request,
2026-12-21: "can you make the notes a crazy color?").

Nothing here runs Lua (L3). Two halves:

1. Source pins: the colour table and the marker are the pinned ones, every
   `AddLine` in `tipShow` takes its colour from that table, and a colour is
   picked only by the book's own rating or battlehoned's own marks (a saved
   table), never by a value the client gave.
2. A model of `tipText` and `tipShow` over a stub client, with the exact
   lines and colours for a player met once, rated good with a note, rated
   bad and a Nemesis. `tipText` is also pinned in test_crew_tooltip.py and
   `recordText` in test_m22_04_tooltip_record.py.

CONSTRUCTED INPUT: every record is invented (no real player is named).
"""

from __future__ import annotations

from typing import Any

import test_lab_addon as g
import test_m22_04_tooltip_record as rec

CREW = g.ADDON / g.CREW_FILE

COLORS = (
    "local TIP_COLORS = { marker = { 1 , 0.1 , 0.8 } , crew = { 1 , 0.1 , 0.8 } , "
    "good = { 0.1 , 1 , 0.1 } , bad = { 1 , 0.1 , 0.1 } , note = { 0 , 1 , 1 } , "
    "record = { 1 , 0.5 , 0 } , danger = { 1 , 0.1 , 0.1 } , }"
)
MARKER = 'local TIP_MARKER = "* CREW *"'

# The colours as the model uses them: the table above, by name.
MAGENTA = (1, 0.1, 0.8)
GREEN = (0.1, 1, 0.1)
RED = (1, 0.1, 0.1)
CYAN = (0, 1, 1)
ORANGE = (1, 0.5, 0)
MARKER_TEXT = "* CREW *"


def _flow() -> g._Flow:
    return g._Flow(CREW, g._tokens(CREW))


def test_m30_08_the_colour_table_and_marker_are_the_pinned_ones() -> None:
    rendered = g._render(_flow().tokens)
    assert rendered.count(COLORS) == 1
    assert rendered.count(MARKER) == 1
    # The marker is plain ASCII, so every game font shows it.
    assert MARKER_TEXT.isascii()


def test_m30_08_every_colour_comes_from_the_table_by_the_books_own_values() -> None:
    """Labelled source scan: each AddLine in tipShow takes its three colour
    numbers from a local that is only ever set from TIP_COLORS, and the
    choices are made on the rating and the marks answered by tipText and
    recordText, which read a saved table."""
    flow = _flow()
    shown = rec._text(flow, "tipShow")
    assert shown.count("GameTooltip : AddLine (") == 4
    for local in ("head", "color"):
        assert f", {local} [ 1 ] , {local} [ 2 ] , {local} [ 3 ] , true )" in shown
    # No number is written in an AddLine: the colours are the table's only.
    for part in shown.split("GameTooltip : AddLine (")[1:]:
        call = part.split(")")[0]
        assert all(not x.strip().replace(".", "").isdigit() for x in call.split(",")), call
    # Each assignment to `color` is a field of the table, nothing else.
    assignments = [piece.split(" ")[0] for piece in shown.split("color = ")[1:]]
    assert assignments and all(a == "TIP_COLORS" for a in assignments), assignments
    # What picks one: the rating and the danger mark, compared to literals.
    assert 'if rating == "good" then' in shown and 'elseif rating == "bad" then' in shown
    assert "if danger == true then" in shown
    client = {name.split(".")[0] for name in g._std_globals()} - g.OWN_GLOBALS
    names = set(__import__("re").findall(r"[A-Za-z_][A-Za-z0-9_]*", shown))
    assert not names & client - {"GameTooltip"}, names & client


# ─── the model ──────────────────────────────────────────────────────────────

Line = tuple[str, tuple[float, float, float]]


def tip_text(c: rec.Client, key: str) -> tuple[str | None, str | None, str | None] | None:
    """`tipText`, line for line: the book's line, the rating, the note's
    line; None when the book holds none of the three."""
    if not rec._gate(c):
        return None
    assert c.book is not None
    entry = c.book["players"].get(key)
    if not isinstance(entry, dict):
        return None
    text = ""
    rating = None
    if entry.get("rating") == "good":
        text += " You rated good."
        rating = "good"
    elif entry.get("rating") == "bad":
        text += " You rated bad."
        rating = "bad"
    allied = entry["allied"] if rec._number(entry.get("allied")) else 0
    faced = entry["faced"] if rec._number(entry.get("faced")) else 0
    if allied > 0 or faced > 0:
        text += f" Battlegrounds: {rec._n(allied)} with you, {rec._n(faced)} against."
    line = f"Crew book:{text}" if text else None
    note = None
    if isinstance(entry.get("note"), str) and entry["note"] != "":
        note = "Your note: " + entry["note"]
    if line is None and note is None:
        return None
    return line, rating, note


def tip_show(c: rec.Client, key: str) -> list[Line]:
    """`tipShow`, line for line: the lines added and their colours."""
    if not rec._gate(c):
        return []
    parts = tip_text(c, key)
    text, rating, note = parts if parts else (None, None, None)
    record, danger = rec.record_parts(c, key)
    if text is None and note is None and record is None:
        return []
    lines: list[Line] = [(MARKER_TEXT, MAGENTA)]
    if text is not None:
        lines.append((text, {"good": GREEN, "bad": RED}.get(rating or "", MAGENTA)))
    if note is not None:
        lines.append((note, CYAN))
    if record is not None:
        lines.append((record, RED if danger else ORANGE))
    return lines


KEY = "Testplayer-Testrealm"


def _book(**entry: Any) -> rec.Client:
    return rec.Client(book={"players": {KEY: entry}})


def test_m30_08_a_player_met_once_in_a_battleground() -> None:
    c = _book(met=1, allied=1, faced=0)
    assert tip_show(c, KEY) == [
        ("* CREW *", MAGENTA),
        ("Crew book: Battlegrounds: 1 with you, 0 against.", MAGENTA),
    ]


def test_m30_08_a_bare_entry_adds_nothing() -> None:
    """Met once, nothing rated, noted or fought: no line, as before."""
    assert tip_show(_book(met=1), KEY) == []


def test_m30_08_rated_good_with_a_note() -> None:
    c = _book(met=3, rating="good", note="healer, never leaves", allied=2, faced=0)
    assert tip_show(c, KEY) == [
        ("* CREW *", MAGENTA),
        ("Crew book: You rated good. Battlegrounds: 2 with you, 0 against.", GREEN),
        ("Your note: healer, never leaves", CYAN),
    ]


def test_m30_08_rated_bad() -> None:
    c = _book(met=2, rating="bad")
    assert tip_show(c, KEY) == [
        ("* CREW *", MAGENTA),
        ("Crew book: You rated bad.", RED),
    ]


def test_m30_08_a_note_alone_has_its_own_cyan_line() -> None:
    c = _book(met=1, note="the one who pulls early")
    assert tip_show(c, KEY) == [
        ("* CREW *", MAGENTA),
        ("Your note: the one who pulls early", CYAN),
    ]


def test_m30_08_a_nemesis_record_is_red_and_a_plain_record_orange() -> None:
    row = {"fights": 7, "kills": 1, "deaths": 3, "matches": 4, "won": 1, "nemesis": True}
    c = rec.Client(
        book={"players": {KEY: {"met": 5, "rating": "bad", "faced": 0}}},
        desk=rec._desk({KEY: row}),
    )
    assert tip_show(c, KEY) == [
        ("* CREW *", MAGENTA),
        ("Crew book: You rated bad.", RED),
        (
            f"Fought 7{rec.TIP_TIMES} · your kills 1, theirs 3 · matches won 1 of 4 · Nemesis "
            "(battlehoned, 2026-11-24)",
            RED,
        ),
    ]
    row = {"fights": 2, "rival": True}
    c.desk = rec._desk({KEY: row})
    assert tip_show(c, KEY)[-1] == (
        f"Fought 2{rec.TIP_TIMES} · Rival team (battlehoned, 2026-11-24)",
        ORANGE,
    )
    # A kill-on-sight mark is red too.
    c.desk = rec._desk({KEY: {"kos": True}})
    assert tip_show(c, KEY)[-1] == ("on a Spy KOS list (battlehoned, 2026-11-24)", RED)


def test_m30_08_nothing_with_the_book_off_or_in_combat() -> None:
    for on, combat in ((False, False), (True, True)):
        c = _book(rating="good", note="x")
        c.on, c.combat = on, combat
        assert tip_show(c, KEY) == []

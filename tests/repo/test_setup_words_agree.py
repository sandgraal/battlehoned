"""The setup page quotes what `battlehoned setup` prints (M30-03, M30-20): a
careful player compares the two. Each quoted phrase must be in the program's
source and on the page, so that changing one without the other fails here."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PAGE = (ROOT / "web/src/components/account/LoginCode.tsx").read_text(encoding="utf-8")
PROGRAM = (ROOT / "lab/core/src/battlehoned/cli/_cmd_sync.py").read_text(encoding="utf-8")

# (the program's words, the page's words)
QUOTED = [
    ("Connect this computer to {name}?", "Connect this computer to battlehoned.com?"),
    ("is not the official site", "the address is not the official site"),
    ("Where the site keeps its data:", "Where"),  # the page splits it over a line: checked below
    ('"Open the site" will open:', "Open the site"),
    ("Send this to ", "Send this to battlehoned.com?"),
    ("Allow battlehoned to send these to", "Allow battlehoned to send these"),
    ("There is no character to send yet", "There is no character to send yet"),
]


def test_the_page_quotes_the_program() -> None:
    cmd_setup = (ROOT / "lab/core/src/battlehoned/cli/_cmd_setup.py").read_text(encoding="utf-8")
    for program, page in QUOTED:
        assert program in PROGRAM + cmd_setup, f"the program no longer says {program!r}"
        assert page in PAGE, f"the page no longer says {page!r}"
    assert "the site keeps its data" in PAGE


def test_the_official_site_never_prints_the_open_the_site_line() -> None:
    """The program prints it only for another address, so the page tells the
    player to look for it only there."""
    official = PROGRAM.split("if official:", 2)[1].split("else:", 1)[0]
    assert "Open the site" not in official

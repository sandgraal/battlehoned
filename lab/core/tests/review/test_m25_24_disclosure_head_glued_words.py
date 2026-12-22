# Probe from review of m25/24-addon-source-github; reproduces the disclosure head printing "battlehoned's onlynetwork traffic" (a lost space).
"""The disclosure head (ADR-0031) is printed on the first run and copied
into docs/NETWORK.md between the network markers. M25-24 changed "six" to
"seven" in `disclosure.HEAD` and dropped the space at the end of the first
string piece, so the two implicit-concatenated pieces glue into
"onlynetwork". The drift test passes because NETWORK.md is regenerated from
the same text.

Positive control: a head with the lost space, built in the test, is caught
by the same phrase check (the README's old copy, which served until M30-04,
is gone: the page now follows `main`).
"""

from __future__ import annotations

from pathlib import Path

from battlehoned import disclosure

REPO = Path(__file__).resolve().parents[4]
PHRASE = "battlehoned's only network traffic"


def test_positive_control_a_glued_head_lacks_the_phrase_constructed() -> None:
    glued = disclosure.HEAD.replace(PHRASE, "battlehoned's onlynetwork traffic")
    assert "onlynetwork" in glued and PHRASE not in glued


def test_the_head_keeps_the_space_between_only_and_network() -> None:
    assert "onlynetwork" not in disclosure.HEAD
    assert PHRASE in disclosure.HEAD


def test_network_md_keeps_the_space_between_only_and_network() -> None:
    text = (REPO / "docs" / "NETWORK.md").read_text(encoding="utf-8")
    assert "onlynetwork" not in text
    assert PHRASE in text

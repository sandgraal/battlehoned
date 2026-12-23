# Probe from review of m27/27-crew-sync; reproduces crewsync.build raising a
# ValidationError (and so `battlehoned sync` failing) on a crew database that
# crewdb accepts: crewdb keeps keys and texts up to 256 bytes, crewsync caps them
# at 160 characters.
"""CONSTRUCTED INPUT (AGENTS.md L8, the crew-book exception): invented books
from `_crew_build`, synced into a crew database under a redirected user data
directory. Nothing reads a real install or the network."""

# ruff: noqa: F811 - `make` is test_crewdb's fixture, imported and requested by name

from __future__ import annotations

import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from _crew_build import ACCOUNT, FLAVOR, KEY_A, book, player
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_crewdb import make  # noqa: F401 - the fixture

from battlehoned import crewdb, crewsync

LONG_GUILD = "G" * 200  # 200 bytes: within crewdb.TEXT_MAX_BYTES (256)
LONG_KEY = "K" * 180 + "-Fakerealm"  # 190 bytes: within crewdb.KEY_MAX_BYTES (256)


def test_positive_control_a_normal_book_builds(make: Any) -> None:
    env = make(book({KEY_A: player(rating="bad")}))
    env.sync()
    assert crewsync.build(FLAVOR, ACCOUNT)


def test_a_guild_crewdb_keeps_is_built(make: Any) -> None:
    env = make(book({KEY_A: player(rating="bad", guild=LONG_GUILD)}))
    env.sync()
    rows = crewdb.read(FLAVOR, ACCOUNT, None)
    assert any(r.guild == LONG_GUILD for r in rows)  # crewdb kept it
    assert crewsync.build(FLAVOR, ACCOUNT)  # raises pydantic ValidationError


def test_a_key_crewdb_keeps_is_built(make: Any) -> None:
    env = make(book({LONG_KEY: player(rating="good")}))
    env.sync()
    rows = crewdb.read(FLAVOR, ACCOUNT, None)
    assert any(r.key == LONG_KEY for r in rows)  # crewdb kept it
    assert crewsync.build(FLAVOR, ACCOUNT)  # raises pydantic ValidationError

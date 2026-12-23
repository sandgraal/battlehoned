# Probe from review of m30/02-setup-command; reproduces a first run (no record yet) or an unknown realm ending setup with no companion and no next step
# ruff: noqa: F811
"""M30-02 says: "When a character's realm is not known yet it says what to do
in one sentence and leaves the companion to finish by itself after the next
play session, instead of ending in an error."

On the capture-based Forever install, two runs of `battlehoned setup` with every
answer yes:

- a first-time player: the lab-addon was just installed, so no character has
  a Battlehoned.lua yet (the usual first run);
- a character whose record holds no realm (the real 71139 record:
  `realm_absent`) and no combat log naming it.

Both end with nothing sent, `shown` still False, so the companion is neither
set to start at login nor started, and the last thing said is "Run battlehoned
setup again then", with no word of playing a character. The companion cannot
finish anything by itself: it never runs. The positive control is the
committed first run with a record and a log, where the companion is set up.
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_setup import ALL_YES, LINE, Companion, quiet, run  # noqa: F401
from test_cli_sync import (  # noqa: F401
    FOREVER,
    Site,
    ingests,
    reports,
    root,
    site,
    user_data,
)

from battlehoned import sync


def _said(output: str) -> str:
    return " ".join(output.split())


LAST_STEP = "Step 4 of 4"


def _after_the_last_step(said: str) -> str:
    """What the companion step said. A split on a heading that is not there
    would return everything and pass for the wrong reason, so it must be."""
    assert LAST_STEP in said, f"no {LAST_STEP!r} heading in: {said[:200]}"
    return said.split(LAST_STEP)[-1]


def _the_companion_is_left_to_finish(said: str, quiet: Companion) -> bool:
    return (quiet.login_on or bool(quiet.started)) and "play" in _after_the_last_step(said)


def test_the_check_can_fail_constructed(quiet: Companion) -> None:
    """M30-20: after the steps were renumbered the old split matched nothing and
    the checks proved nothing. This one fails on a missing heading, and on a
    tail that does not say to play."""
    quiet.login_on = True
    with pytest.raises(AssertionError):
        _the_companion_is_left_to_finish("Step 5 of 5 ... play it", quiet)
    assert not _the_companion_is_left_to_finish("Step 4 of 4: the companion. Done.", quiet)
    assert _the_companion_is_left_to_finish(
        "Step 4 of 4: the companion. Go and play, then log out.", quiet
    )


def test_positive_control_record_and_log_set_up_the_companion_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert sync.read_state().shown is True
    assert quiet.login_on and quiet.started


def test_a_first_time_player_is_left_with_a_next_step_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    for f in (root / FOREVER / "WTF").rglob("WowLab.lua"):
        if f.parent.parent.name != "LABACCOUNTA":  # the character records only
            f.unlink()
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    said = _said(done.output)
    # Expected: the companion set up to finish after the next play session,
    # or at least one sentence saying to play the character, then log out.
    assert _the_companion_is_left_to_finish(said, quiet), _after_the_last_step(said)


def test_a_realm_not_known_yet_leaves_the_companion_to_finish_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    shutil.rmtree(root / FOREVER / "Logs")
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    said = _said(done.output)
    assert "realm is not known" in said
    assert _the_companion_is_left_to_finish(said, quiet), _after_the_last_step(said)

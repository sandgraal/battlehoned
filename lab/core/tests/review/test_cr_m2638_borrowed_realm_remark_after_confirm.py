# Probe from review of m26/38-realm-and-addons-list; reproduces the borrowed-realm remark printed only after the player confirmed the send
# ruff: noqa: F811  (fixtures imported from test_cli_sync are requested by name)
"""Constructed (L8: boundary inputs, labelled).

The first send shows the whole packet and asks before sending. When a
character's realm was borrowed from a sibling (an assumption, M26-38), the
remark that says so is in `notes`, which `finish` prints after the send. So
the player confirms a packet carrying a borrowed realm before being told it
is borrowed. The positive control shows the remark does exist on a dry run.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (fixtures: autouse install and user data)
    Site,
    _second_character,
    login,
    root,
    run,
    site,
    user_data,
)


def _setup(root: Path) -> None:
    login()
    other = _second_character(root)
    done = run("scopes", "--character", other, "--on", "gear_talents")
    assert done.exit_code == 0, done.output


def test_positive_control_the_remark_exists(site: Site, root: Path) -> None:
    _setup(root)
    done = run("--dry-run")
    assert "no realm in its record" in done.output


def test_the_remark_comes_before_the_question(site: Site, root: Path) -> None:
    _setup(root)
    done = run(stdin="n\n")
    asked = done.output.index("Send this to")
    assert "no realm in its record" in done.output[:asked], (
        "the player is asked to send a borrowed realm before being told it is borrowed"
    )

# Probe from review of m26/07-sync; reproduces a character's matches dropped when its 3 newest combat logs do not name it
# ruff: noqa: F811  (fixtures imported from test_cli_sync are requested by name)
"""Constructed (L8: boundary inputs, labelled).

`_cmd_sync._sync_items` builds one `CharacterRef` for the character from
the player's own unit name in the 3 newest combat logs (`_own_unit_name`)
and, when that fails (`character_ref` returns a string), returns no items
at all: the match summaries too, though every match summary already
carries its own ref, made by `battlehoned recap` from the unit name in that
match's own log. On Forever the record's realm is `realm_from ==
"full_name"`, so there is no fallback realm, and a player who played an
alt for their last three sessions cannot sync the main's matches.

Run against the owner's install read-only (dry run, state redirected),
with `_own_unit_name` returning None: `new` 0, the two final WSG/AB matches
gone, skipped "the character's realm is not known: ... the log does not
name the character in this match".

The probe uses `test_cli_sync`'s install (the macos-71139 capture) and its
constructed match stand-in, and adds three newer constructed combat logs
that name no one. The positive control is the same run without the three
newer logs: the match is in the packet.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from test_cli_sync import (  # noqa: F401  (fixtures: autouse install and user data)
    FOREVER,
    ME,
    constructed_match,
    matches,
    opt_in,
    root,
    run,
    site,
    user_data,
)

_NEWER = (
    "WoWCombatLog-090127_100000.txt",
    "WoWCombatLog-090227_100000.txt",
    "WoWCombatLog-090327_100000.txt",
)


def _add_newer_logs(root: Path) -> None:
    logs = root / FOREVER / "Logs"
    newest = max(p.stat().st_mtime for p in logs.iterdir())
    for n, name in enumerate(_NEWER, 1):
        path = logs / name
        path.write_text(
            "9/1/2027 10:00:00.000-6  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,"
            'BUILD_VERSION,1.60.1,PROJECT_ID,18\n9/1/2027 10:00:00.000-6  ZONE_CHANGE,1,"Durotar",0\n'
        )
        os.utime(path, (newest + n * 100, newest + n * 100))


def _sent_matches(report: dict[str, Any]) -> list[dict[str, Any]]:
    return [i for p in report["packets"] or [] for i in p["items"] if i["type"] == "match"]


def test_control_the_match_is_sent_when_a_newest_log_names_the_character(
    site: Any, matches: list[Any]
) -> None:
    matches.append(constructed_match(ref=ME))
    opt_in("--on", "matches")
    report = json.loads(run("--dry-run", "--json").stdout)
    assert [m["match_id"] for m in _sent_matches(report)] == [matches[0].match_id]


def test_a_match_is_still_sent_when_the_newest_logs_do_not_name_the_character(
    site: Any, matches: list[Any], root: Path
) -> None:
    matches.append(constructed_match(ref=ME))
    opt_in("--on", "matches")
    _add_newer_logs(root)
    report = json.loads(run("--dry-run", "--json").stdout)
    assert [m["match_id"] for m in _sent_matches(report)] == [matches[0].match_id], report[
        "skipped"
    ]

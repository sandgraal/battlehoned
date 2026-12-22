# Probe from review of m27/10-plan-kinds; reproduces the database queueing data-kind bodies that syncplan refuses.
"""The migration's checks and `syncplan` disagree on two kinds of body
(constructed, every one):

- a format character outside `_plan_text`'s list (a Unicode tag character,
  as in the Scotland flag emoji, or U+0600): the database queues it,
  `parse_plan` refuses it, so the plan can never be applied;
- a share string whose JSON is over the 192 KiB body cap (quotes,
  backslashes or line feeds escape to two bytes): `syncplan` takes it,
  the database refuses it, against `MAX_SHARE_CHARS`'s docstring.

The positive controls are bodies both sides take. Runs in the Postgres
container of `tests/web/test_sync_migration.py` (skipped without Docker).
"""

from __future__ import annotations

import json
import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "tests" / "web"))
from test_sync_migration import Postgres, _q
from test_sync_migration import pg as pg

from battlehoned import syncplan

C = "1/Constructeda"
CASES: list[tuple[str, str, Any]] = [
    ("control-note", "note", {"character": C, "text": "Bring the rod."}),
    ("control-share", "share_save", {"text": "!WA:2!" + "a" * 1000}),
    ("constructed-note-tag-flag", "note", {"character": C, "text": "flag \U000e0067\U000e007f"}),
    ("constructed-note-u0600", "note", {"character": C, "text": "a؀b"}),
    ("constructed-snap-tag", "snap_create", {"message": "x\U000e0041", "screenshots": False}),
    (
        "constructed-label-tag",
        "practice_save",
        {
            "file": None,
            "segment": 1,
            "gap": None,
            "since": None,
            "until": None,
            "label": "x\U000e0041",
        },
    ),
    ("constructed-share-quotes", "share_save", {"text": '"' * syncplan.MAX_SHARE_CHARS}),
    ("constructed-share-backslashes", "share_save", {"text": "\\" * 100_000}),
]


def _python_takes(kind: str, body: Any) -> bool:
    now = datetime.now(UTC)
    raw = {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "kind": kind,
        "body": body,
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(hours=1)).isoformat(),
    }
    try:
        syncplan.parse_plan(raw)
    except syncplan.PlanError:
        return False
    return True


@pytest.mark.parametrize(("name", "kind", "body"), CASES, ids=[c[0] for c in CASES])
def test_the_database_and_syncplan_agree(pg: Postgres, name: str, kind: str, body: Any) -> None:
    doc = _q(json.dumps(body))
    # The plans table's body check, as the plans migration writes it.
    sql = pg.value(
        f"select octet_length({doc}::jsonb::text) <= 196608 "
        f"and public._valid_plan({_q(kind)}, {doc}::jsonb);"
    )
    assert (sql == "t") == _python_takes(kind, body), (name, sql)

# Probe from review of m27/23-read-requests; reproduces the site queuing a no-break-space-only lookup text that wowlab refuses as invalid.
"""`_request_words` (SQL) takes a text that holds `\\S` by Postgres's class;
`syncrequest._words` refuses one whose `str.strip()` is empty. U+00A0,
U+2007 and U+202F are whitespace to Python but not to Postgres, so the site
queues a request the PC can only refuse (`invalid`). The ticket's both-ways
check (`test_requests_migration.py`) has only ASCII blanks. The positive
control is an ASCII-blank text, which both refuse.

Needs Docker and the pinned Postgres image, as `tests/web/` does; skipped
otherwise. Every request here is constructed.
"""

from __future__ import annotations

import sys
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "tests" / "web"))

from test_requests_migration import PLAYER, _insert
from test_requests_migration import tokens as tokens
from test_sync_migration import Postgres
from test_sync_migration import pg as pg

from wowlab_core import syncrequest


def _python_takes(text: str) -> bool:
    now = datetime.now(UTC)
    raw = {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "command": "lookup",
        "args": {"flavor": None, "text": text, "kind": None, "limit": 1},
        "created_at": (now - timedelta(minutes=1)).isoformat(),
        "expires_at": (now + timedelta(hours=1)).isoformat(),
    }
    try:
        syncrequest.parse_request(raw)
    except syncrequest.RequestError:
        return False
    return True


def _sql_takes(pg: Postgres, text: str) -> bool:
    pg.run("delete from public.requests;")
    args = {"flavor": None, "text": text, "kind": None, "limit": 1}
    done = pg.run(_insert("lookup", args), check=False, role="authenticated", uid=PLAYER)
    return done.returncode == 0


def test_positive_control_ascii_blank_refused_by_both(pg: Postgres, tokens: dict[str, str]) -> None:
    assert not _python_takes("   ")
    assert not _sql_takes(pg, "   ")


@pytest.mark.parametrize(
    "text", [chr(0xA0), chr(0x2007), chr(0x202F)], ids=["nbsp", "figure", "narrow"]
)
def test_no_break_space_only_text_agrees(pg: Postgres, tokens: dict[str, str], text: str) -> None:
    assert _python_takes(text) == _sql_takes(pg, text)

"""The migration that adds M27-03's report kinds (`*_report_kinds.sql`).

The database takes exactly `syncpacket.REPORT_KINDS`: by the table's check,
and, where the bounds migration (M26-28) is applied, by
`public._valid_report_item()`. The behaviour tests run every migration in a
Postgres container, with `test_sync_migration.py`'s harness (skipped as it
is, without Docker or the pinned image); the others read the SQL.

Players and packets here are constructed. The report bodies are the committed
`web/fixtures/reports/<kind>.json` under a constructed character, so each new
kind goes the whole way: the model, the packet, `sync_reports`.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from test_sync_migration import (
    MIGRATIONS,
    Postgres,
    _login,
    _q,
)
from test_sync_migration import pg as pg  # the module-scoped container

from battlehoned import syncpacket

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "web" / "fixtures" / "reports"
MIGRATION = next(m for m in MIGRATIONS if m.name.endswith("_report_kinds.sql"))
ADDED = syncpacket.REPORT_KINDS[syncpacket.REPORT_KINDS.index("char kept") :]
ME = syncpacket.CharacterRef(name="Constructedkinds", realm="Constructed Realm", region="us")
PLAYER = "00000000-0000-4000-8000-0000000027a3"


def _lists(text: str) -> Iterator[list[str]]:
    for block in re.finditer(r"(?:check \(kind in|'kind'\) in) \((.*?)\)\s*(?:\)|and)", text, re.S):
        yield re.findall(r"'([^']*)'", block.group(1))


def test_the_migration_lists_exactly_the_report_kinds() -> None:
    lists = list(_lists(MIGRATION.read_text(encoding="utf-8")))
    assert lists == [list(syncpacket.REPORT_KINDS)] * 2  # the check, and the function
    assert not any(kind.startswith("crew") for kind in syncpacket.REPORT_KINDS)


def test_it_sorts_after_the_reports_migration() -> None:
    names = [m.name for m in MIGRATIONS]
    reports = next(n for n in names if n.endswith("_reports.sql"))
    assert names.index(MIGRATION.name) > names.index(reports)


def _packet(kind: str) -> str:
    name = kind.replace(" --", "--").replace(" ", "-") + ".json"
    stored = json.loads((FIXTURES / name).read_text(encoding="utf-8"))
    item = syncpacket.ReportItem.model_validate(
        {**stored, "character": ME, "synced_at": datetime(2026, 12, 15, tzinfo=UTC)}
    )
    packet = syncpacket.SyncPacket(client_version="0.0.0", scopes=["reports"], items=[item])
    return json.dumps(packet.model_dump(mode="json"))


@pytest.fixture(scope="module")
def token(pg: Postgres) -> str:
    pg.run(f"insert into auth.users (id) values ('{PLAYER}');")
    return _login(pg, PLAYER)


@pytest.mark.parametrize("kind", ADDED)
def test_each_new_kind_is_stored(pg: Postgres, token: str, kind: str) -> None:
    sql = f"select public.sync_reports({_q(token)}, {_q(_packet(kind))}::jsonb);"
    assert json.loads(pg.value(sql, role="anon")) == {"reports": 1}
    stored: Any = pg.value(
        f"select count(*) from public.reports where player_id = '{PLAYER}' and kind = {_q(kind)};"
    )
    assert int(stored) == 1


def test_an_unlisted_kind_is_still_refused(pg: Postgres, token: str) -> None:
    packet = json.loads(_packet("talents list"))
    packet["items"][0]["kind"] = "crew list"
    sql = f"select public.sync_reports({_q(token)}, {_q(json.dumps(packet))}::jsonb);"
    pg.fails(sql, role="anon")

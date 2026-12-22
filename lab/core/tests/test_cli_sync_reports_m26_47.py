"""M26-47: the reports of one sync pass run on one pool. What each character
is sent is what it was sent when each had a pool of its own (the same
items, in the same order); a report that names no character runs once for
all of them, also while it is still running; the slowest start first; and
the progress lines count truthfully.

Constructed: the child `battlehoned` is replaced by the committed report fixtures
(`web/fixtures/reports/`; provenance row in `web/fixtures/README.md`), and
the install is a path that is never opened."""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any

import _user_dirs
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_cli_sync import FOREVER, REPORTS, _kind_of

from battlehoned import cli, sync, syncpacket
from battlehoned.cli import _cmd_sync

ROOT = Path("/constructed/install")


def _rows() -> list[sync.CharacterScopes]:
    return [
        sync.CharacterScopes(
            flavor=FOREVER,
            account="ACCOUNT",
            character=f"1/{name}",
            scopes=["reports"],
            set_at="2026-12-15T00:00:00+00:00",
        )
        for name in ("Sandgraal-Rizzen", "Other-Rizzen", "Third-Rizzen")
    ]


def _refs(rows: list[sync.CharacterScopes]) -> list[syncpacket.CharacterRef]:
    return [
        syncpacket.CharacterRef(name=r.character.split("/")[1], realm="Roleplay PvP", region="us")
        for r in rows
    ]


class _Children:
    """The replaced child: answers with the fixture's body, keeps what ran."""

    def __init__(self, delay: float = 0.0) -> None:
        self.argv: list[list[str]] = []
        self.delay = delay
        self.lock = threading.Lock()

    def __call__(self, argv: list[str]) -> tuple[int, str]:
        with self.lock:
            self.argv.append(argv)
        time.sleep(self.delay)
        kind = _kind_of(argv)
        name = kind.replace(" --", "--").replace(" ", "-") + ".json"
        body = json.loads((REPORTS / name).read_text(encoding="utf-8"))["body"]
        return 0, json.dumps(body)


@pytest.fixture(autouse=True)
def _home(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _user_dirs.redirect_user_dirs(monkeypatch, tmp_path / "home", separate=False)


def _dump(found: tuple[list[syncpacket.SyncItem], list[str]]) -> Any:
    items, notes = found
    return [i.model_dump(mode="json") | {"synced_at": None} for i in items], notes


def test_each_character_is_sent_what_a_pool_of_its_own_built_constructed() -> None:
    rows = _rows()
    refs = _refs(rows)
    alone = [
        _cmd_sync._sync_reports(r, ref, ROOT, _Children(), None)
        for r, ref in zip(rows, refs, strict=True)
    ]
    children = _Children(delay=0.01)
    cache: dict[Any, Any] = {}
    with _cmd_sync._ReportPool(children, cache) as pool:
        started = [
            _cmd_sync._start_reports(r, ref, ROOT, pool) for r, ref in zip(rows, refs, strict=True)
        ]
        together = [_cmd_sync._finish_reports(s) for s in started]
    for one, many in zip(alone, together, strict=True):
        assert [i.kind for i in one[0]] == [i.kind for i in many[0]]
        assert _dump(one) == _dump(many)


def test_a_report_naming_no_character_runs_once_for_all_constructed() -> None:
    rows = _rows()
    refs = _refs(rows)
    children = _Children(delay=0.05)  # slow enough that all are in flight together
    with _cmd_sync._ReportPool(children, {}) as pool:
        started = [
            _cmd_sync._start_reports(r, ref, ROOT, pool) for r, ref in zip(rows, refs, strict=True)
        ]
        for s in started:
            _cmd_sync._finish_reports(s)
    argvs = [tuple(a) for a in children.argv]
    assert len(argvs) == len(set(argvs)), "a command line ran twice"
    wide = [a for a in argvs if not any(x.startswith("--character") for x in a)]
    per = [a for a in argvs if any(x.startswith("--character") for x in a)]
    assert len(wide) > 3 and per
    # one run of each wide kind; each per-character kind once per character
    assert len(wide) + len(per) == len(argvs)
    assert len(per) % len(rows) == 0


def test_the_slowest_reports_start_first_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(_cmd_sync, "_report_workers", lambda: 1)
    rows = _rows()[:2]
    refs = _refs(rows)
    children = _Children()
    with _cmd_sync._ReportPool(children, {}) as pool:
        started = [
            _cmd_sync._start_reports(r, ref, ROOT, pool) for r, ref in zip(rows, refs, strict=True)
        ]
        for s in started:
            _cmd_sync._finish_reports(s)
    ran = [_kind_of(a) for a in children.argv]
    assert ran[:3] == list(_cmd_sync._REPORT_LONGEST_FIRST)


def test_progress_counts_per_character_and_ends_at_its_total_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    lines: list[tuple[Any, ...]] = []
    monkeypatch.setattr(_cmd_sync, "_note", lambda message, *values: lines.append(values))
    rows = _rows()[:2]
    refs = _refs(rows)
    with _cmd_sync._ReportPool(_Children(delay=0.01), {}) as pool:
        started = [
            _cmd_sync._start_reports(r, ref, ROOT, pool) for r, ref in zip(rows, refs, strict=True)
        ]
        for s in started:
            _cmd_sync._finish_reports(s)
    total = len(cli._REPORT_RUN)
    for ref in refs:
        counts = [v[0] for v in lines if len(v) == 4 and v[2] == ref.name]
        assert counts == list(range(1, total + 1)), ref.name
        assert {v[3] for v in lines if len(v) == 4 and v[2] == ref.name} == set(cli._REPORT_RUN)
    assert sum(1 for v in lines if len(v) == 3) == len(rows)  # "Built N reports"

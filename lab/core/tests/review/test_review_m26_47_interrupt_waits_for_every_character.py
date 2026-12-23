# Probe from review of m26/47-faster-sync; reproduces a Ctrl-C (or any exception) while the pass waits on one character running every other character's queued reports before it propagates.
"""Constructed: the child `battlehoned` is replaced by the committed report
fixtures (as in `test_cli_sync_reports_m26_47.py`); the install is a path that
is never opened. On main each character had its own pool, so an interrupt
while waiting on the first character ran at most that character's reports.
With one pool for the pass (`_ReportPool.__exit__` is `shutdown(wait=True)`
with no `cancel_futures`), every queued report of every character still
starts after the interrupt."""

from __future__ import annotations

import sys
from collections.abc import Generator
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_cli_sync_reports_m26_47 import ROOT, _Children, _home, _refs, _rows  # noqa: F401

from battlehoned.cli import _cmd_sync


def _pass(monkeypatch: pytest.MonkeyPatch, interrupt: bool) -> tuple[_Children, int]:
    monkeypatch.setattr(_cmd_sync, "_report_workers", lambda: 2)
    rows = _rows()
    refs = _refs(rows)
    children = _Children(delay=0.05)
    calls = {"n": 0}

    def steps(
        row: Any, root: Any, cache: Any, pool: Any, *, dest: Any, remarks: Any
    ) -> Generator[None, None, Any]:
        n = calls["n"]
        calls["n"] += 1
        started = _cmd_sync._start_reports(row, refs[n], ROOT, pool)
        yield
        if interrupt and n == 0:
            started.futures[0].result()
            raise KeyboardInterrupt  # Ctrl-C while the pass waits on the first character
        return _cmd_sync._finish_reports(started)

    monkeypatch.setattr(_cmd_sync, "_sync_steps", steps)
    if interrupt:
        with pytest.raises(KeyboardInterrupt):
            _cmd_sync._sync_each(rows, ROOT, {}, children)
    else:
        _cmd_sync._sync_each(rows, ROOT, {}, children)
    return children, len(_cmd_sync._REPORT_RUN)


def test_positive_control_a_whole_pass_runs_more_than_one_characters_reports_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    children, per = _pass(monkeypatch, interrupt=False)
    assert len(children.argv) > per


def test_an_interrupt_on_the_first_character_runs_no_other_characters_reports_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    children, per = _pass(monkeypatch, interrupt=True)
    assert len(children.argv) <= per, (
        f"{len(children.argv)} reports ran after Ctrl-C on the first character (main: at most {per})"
    )

# ruff: noqa: F811
"""Quit is said at once and takes effect at the next safe point (M31-26):
the loop, the CLI's passes and the second start. The tray's side is in
`test_tray`, the item data download's in `test_cli_sync_item_data`.

Constructed: the site and report runs of `test_cli_sync`; no game, no tray."""

from __future__ import annotations

import contextlib
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

import psutil
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    Site,
    ingests,
    login,
    opt_in,
    report_calls,
    reports,
    root,
    site,
    user_data,
)
from typer.testing import CliRunner

from battlehoned import cli, companion, companionlock, sync
from battlehoned.cli import _cmd_companion, _cmd_sync

posix = pytest.mark.skipif(sys.platform == "win32", reason="POSIX flock")


@pytest.fixture(autouse=True)
def shown_login(site: Site, user_data: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})
    # The owner may be playing: the probe must not see the real game.
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    login()
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))


def _loop(ran: list[str], said: list[str], **over: Any) -> companion.Companion:
    def passes(name: str) -> Any:
        def one() -> companion.PassResult:
            ran.append(name)
            return companion.PassResult()

        return one

    fields: dict[str, Any] = {
        "watched": lambda: (("log", 1, 1),),
        "sync_pass": passes("matches"),
        "plans_pass": passes("plans"),
        "requests_pass": passes("requests"),
        "saved_watched": lambda: ((), False),
        "full_pass": passes("full"),
        "paused": lambda: False,
        "set_paused": lambda _p: None,
        "say": lambda line, *values: said.append(line.format(*values)),
    }
    return companion.Companion(**(fields | over))


def test_quit_is_said_once_and_marked_once_constructed() -> None:
    said: list[str] = []
    marked: list[int] = []
    loop = _loop([], said, on_quit=lambda: marked.append(1))
    loop.controls().quit()
    loop.controls().quit()
    assert loop.stopped and marked == [1]
    assert said == ["Quitting: the companion finishes the step it is on, then closes."]


def test_quit_during_the_plans_pass_starts_nothing_more_constructed() -> None:
    ran: list[str] = []
    loop = _loop(ran, [])

    def plans() -> companion.PassResult:
        ran.append("plans")
        loop.ask_to_quit()
        return companion.PassResult()

    loop.plans_pass = plans
    loop.tick()
    assert ran == ["plans"]


def test_quit_during_the_later_download_starts_no_full_pass_constructed() -> None:
    ran: list[str] = []
    loop = _loop(ran, [])

    def retry() -> bool:
        loop.ask_to_quit()
        return True

    loop.full_retry = retry
    loop.tick()
    assert ran == ["plans", "requests"]


def test_sync_now_cut_off_by_quit_is_not_called_done_constructed() -> None:
    said: list[str] = []
    loop = _loop([], said, full_pass=None, plans_pass=None, requests_pass=None)

    def matches() -> companion.PassResult:
        loop.ask_to_quit()
        return companion.PassResult()

    loop.sync_pass = matches
    loop.sync_now()
    loop.tick()
    assert "Sync now: done." not in said


def test_the_loop_does_not_sleep_after_quit_constructed() -> None:
    slept: list[float] = []
    loop = _loop([], [], sleep=slept.append)
    loop.full_pass = lambda: (loop.ask_to_quit(), companion.PassResult())[1]
    loop.run()
    assert slept == []


# ─── inside the CLI's passes ─────────────────────────────────────────────────


def test_no_further_character_is_read_after_quit_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    read: list[Any] = []

    def items(row: Any, *a: Any, **k: Any) -> Any:
        read.append(row)
        return [], []

    monkeypatch.setattr(_cmd_sync, "_sync_items", items)
    rows: list[Any] = ["one", "two", "three"]
    found = _cmd_sync._sync_each(rows, None, stopping=lambda: bool(read))
    assert read == ["one"] and found == []


def test_a_queued_report_is_not_run_and_not_cached_after_quit_constructed() -> None:
    ran: list[list[str]] = []
    cache: Any = {}

    def run_report(argv: list[str]) -> tuple[int, str]:
        ran.append(argv)
        return 0, "{}"

    with _cmd_sync._ReportPool(run_report, cache, lambda: True) as pool:
        code, _ = pool.submit(["doctor"]).result()
    assert ran == [] and cache == {} and code != 0


def test_quit_while_reports_are_built_sends_nothing_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    result = _cmd_companion._full_pass(None, None, stopping=lambda: bool(reports["argv"]))
    assert ingests(site) == [] and not result.sent and result.message is None
    assert not result.retry and not result.stop


def test_quit_between_packets_sends_no_further_one_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    # Two packets (reports go alone); Quit lands while the first is being sent.
    result = _cmd_companion._full_pass(None, None, stopping=lambda: bool(ingests(site)))
    assert len(ingests(site)) == 1 and report_calls(site) == [] and result.sent
    # What went is kept as sent; the next run sends the rest and only that.
    assert _cmd_companion._full_pass(None, None).sent
    assert len(ingests(site)) == 1 and len(report_calls(site)) == 1


def test_a_plan_that_began_is_finished_and_the_next_is_not_begun_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    began: list[str] = []
    finished: list[str] = []
    asked = [False]

    def take(_site: Any, _token: Any, entry: str, *a: Any, **k: Any) -> None:
        began.append(entry)
        asked[0] = True  # Quit, while this one is being applied
        finished.append(entry)

    monkeypatch.setattr(_cmd_sync, "_take_one", take)
    monkeypatch.setattr(_cmd_sync, "_still_logged_in", lambda _t: None)
    monkeypatch.setattr(sync, "pending_plans", lambda *_a: ["first", "second"])
    monkeypatch.setattr(sync, "plans_lock", lambda: contextlib.nullcontext(True))
    none: Any = None
    tally = _cmd_sync._take_plans(
        none, none, account=None, root=None, flavor=None, seen=set(), stopping=lambda: asked[0]
    )
    assert began == finished == ["first"] and tally.waiting == 1


def test_no_plan_is_fetched_after_quit_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    fetched: list[int] = []
    monkeypatch.setattr(sync, "pending_plans", lambda *_a: fetched.append(1))
    monkeypatch.setattr(sync, "plans_lock", lambda: contextlib.nullcontext(True))
    none: Any = None
    _cmd_sync._take_plans(
        none, none, account=None, root=None, flavor=None, seen=set(), stopping=lambda: True
    )
    assert fetched == []


# ─── starting while the old one is finishing ─────────────────────────────────

_HOLD_AND_QUIT = """
import sys
from battlehoned import companionlock
import platformdirs
from pathlib import Path
base = Path(sys.argv[1])
platformdirs.user_data_path = lambda *a, **k: base
with companionlock.hold():
    companionlock.mark_quitting()
    print("ready", flush=True)
    sys.stdin.readline()
"""


def _start() -> Any:
    return CliRunner().invoke(cli.app, ["companion"])


@posix
def test_a_start_while_the_old_one_finishes_says_so_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ran: list[bool] = []
    monkeypatch.setattr(_cmd_companion, "_companion_loop", lambda *a: ran.append(True))
    with companionlock.hold():
        ordinary = _start()
        companionlock.mark_quitting()
        finishing = _start()
    assert "The companion is already running." in ordinary.output
    assert "The companion is still quitting" in " ".join(finishing.output.split())
    assert "already running" not in finishing.output
    assert ran == [] and finishing.exit_code == 0
    # The mark went with the lock: the next start runs.
    assert companionlock.quitting() is False
    assert _start().exit_code == 0 and ran == [True]


def test_a_mark_that_cannot_be_opened_is_not_quitting_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    mark = companionlock.quitting_path()
    mark.parent.mkdir(parents=True, exist_ok=True)
    mark.write_bytes(b"")
    real = os.open

    def refused(path: Any, *args: Any, **kwargs: Any) -> int:
        if Path(path) == mark:
            raise PermissionError(13, "constructed: refused")
        return real(path, *args, **kwargs)

    monkeypatch.setattr(os, "open", refused)
    assert companionlock.quitting() is False
    # `held`, which the move of the old folder asks, stays careful.
    assert companionlock.held(mark) is True


def test_the_mark_of_a_process_that_died_means_nothing_constructed(tmp_path: Path) -> None:
    base = companionlock.lock_path().parent
    other = subprocess.Popen(
        [sys.executable, "-c", _HOLD_AND_QUIT, str(base)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    try:
        assert other.stdout is not None
        assert other.stdout.readline().strip() == "ready"
        assert companionlock.running() and companionlock.quitting()
    finally:
        other.kill()  # this test's own child
        other.wait(timeout=10)
    assert not companionlock.running() and not companionlock.quitting()

# ruff: noqa: F811
"""The background companion (M26-30): its timing (`wowlab_core.companion`) and
`wowlab companion`, through the CLI's own send and a mocked transport.

Constructed: the logs are bare files whose size changes, and the matches are
`test_cli_sync`'s constructed summaries."""

from __future__ import annotations

import json
import socket
from pathlib import Path
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    FOREVER,
    Site,
    constructed_match,
    ingests,
    login,
    matches,
    opt_in,
    root,
    run,
    site,
    user_data,
)

from wowlab_core import cli, companion, sync

pytestmark = pytest.mark.filterwarnings("ignore")


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def make(
    clock: Clock, fingerprints: list[companion.Fingerprint], calls: list[str], **kw: Any
) -> companion.Companion:
    state = {"paused": False}
    box = {"fp": fingerprints[0]}

    def watched() -> companion.Fingerprint:
        return box["fp"]

    def one() -> companion.PassResult:
        calls.append("pass")
        return kw.pop("result", companion.PassResult())

    c = companion.Companion(
        watched=watched,
        sync_pass=one,
        paused=lambda: state["paused"],
        set_paused=lambda p: state.update(paused=p),
        clock=clock,
    )
    c._box = box  # type: ignore[attr-defined]
    c._state = state  # type: ignore[attr-defined]
    return c


def grow(c: companion.Companion, size: int) -> None:
    c._box["fp"] = (("log", size, size),)  # type: ignore[attr-defined]


def test_a_growing_log_passes_provisionally_then_finally_once_quiet_constructed() -> None:
    clock, calls = Clock(), []
    c = make(clock, [(("log", 1, 1),)], calls)
    c.tick()  # the baseline: what the logs hold at start is sent
    assert calls == ["pass"]
    clock.now += 5
    grow(c, 2)
    c.tick()  # inside the provisional interval
    assert calls == ["pass"]
    clock.now += 15
    grow(c, 3)
    c.tick()
    assert calls == ["pass", "pass"]
    clock.now += 5
    grow(c, 4)  # the flush adds the last lines inside the interval: no pass yet
    c.tick()
    assert calls == ["pass", "pass"]
    clock.now += 100  # quiet: the log flushed
    c.tick()
    assert calls == ["pass", "pass", "pass"]
    clock.now += 500
    c.tick()
    assert len(calls) == 3  # nothing changed: nothing runs


def test_pause_stops_passes_and_resume_goes_on_constructed() -> None:
    clock, calls = Clock(), []
    c = make(clock, [(("log", 1, 1),)], calls)
    c.controls().pause()
    c.tick()
    clock.now += 100
    c.controls().sync_now()
    c.tick()
    assert calls == []
    c.controls().resume()
    c.tick()
    assert calls == ["pass"]


def test_sync_now_runs_a_pass_constructed() -> None:
    clock, calls = Clock(), []
    c = make(clock, [(("log", 1, 1),)], calls)
    c.tick()
    c.controls().sync_now()
    c.tick()
    assert calls == ["pass", "pass"]


def test_a_site_that_is_down_backs_off_and_a_lost_login_stops_constructed() -> None:
    clock, calls = Clock(), []
    c = make(clock, [(("log", 1, 1),)], calls)
    c.sync_pass = lambda: (calls.append("pass"), companion.PassResult(retry=True))[1]
    c.tick()
    clock.now += 10
    c.tick()
    assert calls == ["pass"]  # waiting
    clock.now += 100
    c.tick()
    assert calls == ["pass", "pass"]
    c.sync_pass = lambda: companion.PassResult(stop=True, message="logged out")
    clock.now += 2000
    c.tick()
    assert c.stopped


def test_the_fingerprint_reads_only_metadata_constructed(tmp_path: Path) -> None:
    logs = tmp_path / "Logs"
    logs.mkdir()
    (logs / "WoWCombatLog-010124_000000.txt").write_bytes(b"x")
    before = companion.fingerprint([logs])
    assert len(before) == 1
    (logs / "WoWCombatLog-010124_000000.txt").write_bytes(b"xy")
    assert companion.fingerprint([logs]) != before
    assert companion.fingerprint([tmp_path / "gone"]) == ()


def _start(clock: Clock | None = None) -> companion.Companion:
    state = sync.read_state()
    assert state.shown
    return companion.Companion(
        watched=lambda: (("log", 1, 1),),
        sync_pass=lambda: cli._cmd_companion._one_pass(None, None),
        paused=lambda: sync.read_state().paused,
        set_paused=lambda p: sync.save_state(sync.read_state().model_copy(update={"paused": p})),
        clock=clock or Clock(),
    )


def test_a_match_gives_one_provisional_and_one_final_sync_constructed(
    site: Site, matches: list[Any]
) -> None:
    login()
    opt_in("--on", "matches")
    matches.append(constructed_match("provisional"))
    assert run("--yes").exit_code == 0  # the player's first, shown send
    assert len(ingests(site)) == 1
    matches.append(constructed_match("provisional"))
    matches.clear()
    c, clock = _start(), Clock()
    c.clock = clock
    matches.append(constructed_match("provisional"))
    c.tick()
    assert len(ingests(site)) == 1  # already sent: not again
    matches[:] = [constructed_match("final")]
    clock.now += 100
    c._now_wanted.set()
    c.tick()
    sent = ingests(site)
    assert [i["body"]["packet"]["items"][0]["status"] for i in sent] == ["provisional", "final"]
    assert "paused" not in json.dumps(sent[1]["body"]["packet"])


def test_a_companion_from_nothing_sends_provisional_then_final_constructed(
    site: Site, matches: list[Any]
) -> None:
    login()
    opt_in("--on", "matches")
    # The shown flag is the player's: set as `wowlab sync --show` leaves it.
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    clock = Clock()
    c = _start(clock)
    matches.append(constructed_match("provisional"))
    c.tick()
    matches[:] = [constructed_match("final")]
    c._last = (("log", 2, 2),)
    c.watched = lambda: (("log", 2, 2),)
    c.tick()
    clock.now += 100
    c.tick()
    statuses = [i["body"]["packet"]["items"][0]["status"] for i in ingests(site)]
    assert statuses == ["provisional", "final"]


def test_pause_sends_nothing_through_the_cli_path_constructed(
    site: Site, matches: list[Any]
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "paused": True}))
    matches.append(constructed_match("final"))
    c = _start()
    c.tick()
    assert ingests(site) == []


def test_nothing_is_sent_without_the_matches_scope_constructed(
    site: Site, matches: list[Any]
) -> None:
    login()
    opt_in("--on", "gear_talents")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    c = _start()
    c.tick()
    assert ingests(site) == []


def test_the_command_refuses_before_the_packet_was_shown_constructed(site: Site) -> None:
    login()
    opt_in("--on", "matches")
    done = run_companion()
    assert done.exit_code != 0


def run_companion(*args: str) -> Any:
    from typer.testing import CliRunner

    return CliRunner().invoke(cli.app, ["companion", *args])


def test_nothing_listens_constructed(
    monkeypatch: pytest.MonkeyPatch, site: Site, matches: list[Any]
) -> None:
    def refuse(*a: object, **k: object) -> None:
        raise AssertionError("the companion opened a listening socket")

    monkeypatch.setattr(socket.socket, "listen", refuse)
    monkeypatch.setattr(socket.socket, "bind", refuse)
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    _start().tick()
    assert len(ingests(site)) == 1


def test_forever_constant_is_used() -> None:
    assert FOREVER

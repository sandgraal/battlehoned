# ruff: noqa: F811
"""The background companion (M26-30): its timing (`battlehoned.companion`) and
`battlehoned companion`, through the CLI's own send and a mocked transport.

Constructed: the logs are bare files whose size changes, and the matches are
`test_cli_sync`'s constructed summaries."""

from __future__ import annotations

import json
import socket
from pathlib import Path
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (the autouse fixtures and helpers)
    CHARACTER,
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

from battlehoned import cli, companion, sync, syncpacket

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
    # The shown flag is the player's: set as `battlehoned sync --show` leaves it.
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


def test_the_command_starts_idle_before_the_first_yes_and_sends_nothing_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """M30-10: a login that was never agreed to no longer ends the companion
    (a login item has no terminal to say why); it says what is needed and
    waits. The loop is cut to two ticks here."""
    login()
    opt_in("--on", "matches")
    matches.append(constructed_match("final"))

    def two_ticks(self: companion.Companion) -> None:
        self.tick()
        self.tick()

    monkeypatch.setattr(companion.Companion, "run", two_ticks)
    done = run_companion()
    assert done.exit_code == 0, done.output
    assert done.output.count("Finish the setup") == 1
    assert ingests(site) == []


def run_companion(*args: str) -> Any:
    import importlib

    from typer.testing import CliRunner

    # The command modules load lazily by the first word typed (`_common`'s
    # table); `invoke` skips that, so an earlier test's import used to decide
    # whether `--tray` existed. A player's `battlehoned companion` always loads it.
    importlib.import_module("battlehoned.cli._cmd_companion")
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


POP = Path(__file__).resolve().parent / "fixtures" / "macos-71346" / "forever" / "Logs"
POP_NAME = "WoWCombatLog-103127_090234.txt"


def test_a_real_log_gives_a_provisional_then_a_final_sync_after_quiet(
    root: Path, site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No stand-in for recap: the owner's real queue-pop log (M26-06's
    fixture, `macos-71346`, provenance in its README) is put in the capture's
    Logs folder cut before its exit line (what the client has written while
    the match runs), then whole. Real `battlehoned.companion.fingerprint`
    watches the folder; the final summary arrives by the quiet-time pass."""
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    data = (POP / POP_NAME).read_bytes()
    lines = data.splitlines(keepends=True)
    cut = b"".join(lines[:54])  # up to the line before the exit zone change
    logs = root / FOREVER / "Logs"
    for old in logs.iterdir():
        old.unlink()
    (logs / POP_NAME).write_bytes(cut)
    # The game is running while the match is logged.
    monkeypatch.setattr(cli._cmd_recap, "_client_running", lambda *a: True)
    clock = Clock()
    c = companion.Companion(
        watched=lambda: companion.fingerprint([logs]),
        sync_pass=lambda: cli._cmd_companion._one_pass(None, None),
        paused=lambda: sync.read_state().paused,
        set_paused=lambda p: None,
        clock=clock,
    )
    c.tick()
    first = ingests(site)
    assert [i["body"]["packet"]["items"][0]["status"] for i in first] == ["provisional"]
    (logs / POP_NAME).write_bytes(data)  # the match ends and the log is flushed
    clock.now += 5
    c.tick()  # growing, inside the interval: nothing yet
    assert len(ingests(site)) == 1
    clock.now += 100  # quiet: the final pass, not `sync now`
    c.tick()
    sent = ingests(site)
    assert [i["body"]["packet"]["items"][0]["status"] for i in sent] == ["provisional", "final"]
    ids = {i["body"]["packet"]["items"][0]["match_id"] for i in sent}
    assert len(ids) == 1
    syncpacket.SyncPacket.model_validate(sent[1]["body"]["packet"])


# ─── review round 1 ──────────────────────────────────────────────────────────


def test_a_pass_waits_for_a_multiple_of_its_own_duration_constructed() -> None:
    clock, calls = Clock(), []
    c = make(clock, [(("log", 1, 1),)], calls)

    def slow() -> companion.PassResult:
        calls.append("pass")
        clock.now += 40  # a pass of 40 s
        return companion.PassResult()

    c.sync_pass = slow
    c.tick()  # the pass runs 1000..1040: the next waits until 1040 + 100
    grow(c, 2)
    clock.now += 20
    c.tick()
    assert calls == ["pass"]  # 15 s after the start would have run it
    clock.now += 70
    grow(c, 3)
    c.tick()
    assert calls == ["pass"]  # 1130 < 1140
    clock.now += 15
    grow(c, 4)
    c.tick()
    assert len(calls) == 2
    # A log unchanged since the last pass is never read again.
    clock.now += 500
    c.tick()
    c.tick()
    assert len(calls) == 2  # the last pass already read these bytes


def test_text_with_braces_from_the_site_never_breaks_the_loop_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch, capsys: Any
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    hostile = 'malformed array literal: "{}" {:>9} {0}'
    for error in (
        sync.SyncUnavailableError(hostile),
        sync.SyncAuthError(hostile),
        sync.SyncRejectedError(hostile),
        sync.SyncNotLoggedInError(hostile),
        OSError(hostile),
        ValueError(hostile),
    ):

        def boom(*a: object, error: Exception = error, **k: object) -> Any:
            raise error

        monkeypatch.setattr(sync, "ingest", boom)
        clock = Clock()
        c = _start(clock)
        c.say = cli._note
        c.tick()  # must not raise
        assert hostile in capsys.readouterr().err


def test_a_relogin_idles_the_companion_constructed(site: Site, matches: list[Any]) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": False}))
    matches.append(constructed_match("final"))
    result = cli._cmd_companion._one_pass(None, None)
    assert result.idle and not result.stop and ingests(site) == []
    assert "connected again" in (result.message or "")


def test_a_pause_and_an_opt_out_made_during_a_pass_are_kept_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    real = sync.ingest

    def during(*a: Any, **k: Any) -> Any:
        got = real(*a, **k)
        assert run("pause").exit_code == 0
        assert run("scopes", "--character", CHARACTER, "--off", "matches").exit_code == 0
        return got

    monkeypatch.setattr(sync, "ingest", during)
    cli._cmd_companion._one_pass(None, None)
    state = sync.read_state()
    assert len(ingests(site)) == 1
    assert state.paused
    assert all(not r.scopes for r in state.characters)
    assert any(e.outcome == "sent" for e in state.log)


def test_a_pause_before_the_next_packet_stops_it_constructed(
    site: Site, matches: list[Any]
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "paused": False}))
    matches.append(constructed_match("final"))
    assert run("pause").exit_code == 0
    cli._cmd_companion._one_pass(None, None)
    assert ingests(site) == []


# ─── review round 2 ──────────────────────────────────────────────────────────


def test_a_relogin_while_a_pass_parses_sends_nothing_and_stays_unshown_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    real = cli._sync_matches

    def parsing(*a: Any, **k: Any) -> Any:
        # `battlehoned sync login` ran meanwhile: it sets `shown` back to False.
        sync.save_state(sync.read_state().model_copy(update={"shown": False}))
        return real(*a, **k)

    monkeypatch.setattr(cli, "_sync_matches", parsing)
    cli._cmd_companion._one_pass(None, None)
    assert ingests(site) == []
    assert sync.read_state().shown is False


def test_a_token_change_while_a_pass_parses_sends_nothing_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    real = cli._sync_matches

    def parsing(*a: Any, **k: Any) -> Any:
        other = "wld_" + "ef" * 32
        site.tokens.add(other)
        sync.save_device(sync.DeviceToken(other, sync.read_device().url, "2026-12-15T00:00:00Z"))
        return real(*a, **k)

    monkeypatch.setattr(cli, "_sync_matches", parsing)
    cli._cmd_companion._one_pass(None, None)
    assert ingests(site) == []


# ─── PR review ───────────────────────────────────────────────────────────────


def test_a_login_landing_between_the_check_and_the_send_sends_nothing_constructed(
    site: Site, matches: list[Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    matches.append(constructed_match("final"))
    real = cli._cmd_companion._sync_send

    def late(**kw: Any) -> None:
        # `battlehoned sync login` completes after the companion's own check.
        sync.save_state(sync.read_state().model_copy(update={"shown": False}))
        real(**kw)

    monkeypatch.setattr(cli._cmd_companion, "_sync_send", late)
    result = cli._cmd_companion._one_pass(None, None)
    assert result.idle and not result.stop
    assert ingests(site) == []
    assert sync.read_state().shown is False


def test_a_client_that_closes_without_new_log_bytes_gets_its_final_constructed(
    root: Path, site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "matches")
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    lines = (POP / POP_NAME).read_bytes().splitlines(keepends=True)
    logs = root / FOREVER / "Logs"
    for old in logs.iterdir():
        old.unlink()
    (logs / POP_NAME).write_bytes(b"".join(lines[:54]))
    running = {"on": True}
    monkeypatch.setattr(cli._cmd_recap, "_client_running", lambda *a: running["on"])
    monkeypatch.setattr(cli._cmd_companion, "_client_running", lambda *a: running["on"])
    clock = Clock()
    c = companion.Companion(
        watched=lambda: cli._cmd_companion._watch(None, None),
        sync_pass=lambda: cli._cmd_companion._one_pass(None, None),
        paused=lambda: False,
        set_paused=lambda p: None,
        clock=clock,
    )
    c.tick()
    clock.now += 100
    c.tick()
    assert [i["body"]["packet"]["items"][0]["status"] for i in ingests(site)] == ["provisional"]
    running["on"] = False  # the game closes; the log gets no new byte
    clock.now += 100
    c.tick()  # the change is seen
    clock.now += 100
    c.tick()  # and quiet: the final pass
    statuses = [i["body"]["packet"]["items"][0]["status"] for i in ingests(site)]
    assert statuses == ["provisional", "final"]


def test_a_saved_variables_write_alone_is_a_change_constructed(root: Path, site: Site) -> None:
    login()
    opt_in("--on", "matches")
    before = cli._cmd_companion._watch(None, None)
    lab = [
        p
        for p in (root / FOREVER / "WTF").rglob("*.lua")
        if "lab" in p.name.lower() and "SavedVariables" in str(p)
    ]
    assert lab, "the capture has no lab-addon SavedVariables"
    lab[0].write_bytes(lab[0].read_bytes() + b"\n")
    assert cli._cmd_companion._watch(None, None) != before

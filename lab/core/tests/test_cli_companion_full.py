# ruff: noqa: F811
"""The companion's full pass through the CLI's own send (M30-10): the opted-in
scopes only, the crew book only once shown, pause, a failing report, read
requests, and what the tray says. The constructed site and report runs of
`test_cli_sync`."""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import psutil
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CHARACTER,
    CODE,
    FOREVER,
    Site,
    constructed_match,
    ingests,
    login,
    matches,
    opt_in,
    report_calls,
    reports,
    root,
    run,
    site,
    user_data,
)

from battlehoned import sync
from battlehoned.cli import _cmd_companion, _cmd_sync

ACCOUNT = "LABACCOUNTA"


@pytest.fixture(autouse=True)
def shown_login(site: Site, user_data: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # `user_data` first: the folders are redirected before `login()` writes.
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})
    # The owner may be playing: the probe must not see the real game.
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    login()
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))


def sent_scopes(site: Site) -> set[str]:
    out: set[str] = set()
    for call in ingests(site):
        out |= set(call["body"]["packet"].get("scopes", []))
    return out


def test_the_full_pass_sends_every_opted_in_scope_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    result = _cmd_companion._full_pass(None, None)
    assert result.sent and not result.stop
    assert "gear_talents" in sent_scopes(site)
    assert len(report_calls(site)) == 1  # the reports go in their own calls


def test_unchanged_data_is_not_sent_again_constructed(site: Site, reports: dict[str, Any]) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    assert _cmd_companion._full_pass(None, None).sent
    before = len(ingests(site))
    again = _cmd_companion._full_pass(None, None)
    assert not again.sent and len(ingests(site)) == before


def test_a_scope_that_is_off_is_not_sent_constructed(site: Site, reports: dict[str, Any]) -> None:
    opt_in("--on", "gear_talents")
    _cmd_companion._full_pass(None, None)
    assert "reports" not in sent_scopes(site) and report_calls(site) == []
    assert reports["argv"] == []  # no report was even built


def test_the_match_pass_still_sends_matches_only_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    _cmd_companion._one_pass(None, None)
    assert "gear_talents" not in sent_scopes(site) and reports["argv"] == []


def test_the_crew_book_goes_only_once_it_was_shown_constructed(
    monkeypatch: pytest.MonkeyPatch, site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "crew")
    seen: list[list[str]] = []
    real = _cmd_sync._sync_each

    def spy(rows: Any, *a: Any, **k: Any) -> Any:
        seen.append(sorted(s for r in rows for s in r.scopes))
        return real(rows, *a, **k)

    monkeypatch.setattr(_cmd_sync, "_sync_each", spy)
    _cmd_companion._full_pass(None, None)
    assert "crew" not in seen[-1]
    flavor = sync.read_state().characters[0].flavor
    sync.update_state(lambda s: s.model_copy(update={"crew_shown": [(flavor, ACCOUNT)]}))
    _cmd_companion._full_pass(None, None)
    assert "crew" in seen[-1]


def test_paused_sends_nothing_constructed(site: Site, reports: dict[str, Any]) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    assert run("pause").exit_code == 0
    result = _cmd_companion._full_pass(None, None)
    assert not result.sent and ingests(site) == []


def test_a_revoked_login_stops_the_companion_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents")
    site.tokens.clear()
    result = _cmd_companion._full_pass(None, None)
    assert result.stop


def test_a_login_not_yet_agreed_to_idles_the_full_pass_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents")
    sync.update_state(lambda s: s.model_copy(update={"shown": False}))
    result = _cmd_companion._full_pass(None, None)
    assert result.idle and not result.stop and ingests(site) == []


def test_one_failing_report_does_not_stop_the_rest_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    reports["over"]["doctor"] = (2, "")
    result = _cmd_companion._full_pass(None, None)
    assert result.sent and "gear_talents" in sent_scopes(site)


def test_the_first_record_appearing_changes_the_saved_watch_constructed(
    root: Path, site: Site
) -> None:
    opt_in("--on", "gear_talents")
    before, running = _cmd_companion._saved_watch(None, None)
    assert running is False  # no client process on this computer
    acct = root / FOREVER / "WTF" / "Account" / "LABACCOUNTA"
    record = acct / "1" / "Sandgraal-Rizzen" / "SavedVariables" / "WowLab.lua"
    fresh = acct / "1" / "Newplayer" / "SavedVariables"
    fresh.mkdir(parents=True)
    shutil.copy(record, fresh / "WowLab.lua")
    after, _ = _cmd_companion._saved_watch(None, None)
    assert after != before


def test_a_match_only_character_is_not_watched_for_saved_data_constructed(
    root: Path, site: Site
) -> None:
    opt_in("--on", "matches")
    assert _cmd_companion._saved_watch(None, None) == ((), False)


def test_requests_are_answered_only_when_turned_on_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[int] = []

    def answers(*a: Any, **k: Any) -> Any:
        calls.append(1)
        return [_cmd_sync.RequestAnswer(id="r1", command="doctor", outcome="answered")], []

    monkeypatch.setattr(_cmd_companion, "_answer_requests", answers)
    assert not _cmd_companion._requests_pass(None).sent and calls == []
    assert run("requests", "on").exit_code == 0
    result = _cmd_companion._requests_pass(None)
    assert result.sent and calls == [1] and "read requests" in (result.message or "")
    assert run("pause").exit_code == 0
    assert not _cmd_companion._requests_pass(None).sent and calls == [1]


def test_the_status_line_says_when_something_was_last_sent_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    assert _cmd_companion._status_line() == "Nothing sent yet"
    opt_in("--on", "gear_talents")
    _cmd_companion._full_pass(None, None)
    assert _cmd_companion._status_line().startswith("Last sent: 20")


def test_the_full_pass_message_names_what_was_sent_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "reports")
    result = _cmd_companion._full_pass(None, None)
    line = (result.message or "").format(*result.values)
    assert line.startswith("Sent 1 characters, ") and "reports" in line
    _ = (json, CHARACTER)


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_a_second_login_idles_the_companion_until_the_yes_and_then_sends_constructed(
    site: Site, reports: dict[str, Any], matches: list[Any]
) -> None:
    """The owner's v0.7.0 session: the computer logged in again while the
    companion ran, the first yes of the new login was never given, and the
    companion quit. Now it stays, says what is needed once, sends nothing,
    and sends the match by itself after the yes, with no restart."""
    from battlehoned import companion

    opt_in("--on", "matches")
    said: list[str] = []
    clock = Clock()
    box: dict[str, Any] = {"fp": (("log", 1, 1),)}
    loop = companion.Companion(
        watched=lambda: box["fp"],
        sync_pass=lambda: _cmd_companion._one_pass(None, None),
        paused=lambda: sync.read_state().paused,
        set_paused=lambda p: None,
        say=lambda line, *v: said.append(line.format(*v)),
        clock=clock,
    )
    loop.tick()  # the baseline pass: nothing to send
    assert ingests(site) == []
    # a second login lands: the new login has not been agreed to yet
    site.codes.add(CODE)
    assert run("login", CODE).exit_code == 0
    assert sync.read_state().shown is False
    matches.append(constructed_match("final"))
    box["fp"] = (("log", 2, 2),)
    clock.now += 60
    loop.tick()
    assert ingests(site) == [] and not loop.stopped
    assert len([line for line in said if "connected again" in line]) == 1
    for _ in range(4):  # still waiting: nothing sent, and the line is not repeated
        clock.now += 30
        box["fp"] = (("log", clock.now, 2),)  # type: ignore[assignment]
        loop.tick()
    assert ingests(site) == [] and not loop.stopped
    assert len([line for line in said if "connected again" in line]) == 1
    # the yes (setup, or `battlehoned sync --show`) marks the first packet shown
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))
    clock.now += 30
    box["fp"] = (("log", 9, 9),)
    loop.tick()
    clock.now += 60
    box["fp"] = (("log", 10, 10),)
    loop.tick()
    assert len(ingests(site)) == 1 and not loop.stopped


def test_a_crew_book_without_its_own_yes_is_held_back_and_said_once_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    opt_in("--on", "gear_talents", "--on", "crew")
    told: set[str] = set()
    first = _cmd_companion._full_pass(None, None, told)
    line = (first.message or "").format(*first.values)
    assert first.sent and "crew book" in line and "battlehoned sync --show" in line
    assert "crew" not in sent_scopes(site)
    sync.update_state(lambda s: s.without_sent(sync.read_device().url))  # type: ignore[union-attr]
    second = _cmd_companion._full_pass(None, None, told)
    assert "crew book" not in (second.message or "").format(*second.values)


def test_a_game_folder_that_cannot_be_opened_counts_as_the_game_running_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from battlehoned.errors import BattlehonedError

    opt_in("--on", "gear_talents")
    watched, running = _cmd_companion._saved_watch(None, None)
    assert running is False  # the control: it can be looked at

    def broken(*a: Any, **k: Any) -> Any:
        raise BattlehonedError("the game folder cannot be opened")

    monkeypatch.setattr(_cmd_companion, "_open", broken)
    watched, running = _cmd_companion._saved_watch(None, None)
    assert running is None and watched == ()


def test_a_process_list_that_cannot_be_read_counts_as_the_game_running_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    opt_in("--on", "gear_talents")
    monkeypatch.setattr(_cmd_companion, "_client_running", lambda *a, **k: None)
    _, running = _cmd_companion._saved_watch(None, None)
    assert running is None


def test_the_full_pass_does_not_run_while_the_game_state_is_unknown_constructed() -> None:
    from battlehoned import companion

    ran: list[int] = []
    loop = companion.Companion(
        watched=lambda: (),
        sync_pass=lambda: companion.PassResult(),
        paused=lambda: False,
        set_paused=lambda p: None,
        saved_watched=lambda: ((), None),
        full_pass=lambda: (ran.append(1), companion.PassResult())[1],
        clock=lambda: 1000.0,
    )
    for _ in range(3):
        loop.tick()
    assert ran == []


def _several_characters(count: int) -> None:
    flavor = sync.read_state().characters[0].flavor if sync.read_state().characters else None
    if flavor is None:
        flavor = FOREVER
    for n in range(count):
        row = sync.CharacterScopes(
            flavor=flavor,
            account=ACCOUNT,
            character=f"1/Extra{n}",
            scopes=["matches", "gear_talents"],
            set_at="2026-12-22T00:00:00+00:00",
        )
        sync.update_state(lambda s, r=row: s.with_scopes(r))  # type: ignore[misc]


def test_a_look_opens_the_install_once_however_many_characters_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    opt_in("--on", "matches", "--on", "gear_talents")
    _several_characters(4)
    assert len(sync.read_state().characters) == 5
    opened: list[str] = []
    real = _cmd_companion._open

    def counting(root_: Any, flavor: Any) -> Any:
        opened.append(flavor)
        return real(root_, flavor)

    monkeypatch.setattr(_cmd_companion, "_open", counting)
    _cmd_companion._watch(None, None)
    assert len(opened) == 1  # five characters, one flavor, one open
    opened.clear()
    _cmd_companion._saved_watch(None, None)
    assert len(opened) == 1


def test_the_idle_line_is_true_for_a_login_never_agreed_to_too_constructed() -> None:
    said = _cmd_companion._NOT_SHOWN
    assert "was just connected again, or setup was not finished" in said
    assert "battlehoned setup" in said and "Nothing is sent until then" in said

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

import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CHARACTER,
    FOREVER,
    Site,
    ingests,
    login,
    opt_in,
    report_calls,
    reports,
    root,
    run,
    site,
    user_data,
)

from wowlab_core import sync
from wowlab_core.cli import _cmd_companion, _cmd_sync

ACCOUNT = "LABACCOUNTA"


@pytest.fixture(autouse=True)
def shown_login(site: Site, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})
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
    assert {"gear_talents", "reports"} <= sent_scopes(site)
    assert len(report_calls(site)) == 1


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


def test_a_first_packet_not_shown_stops_constructed(site: Site, reports: dict[str, Any]) -> None:
    opt_in("--on", "gear_talents")
    sync.update_state(lambda s: s.model_copy(update={"shown": False}))
    assert _cmd_companion._full_pass(None, None).stop and ingests(site) == []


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
    record = next((root / FOREVER / "WTF").rglob("WowLab.lua"))
    other = record.parent.parent / "Newplayer"
    other.mkdir()
    shutil.copy(record, other / "WowLab.lua")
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

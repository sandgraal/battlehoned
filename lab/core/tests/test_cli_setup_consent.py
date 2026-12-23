# ruff: noqa: F811
"""Setup's one yes is its own record (M30-02): tied to the login, the
characters and the scopes the question named, apart from `shown`. Nothing is
sent without a showing for what the yes does not cover. Constructed site and
install of `test_cli_sync`."""

from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
from test_cli_setup import ALL_YES, LINE, _no_records, quiet, run  # noqa: F401
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CODE,
    FOREVER,
    Site,
    constructed_match,
    ingests,
    matches,
    reports,
    root,
    runner,
    site,
    user_data,
)

from battlehoned import cli, install, sync, syncpacket
from battlehoned.cli import _cmd_companion, _cmd_sync

ACCOUNT = "LABACCOUNTA"
KEY = "1/Sandgraal-Rizzen"


def covered_run(root: Path) -> tuple[sync.SyncState, sync.DeviceToken]:
    """A setup run whose only yes is the no-data question: consent, no `shown`.
    The character records are put back afterwards (a played character)."""
    kept = {f: f.read_bytes() for f in (root / FOREVER / "WTF").rglob("WowLab.lua")}
    _no_records(root)
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    for f, data in kept.items():
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(data)
    state = sync.read_state()
    token = sync.read_device()
    assert token is not None and state.shown is False and state.consent is not None
    return state, token


def companion_send(*, matches_only: bool = False) -> Any:
    """What the companion's passes do: a send without a showing."""
    seen: list[Any] = []
    _cmd_sync._sync_send(
        show=False,
        yes=True,
        dry_run=False,
        root=None,
        flavor=None,
        json_out=True,
        matches_only=matches_only,
        require_shown=True,
        on_report=seen.append,
    )
    return seen[-1]


def scopes_sent(site: Site) -> set[str]:
    out: set[str] = set()
    for call in ingests(site):
        out |= set(call["body"]["packet"].get("scopes", []))
    return out


def test_the_yes_names_the_characters_and_scopes_of_the_question_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any
) -> None:
    flavor = install.discover().flavors[0].folder
    # key bindings and macros were switched on earlier: the question does not name them
    sync.update_state(
        lambda s: s.with_scopes(
            sync.CharacterScopes(
                flavor=flavor,
                account=ACCOUNT,
                character=KEY,
                scopes=["matches", "binds_macros"],
                set_at="2026-12-01T00:00:00+00:00",
            )
        )
    )
    _no_records(root)
    done = run(LINE, stdin="y\ny\nn\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    state = sync.read_state()
    assert state.consent is not None
    (row,) = state.consent.rows
    assert "binds_macros" not in row.scopes and "crew" not in row.scopes


def test_may_send_is_the_one_question_constructed(root: Path, site: Site, quiet: Any) -> None:
    state, token = covered_run(root)
    flavor = install.discover().flavors[0].folder
    ask = state.may_send
    assert ask(token, flavor, ACCOUNT, KEY, "matches")
    assert not ask(token, flavor, ACCOUNT, KEY, "binds_macros")  # a scope added later
    assert not ask(token, flavor, ACCOUNT, "1/Newcomer", "matches")  # a character added later
    assert not ask(token, "_retail_", ACCOUNT, KEY, "matches")  # another game version
    other = sync.DeviceToken("wld_" + "e" * 64, token.url, "2026-12-22T00:00:00+00:00")
    assert not ask(other, flavor, ACCOUNT, KEY, "matches")  # another login
    assert not ask(None, flavor, ACCOUNT, KEY, "matches")
    assert state.model_copy(update={"shown": True}).may_send(other, "x", "y", "z", "reports")


def test_a_character_a_scope_and_a_game_version_added_later_wait_constructed(
    root: Path, site: Site, matches: list[Any], reports: dict[str, Any], quiet: Any
) -> None:
    _state, token = covered_run(root)
    flavor = install.discover().flavors[0].folder
    stamp = "2026-12-22T00:00:00+00:00"

    def add(state: sync.SyncState) -> sync.SyncState:
        got = state.scopes_for(flavor, ACCOUNT, KEY)
        assert got is not None
        state = state.with_scopes(got.model_copy(update={"scopes": [*got.scopes, "binds_macros"]}))
        for f, c in ((flavor, "1/Newcomer"), ("_retail_", KEY)):
            state = state.with_scopes(
                sync.CharacterScopes(
                    flavor=f, account=ACCOUNT, character=c, scopes=["matches"], set_at=stamp
                )
            )
        return state

    sync.update_state(add)
    matches.append(constructed_match("final"))
    companion_send()
    assert len(ingests(site)) == 1  # the covered character's match, and only that
    sent = ingests(site)[0]["body"]["packet"]
    assert "binds_macros" not in sent["scopes"]
    assert {i["character"]["name"] for i in sent["items"]} == {"Sandgraal-Rizzen"}
    left, waiting = _cmd_sync._consent_split(sync.read_state(), token, sync.read_state().characters)
    assert waiting == ["Newcomer", "Sandgraal-Rizzen"] and len(left) == 1


def test_a_new_login_is_not_covered_by_an_old_yes_constructed(
    root: Path, site: Site, matches: list[Any], reports: dict[str, Any], quiet: Any
) -> None:
    covered_run(root)
    site.codes.add(CODE)
    assert runner.invoke(cli.app, ["sync", "login", CODE]).exit_code == 0
    state = sync.read_state()
    assert state.consent is None and state.shown is False and state.requests is False
    matches.append(constructed_match("final"))
    before = len(ingests(site))
    with pytest.raises(sync.SyncNotShownError):
        companion_send()
    assert len(ingests(site)) == before


def test_a_new_login_says_it_switched_the_read_requests_off_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any
) -> None:
    covered_run(root)
    assert runner.invoke(cli.app, ["sync", "requests", "on"]).exit_code == 0
    site.codes.add(CODE)
    again = run(LINE, stdin="y\ny\n")
    said = " ".join(again.output.split())
    assert "switches the site's read requests off" in said
    assert sync.read_state().requests is False
    on = runner.invoke(cli.app, ["sync", "requests", "on"])
    assert "so does each new login" in " ".join(on.output.split()) or "each new login" in on.output


def test_read_requests_wait_when_reports_are_not_covered_constructed(
    root: Path, site: Site, quiet: Any
) -> None:
    state, token = covered_run(root)
    flavor = install.discover().flavors[0].folder
    # reports covered by the yes: the character is offered to the requests
    assert [o.character for o in _cmd_sync._request_opted(state, token)] == [KEY]
    sync.update_state(
        lambda s: s.with_scopes(
            sync.CharacterScopes(
                flavor=flavor,
                account=ACCOUNT,
                character="1/Newcomer",
                scopes=["reports"],
                set_at="2026-12-22T00:00:00+00:00",
            )
        )
    )
    names = [o.character for o in _cmd_sync._request_opted(sync.read_state(), token)]
    assert names == [KEY]  # the one added later is not offered


def test_a_pause_stops_the_answers_between_two_requests_constructed(
    root: Path, site: Site, monkeypatch: pytest.MonkeyPatch, quiet: Any
) -> None:
    _state, token = covered_run(root)
    site_obj = sync.load_site()
    assert site_obj is not None
    assert runner.invoke(cli.app, ["sync", "requests", "on"]).exit_code == 0
    entries = [{"id": f"00000000-0000-0000-0000-00000000000{n}"} for n in (1, 2)]
    monkeypatch.setattr(sync, "pending_requests", lambda *a, **k: entries)
    seen: list[str] = []

    def parse(entry: Any) -> Any:
        seen.append(entry["id"])
        assert runner.invoke(cli.app, ["sync", "pause"]).exit_code == 0  # the player pauses
        raise _cmd_sync.syncrequest.RequestError("not for this test", waiting=True)

    monkeypatch.setattr(_cmd_sync.syncrequest, "parse_request", parse)
    answers, notes = _cmd_sync._answer_requests(site_obj, token, None)
    assert len(seen) == 1  # the second was not looked at: paused
    assert any("Read requests stopped" in n for n in notes) and answers


def test_a_line_typed_as_the_folder_is_never_printed_constructed(
    root: Path, site: Site, quiet: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin=f"{LINE}\n{root}\n" + ALL_YES)
    flat = "".join(done.output.split())
    assert done.exit_code == 0, done.output
    # the terminal's own echo of what was typed is the one place it shows
    assert flat.count(LINE) <= 1 and CODE not in flat.replace(LINE, "")
    assert "That is the setup line from the site, not a folder" in " ".join(done.output.split())


def test_a_line_typed_three_times_gives_up_without_printing_it_constructed(
    root: Path, site: Site, quiet: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin=(LINE + "\n") * 3)
    assert done.exit_code != 0
    assert "".join(done.output.split()).count(LINE) <= 3  # only the echo of each typing


def test_the_companion_starts_in_the_user_data_folder_constructed(
    root: Path, user_data: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: dict[str, Any] = {}

    def popen(command: list[str], **kwargs: Any) -> object:
        seen.update(kwargs)
        return object()

    monkeypatch.setattr(subprocess, "Popen", popen)
    from test_cli_setup import _ORIGINAL_START

    _ORIGINAL_START(["/x/battlehoned", "companion"], root)
    assert Path(seen["cwd"]) == user_data


def test_the_example_packet_is_a_real_packet_constructed() -> None:
    lines = _cmd_sync._example_packet_lines()
    packet = syncpacket.SyncPacket.model_validate_json("\n".join(lines))
    assert packet.scopes == ["gear_talents"] and "Yourcharacter" in "\n".join(lines)
    assert json.loads("\n".join(lines))["schema_version"] == syncpacket.SCHEMA_VERSION


def test_a_rerun_after_a_no_lists_and_says_the_truth_in_step_five_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any
) -> None:
    _no_records(root)
    first = run(LINE, stdin="y\ny\ny\nn\nn\n")
    assert first.exit_code == 0, first.output
    said = " ".join(first.output.split())
    assert "The companion starts once your first data has been shown" not in said
    assert "You did not say yes to sending yet" in said


def test_a_companion_that_cannot_read_the_state_says_so_and_stops_constructed(
    root: Path, site: Site, quiet: Any
) -> None:
    covered_run(root)
    body = json.loads(sync.state_path().read_text())
    body["a_field_from_a_newer_battlehoned"] = 1
    sync.state_path().write_text(json.dumps(body))
    result = _cmd_companion._one_pass(None, None)
    assert result.stop and "battlehoned was updated" in (result.message or "")


def test_a_search_of_the_older_logs_that_found_nothing_is_not_repeated_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    import shutil

    shutil.rmtree(root / FOREVER / "Logs")  # no log names the character
    (root / FOREVER / "Logs").mkdir()
    calls: list[bool] = []
    real = _cmd_sync._own_unit_found

    def spy(lay: Any, guid: Any, second: Any, *, extended: bool = False) -> Any:
        calls.append(extended)
        return real(lay, guid, second, extended=extended)

    monkeypatch.setattr(_cmd_sync, "_own_unit_found", spy)
    run(LINE, stdin=ALL_YES)
    assert calls and calls[0] is True
    calls.clear()
    runner.invoke(cli.app, ["sync", "--yes"])  # no new log: the older logs are not searched again
    assert calls and not any(calls)
    log = root / FOREVER / "Logs" / "WoWCombatLog-123456_000000.txt"
    log.write_text("12/22 10:00:00.000  COMBAT_LOG_VERSION,22\n")
    calls.clear()
    runner.invoke(cli.app, ["sync", "--yes"])  # a new log appeared: look again
    assert calls and calls[0] is True


def test_plans_wait_for_a_login_nobody_agreed_to_constructed(
    root: Path, site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from test_cli_sync import login

    login()  # a login with no yes at all
    called: list[int] = []
    monkeypatch.setattr(_cmd_companion, "_take_plans", lambda *a, **k: called.append(1))
    result = _cmd_companion._plans_pass(None, None, set())
    assert called == [] and not result.sent


def test_a_plan_for_a_character_the_yes_does_not_cover_waits_constructed(
    root: Path, site: Site, quiet: Any
) -> None:
    from types import SimpleNamespace

    covered_run(root)
    gate = _cmd_companion._plan_gate
    assert gate(SimpleNamespace(body=SimpleNamespace(character=KEY)))  # type: ignore[arg-type]
    assert gate(SimpleNamespace(body=SimpleNamespace(character=None)))  # type: ignore[arg-type]
    assert not gate(SimpleNamespace(body=SimpleNamespace(character="1/Newcomer")))  # type: ignore[arg-type]


def test_the_readable_list_counts_a_crew_book_and_says_what_it_holds_constructed() -> None:
    ref = syncpacket.CharacterRef(name="Sandgraal-Rizzen", realm="Roleplay PvP", region="us")
    players = [
        {"note": "kind", "rating": None},
        {"note": None, "rating": "bad"},
        {"note": None, "rating": None},
    ]
    listing = syncpacket.CrewItem.model_construct(
        type="crew", kind="crew list", subject="1", character=ref,
        body={"total": 3, "players": players, "page": 1},
    )  # fmt: skip
    games = syncpacket.CrewItem.model_construct(
        type="crew", kind="crew matches", subject="", character=ref, body={"total": 5}
    )
    packet = syncpacket.SyncPacket.model_construct(items=[listing, games])
    text = "\n".join(_cmd_sync._packet_readable([packet]))
    assert "crew book: 3 players (2 with a note or a rating), 5 matches." in text
    assert "other players' names" in text and "private to your account" in text


def test_a_login_whose_first_packet_was_shown_covers_every_plan_character_constructed(
    root: Path, site: Site, quiet: Any
) -> None:
    from types import SimpleNamespace

    covered_run(root)
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))
    gate = _cmd_companion._plan_gate
    assert gate(SimpleNamespace(body=SimpleNamespace(character="1/Anyone")))  # type: ignore[arg-type]


# ─── M30-24: a plan from the site waits for the player's yes ──────────────────

PLAN_CHARACTERS = (None, KEY, "1/Newcomer")


def plan_taken(monkeypatch: pytest.MonkeyPatch, character: str | None) -> bool:
    """Whether the companion's plans pass would apply a constructed plan for
    `character` (None: a plan that names none): the pass itself, through to
    the gate it hands `_take_plans`. Not fetched at all is not applied."""
    from types import SimpleNamespace

    taken: list[bool] = []

    def take(*_a: Any, gate: Any, **_k: Any) -> Any:
        taken.append(gate(SimpleNamespace(body=SimpleNamespace(character=character))))
        return SimpleNamespace(applied=0, refused=0)

    monkeypatch.setattr(_cmd_companion, "_take_plans", take)
    monkeypatch.setattr(_cmd_companion, "_plans_blocked", lambda _inst: None)
    _cmd_companion._plans_pass(None, None, set())
    return taken == [True]


def assert_every_plan_waits(monkeypatch: pytest.MonkeyPatch) -> None:
    for character in PLAN_CHARACTERS:
        assert not plan_taken(monkeypatch, character), character
    # and the companion says what it waits for (the loop says an idle line once)
    for result in (_cmd_companion._full_pass(None, None), _cmd_companion._one_pass(None, None)):
        assert result.idle and result.message == _cmd_companion._NOT_SHOWN


def test_a_setup_that_left_sending_for_later_holds_every_plan_constructed(
    root: Path,
    site: Site,
    reports: dict[str, Any],
    quiet: Any,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _no_records(root)
    later = run(LINE, stdin="y\ny\ny\nn\nn\n")  # connected and opted in, no to sending
    assert later.exit_code == 0, later.output
    assert sync.read_state().consent is None and sync.read_state().shown is False
    said = " ".join(later.output.split())
    # the opt-in question and the paragraph before the question about later
    assert "match summaries to the account that made this setup line?" in said
    assert "for them to the account that made this setup line." in said
    assert "to your account on" not in said
    assert_every_plan_waits(monkeypatch)


def test_a_yes_for_another_login_holds_every_plan_constructed(
    root: Path, site: Site, quiet: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    covered_run(root)
    consent = sync.read_state().consent
    assert consent is not None
    other = consent.model_copy(update={"token_sha256": "0" * 64})
    sync.update_state(lambda s: s.model_copy(update={"consent": other}))
    assert_every_plan_waits(monkeypatch)


ASKS = "match summaries to {}?"
SAYS = "for them to {}."
BY_LINE = "the account that made this setup line"
BY_LOGIN = "the account this computer is logged in to"


def flat(done: Any) -> str:
    assert done.exit_code == 0, done.output
    return " ".join(done.output.split())


def test_a_yes_to_a_pasted_line_names_the_account_that_made_it_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any
) -> None:
    _no_records(root)
    said = flat(run(LINE, stdin=ALL_YES))
    assert ASKS.format(BY_LINE) in said and SAYS.format(BY_LINE) in said
    assert BY_LOGIN not in said
    assert sync.read_state().consent is not None


def test_a_rerun_with_no_line_names_the_account_logged_in_to_constructed(
    root: Path, site: Site, reports: dict[str, Any], quiet: Any
) -> None:
    _no_records(root)
    flat(run(LINE, stdin="y\ny\nn\nn\nn\n"))  # connected; no to the characters
    assert sync.read_state().consent is None
    said = flat(run(stdin=ALL_YES))
    assert "already logged in" in said
    assert ASKS.format(BY_LOGIN) in said and SAYS.format(BY_LOGIN) in said
    assert "this setup line" not in said
    assert sync.read_state().consent is not None

# ruff: noqa: F811
"""`battlehoned sync setup` (M26-43): one guided command, with the constructed
site and the capture-based install of `test_cli_sync` (constructed site
answers; the child report runs are replaced by the committed report
fixtures). Answers are typed through the runner's input."""

from __future__ import annotations

import contextlib
import json
from pathlib import Path
from typing import Any

import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CODE,
    FOREVER,
    TOKEN,
    Site,
    _second_character,
    configure,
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

from battlehoned import cli, gamedata, sync, syncpacket, talents, twink
from battlehoned.cli import _cmd_doctor, _cmd_sync


def test_setup_without_a_site_says_how_to_name_one_constructed(site: Site) -> None:
    done = run("setup")
    assert done.exit_code != 0
    assert site.requests == []


def test_setup_logs_in_opts_in_summarises_and_sends_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    configure()
    # code, opt in yes, show everything no, send yes
    done = run("setup", stdin=f"{CODE}\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "Sandgraal-Rizzen" in done.output
    assert "Reports for Sandgraal-Rizzen are ready." in done.output
    assert "Built the reports for 1 character in " in done.output
    assert "Ready to send" in done.output
    assert "reports" in done.output and "gear (" in done.output
    # the whole packet is not dumped unless asked for
    assert '"schema_version"' not in done.output
    assert CODE not in done.output
    state = sync.read_state()
    (row,) = state.characters
    assert row.scopes == ["matches", "gear_talents", "reports"]
    assert state.shown is True
    assert len(ingests(site)) == 1 and len(report_calls(site)) == 1
    sent = ingests(site)[0]["body"]
    assert sent["device_token"] == TOKEN
    assert "Sent to" in done.output and "under My account" in done.output


def test_setup_show_everything_prints_a_short_readable_list_not_json_constructed(
    site: Site, reports: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The short list replaces the raw packet and the pager (the owner took the
    pager's `:` for a hang); the packet word for word is `sync --dry-run --json`."""
    import pydoc

    def no_pager(*_a: object, **_k: object) -> None:
        raise AssertionError("setup opened a pager")

    monkeypatch.setattr(pydoc, "pager", no_pager)
    configure()
    done = run("setup", CODE, stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert '"schema_version"' not in done.output and '"gear"' not in done.output
    said = " ".join(done.output.split())
    assert "Sandgraal-Rizzen: level 30, Warlock" in said
    assert "gear and talents:" in said and "reports:" in said
    assert "sync --dry-run --json" in said
    assert len(done.output.splitlines()) < 400


def test_setup_declining_the_send_sends_nothing_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    configure()
    done = run("setup", CODE, stdin="y\nn\n")
    assert done.exit_code == 1
    assert ingests(site) == [] and report_calls(site) == []
    assert sync.read_state().shown is False


def test_setup_says_a_borrowed_realm_before_it_asks_constructed(
    site: Site, root: Path, reports: dict[str, Any]
) -> None:
    """M26-38: one character the logs do not name takes its sibling's realm;
    setup says so, once, before either question about the send."""
    _second_character(root)
    configure()
    done = run("setup", CODE, stdin="y\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert said.count("no realm in its record") == 1
    assert said.index("no realm in its record") < said.index("The short list of everything:")
    assert said.index("no realm in its record") < said.index("Send this to")


def test_setup_declining_the_opt_in_changes_nothing_constructed(site: Site) -> None:
    configure()
    done = run("setup", CODE, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert sync.read_state().characters == []
    assert ingests(site) == []


def test_setup_again_does_not_offer_the_same_character_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    configure()
    assert run("setup", CODE, stdin="y\ny\n").exit_code == 0
    again = run("setup", stdin="")
    assert again.exit_code == 0, again.output
    assert "already logged in" in again.output
    assert "No new character" in again.output
    assert "Nothing new to send" in again.output


def test_setup_never_opts_in_the_binds_scope_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    configure()
    run("setup", CODE, stdin="y\ny\n")
    assert "binds_macros" not in json.dumps(sync.read_state().model_dump(mode="json")["characters"])


def test_setup_no_answer_is_no_constructed(site: Site) -> None:
    configure()
    done = run("setup", CODE, stdin="")
    assert done.exit_code == 0
    assert sync.read_state().characters == []


@pytest.fixture(autouse=True)
def tables_cached(request: pytest.FixtureRequest, monkeypatch: pytest.MonkeyPatch) -> None:
    """Most tests are not about the game tables: say none is missing."""
    if "tables" not in request.node.name:
        monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})


class FakeData:
    """A constructed stand-in for the game-data client: no request is made
    (ADR-0012); it records each table asked for."""

    def __init__(self, tmp: Path) -> None:
        self.cache_dir = tmp
        self.asked: list[tuple[str, str]] = []

    def table_path(self, name: str, version: str) -> Path:
        return self.cache_dir / f"{name}-{version}"

    def table(self, name: str, version: str) -> Path:
        self.asked.append((name, version))
        return self.table_path(name, version)


@pytest.fixture
def fake_data(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> FakeData:
    data = FakeData(tmp_path)

    @contextlib.contextmanager
    def opened() -> Any:
        yield data

    monkeypatch.setattr(_cmd_doctor, "_open_gamedata", opened)
    return data


def test_setup_offers_the_missing_game_tables_and_downloads_them_constructed(
    site: Site, reports: dict[str, Any], fake_data: FakeData
) -> None:
    configure()
    done = run("setup", CODE, stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "Download it now?" in done.output
    assert "wago.tools" in done.output
    assert {name for name, _ in fake_data.asked} == {
        *twink.TABLES,
        twink.RACE_TABLE,
        # M31-19: the talent data and the names, in the same yes.
        *talents.TABLES,
        talents.NAME_TABLE,
        *gamedata.NAME_TABLES,
    }
    assert len(ingests(site)) == 1


def test_setup_declining_the_game_tables_downloads_nothing_and_says_what_stays_empty_constructed(
    site: Site, reports: dict[str, Any], fake_data: FakeData
) -> None:
    configure()
    done = run("setup", CODE, stdin="y\nn\ny\n")
    assert done.exit_code == 0, done.output
    assert fake_data.asked == []
    assert "battlehoned char upgrades" in " ".join(done.output.split())
    assert "gear upgrades you still miss stay empty" in " ".join(done.output.split())
    assert len(ingests(site)) == 1


def test_account_wide_reports_are_built_once_for_every_character_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    flavor, account = FOREVER, "ACCOUNT"
    rows = [
        sync.CharacterScopes(
            flavor=flavor,
            account=account,
            character=f"1/{name}",
            scopes=["reports"],
            set_at="2026-12-15T00:00:00+00:00",
        )
        for name in ("Sandgraal-Rizzen", "Other-Rizzen")
    ]
    refs = [
        syncpacket.CharacterRef(name=r.character.split("/")[1], realm="Roleplay PvP", region="us")
        for r in rows
    ]
    cache: dict[Any, Any] = {}
    root = Path("/constructed/install")
    got = [
        _cmd_sync._sync_reports(r, ref, root, cli._run_report, cache)
        for r, ref in zip(rows, refs, strict=True)
    ]
    alone = _cmd_sync._sync_reports(rows[1], refs[1], root, cli._run_report, None)
    argvs = [tuple(a) for a in reports["argv"]]
    wide = [a for a in argvs if not any(x.startswith("--character") for x in a)]
    assert len(set(wide)) > 3
    # each account-wide command ran once for two characters (and once more
    # for the run with no cache): per-character commands ran per character
    counts = {a: argvs.count(a) for a in set(wide)}
    assert set(counts.values()) == {2}
    per = [a for a in argvs if any(x.startswith("--character") for x in a)]
    assert len(per) == len(set(per)) * 2 or len(per) > len(set(per))

    # what is sent is what a run without the cache sends, for that character
    def bodies(items: list[Any]) -> dict[str, Any]:
        return {i.kind: i.body for i in items}

    assert bodies(got[1][0]) == bodies(alone[0])
    assert all(i.character == refs[1] for i in got[1][0])


def test_setup_keeps_a_pause_made_while_the_opt_in_question_waits_constructed(
    site: Site, reports: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    asked = _cmd_sync._setup_ask

    def pause_then_ask(question: str, *, default: bool) -> bool:
        if question.startswith("Send these characters"):
            sync.save_state(sync.read_state().model_copy(update={"paused": True}))
        return asked(question, default=default)

    monkeypatch.setattr(_cmd_sync, "_setup_ask", pause_then_ask)
    done = run("setup", CODE, stdin="y\ny\n")
    assert done.exit_code == 0, done.output
    assert sync.read_state().paused is True
    assert ingests(site) == [] and report_calls(site) == []
    assert "full text of your macros" in " ".join(done.output.split())


def test_setup_with_no_character_opted_in_asks_about_no_tables_constructed(
    site: Site, fake_data: FakeData
) -> None:
    configure()
    done = run("setup", CODE, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert "Download it now?" not in done.output
    assert "No character is opted into sync" in done.output
    assert fake_data.asked == []


def test_setup_counts_only_the_characters_it_opted_in_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    asked = _cmd_sync._setup_ask

    def decide_then_ask(question: str, *, default: bool) -> bool:
        if question.startswith("Send these characters"):
            (c,) = [c for c in _cmd_sync._setup_characters(None, None, None) if c.has_record]
            sync.save_state(
                sync.read_state().with_scopes(
                    sync.CharacterScopes(
                        flavor=c.flavor,
                        account=c.account,
                        character=c.key,
                        scopes=["matches"],
                        set_at="2026-12-15T00:00:00+00:00",
                    )
                )
            )
        return asked(question, default=default)

    monkeypatch.setattr(_cmd_sync, "_setup_ask", decide_then_ask)
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))
    done = run("setup", CODE, stdin="y\n")
    assert done.exit_code == 0, done.output
    assert "Done: 0 characters opted in." in done.output
    assert sync.read_state().characters[0].scopes == ["matches"]


def test_setup_uses_a_given_code_although_already_logged_in_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    second = "wli_" + "ef" * 32  # constructed
    site.codes.add(second)
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))
    done = run("setup", second, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert [r["body"]["code"] for r in site.requests] == [CODE, second]
    assert "already logged in" not in done.output
    assert sync.read_state().shown is False


def test_setup_with_a_refused_code_keeps_the_old_login_constructed(site: Site) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    done = run("setup", "wli_" + "ef" * 32)  # constructed: the site refuses it
    assert done.exit_code != 0
    token = sync.read_device()
    assert token is not None and token.secret() == TOKEN


def _redeems(site: Site) -> list[str]:
    return [r["body"]["code"] for r in site.requests if r["url"].endswith("redeem_invite")]


def test_a_repeated_plain_setup_redeems_nothing_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))
    for _ in range(2):
        done = run("setup", stdin="n\n")
        assert done.exit_code == 0, done.output
        assert "already logged in" in done.output
    assert _redeems(site) == [CODE]


def test_a_given_line_is_redeemed_on_a_connected_computer_and_says_where_to_remove_the_old_one_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    second = "wli_" + "ef" * 32  # constructed
    site.codes.add(second)
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))
    done = run("setup", second, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert _redeems(site) == [CODE, second]
    said = " ".join(done.output.split())
    assert "earlier connection may still be listed on the site" in said
    assert "Sync and setup" in said and "Remove" in said and "Your computers" in said
    assert second not in done.output and TOKEN not in done.output


def test_a_first_login_does_not_say_there_is_an_earlier_connection_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    monkeypatch.setattr(_cmd_sync, "_setup_first_send", lambda *a, **k: (0, False))
    done = run("setup", CODE, stdin="n\n")
    assert done.exit_code == 0, done.output
    assert "earlier connection" not in done.output


def test_an_unreachable_site_keeps_the_old_login_when_a_line_is_given_constructed(
    site: Site,
) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    site.down = True
    done = run("setup", "wli_" + "ef" * 32)  # constructed
    assert done.exit_code != 0
    token = sync.read_device()
    assert token is not None and token.secret() == TOKEN


def test_ten_computers_already_connected_is_said_in_plain_words_constructed(site: Site) -> None:
    configure()
    assert run("login", CODE).exit_code == 0
    site.full = True
    second = "wli_" + "ef" * 32  # constructed
    site.codes.add(second)
    done = run("setup", second)
    assert done.exit_code != 0
    said = " ".join(done.output.split())
    assert "ten computers are already connected" in said
    assert "Sync and setup" in said and "Remove" in said and "Your computers" in said
    assert "the packet" not in said and second not in done.output
    token = sync.read_device()
    assert token is not None and token.secret() == TOKEN
    assert second in site.codes  # the code was not used up


def _reply(status: int, code: str | None, message: str) -> Any:
    from battlehoned import httpsget

    body: dict[str, Any] = {"details": None, "hint": None, "message": message}
    if code is not None:
        body["code"] = code
    return httpsget.Reply(status, json.dumps(body).encode())


_LIMIT = "a player keeps at most 10 devices; remove one first"


@pytest.mark.parametrize("status", [500, 400])
def test_the_device_limit_is_told_by_its_code_whatever_the_http_status_constructed(
    status: int,
) -> None:
    configure()
    site_ = sync.load_site()
    assert site_ is not None
    with pytest.raises(sync.SyncRejectedError) as raised:
        sync.redeem(site_, CODE, send=lambda _r: _reply(status, "54000", _LIMIT))
    assert "ten computers are already connected" in str(raised.value)


def test_another_refusal_naming_the_devices_table_keeps_its_own_wording_constructed() -> None:
    configure()
    site_ = sync.load_site()
    assert site_ is not None
    with pytest.raises(sync.SyncError) as raised:
        sync.redeem(
            site_,
            CODE,
            send=lambda _r: _reply(403, "42501", "permission denied for table devices"),
        )
    assert "ten computers" not in str(raised.value)
    with pytest.raises(sync.SyncError) as raised:
        sync.redeem(site_, CODE, send=lambda _r: _reply(500, "54000", "too many open invites"))
    assert "ten computers" not in str(raised.value)


def test_a_server_error_without_the_code_is_still_the_site_not_answering_constructed() -> None:
    configure()
    site_ = sync.load_site()
    assert site_ is not None
    with pytest.raises(sync.SyncUnavailableError) as raised:
        sync.redeem(site_, CODE, send=lambda _r: _reply(500, None, _LIMIT))
    assert "ten computers" not in str(raised.value)


def test_setup_takes_the_flavor_in_any_case_constructed(
    site: Site, reports: dict[str, Any]
) -> None:
    configure()
    done = run("setup", CODE, "--flavor", FOREVER.upper(), stdin="y\ny\n")
    assert done.exit_code == 0, done.output
    assert [r.flavor for r in sync.read_state().characters] == [FOREVER]
    assert len(ingests(site)) == 1


def test_setup_never_sends_the_crew_book_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A character opted into `crew` before: setup sends no crew packet and
    counts nothing as shown, so `battlehoned sync` still shows the book first."""
    from battlehoned import crewsync

    built: list[str] = []
    monkeypatch.setattr(crewsync, "build", lambda *a, **k: built.append("crew") or [])
    login()
    opt_in("--on", "gear-talents", "--on", "crew")
    done = run("setup", stdin="y\n")
    assert done.exit_code == 0, done.output
    assert built == []
    assert [r for r in site.requests if r["url"].endswith("sync_crew")] == []
    state = sync.read_state()
    assert state.crew_shown == []
    (row,) = state.characters
    assert "crew" in row.scopes  # the opt-in stays

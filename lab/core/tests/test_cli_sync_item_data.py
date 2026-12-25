# ruff: noqa: F811
"""M30-23: the item data a game update leaves missing is fetched by
`battlehoned sync` and the companion, for a player who had downloaded it, and
what a sync prints while it builds reports.

Constructed: the game-data client is a stand-in that writes one-line tables
into the redirected cache and makes no request (ADR-0012); the site, the
install and the child report runs are those of `test_cli_sync`, with the
`char twink` run refused while a table is missing, as `--cached-only` does.
"""

from __future__ import annotations

import contextlib
import io
import json
import shutil
import threading
import time
import types
from collections.abc import Iterator
from pathlib import Path
from typing import Any, BinaryIO

import httpx
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CHARACTER,
    FOREVER,
    REPORTS,
    Site,
    _kind_of,
    _second_character,
    login,
    matches,
    opt_in,
    report_calls,
    root,
    run,
    site,
    user_data,
)
from typer.testing import CliRunner

from battlehoned import cli, companion, gamedata, pictures, sync, syncpacket, talents, twink
from battlehoned.cli import _cmd_companion, _cmd_sync


class Data:
    """A stand-in for the game-data client over the redirected cache."""

    def __init__(self) -> None:
        self.cache_dir = gamedata.default_cache_dir()
        self.asked: list[tuple[str, str]] = []
        self.unpublished: set[str] = set()
        self.too_slow = False
        self.until: list[float] = []  # the bounds asked for (the companion's)

        self.down_after: int | None = None  # tables had before the source goes away

    @contextlib.contextmanager
    def finish_by(self, at: float) -> Iterator[None]:
        self.until.append(at)
        yield

    def single_attempt(self, **_limits: float) -> contextlib.AbstractContextManager[None]:
        return contextlib.nullcontext()

    def stop_when(self, _stopping: object) -> contextlib.AbstractContextManager[None]:
        return contextlib.nullcontext()

    def table_path(self, name: str, version: str) -> Path:
        return self.cache_dir / "tables" / version / f"{name}.csv"

    def table(self, name: str, version: str) -> Path:
        if self.too_slow:
            self.asked.append((name, version))
            raise gamedata.DownloadTooSlow("https://constructed", "passed its deadline")
        if name in self.unpublished:
            self.asked.append((name, version))
            raise gamedata.TableNotPublished(name, version)
        if self.down_after is not None and len(self.asked) >= self.down_after:
            self.asked.append((name, version))
            raise gamedata.SourceUnavailable("https://constructed", 1, "down (constructed)")
        self.asked.append((name, version))
        return _keep(name, version, "new")


def _keep(name: str, version: str, text: str) -> Path:
    path = gamedata.default_cache_dir() / "tables" / version / f"{name}.csv"
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_text(text, encoding="utf-8")
    return path


@pytest.fixture
def version(root: Path) -> str:
    inst, _ = cli._discover(root)
    found = next(f.version for f in inst.flavors if f.folder == FOREVER)
    assert found is not None
    return found


def _earlier(version: str) -> str:
    return f"{version.split('.')[0]}.0.0.1"


WANTED = (*twink.TABLES, twink.RACE_TABLE)  # what `char upgrades` downloads
ICONS = tuple(t for t in pictures.ITEM_ICON_TABLES if t not in WANTED)  # and its pictures
# M31-19: the talent tables and name tables `talents char --fetch` and `names fetch` download.
MORE = tuple(
    dict.fromkeys(
        t for t in (*talents.TABLES, talents.NAME_TABLE, *gamedata.NAME_TABLES) if t not in WANTED
    )
)
ALL = (*WANTED, *MORE, *ICONS)
TOLD = "Also downloading talent data and names, so the site can show them"


def _downloaded_before(version: str) -> None:
    for name in twink.TABLES:
        _keep(name, _earlier(version), "old")


@pytest.fixture
def data(monkeypatch: pytest.MonkeyPatch, user_data: Path) -> Data:
    fake = Data()

    @contextlib.contextmanager
    def opened() -> Iterator[Data]:
        yield fake

    monkeypatch.setattr(cli, "_open_gamedata", opened)
    return fake


@pytest.fixture
def game(monkeypatch: pytest.MonkeyPatch) -> dict[str, bool | None]:
    """Whether the game runs: closed unless a test says otherwise."""
    state: dict[str, bool | None] = {"running": False}
    monkeypatch.setattr(cli, "_client_running", lambda *a, **k: state["running"])
    return state


@pytest.fixture
def built(monkeypatch: pytest.MonkeyPatch, version: str) -> list[list[str]]:
    ran: list[list[str]] = []

    def child(argv: list[str]) -> tuple[int, str]:
        ran.append(argv)
        kind = _kind_of(argv)
        if kind == "char twink" and gamedata.missing_tables(twink.TABLES, version):
            return cli.EXIT_REFUSED, ""
        name = kind.replace(" --", "--").replace(" ", "-") + ".json"
        return 0, json.dumps(json.loads((REPORTS / name).read_text(encoding="utf-8"))["body"])

    monkeypatch.setattr(cli, "_run_report", child)
    return ran


@pytest.fixture(autouse=True)
def ready(root: Path, site: Site, user_data: Path, game: dict[str, bool | None]) -> None:
    # `root` first: without it `sync scopes` would look for a real install.
    login()
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))
    opt_in("--on", "gear_talents", "--on", "reports")


def sent_kinds(site: Site) -> list[str]:
    return [i["kind"] for c in report_calls(site) for i in c["body"]["packet"]["items"]]


def test_after_an_update_a_sync_downloads_and_sends_the_upgrades_constructed(
    site: Site, data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert data.asked == [(name, version) for name in ALL]
    assert done.output.count("Downloading the game data") == 1
    assert "char twink" in sent_kinds(site)
    # L5: the earlier version's tables are as they were.
    for name in twink.TABLES:
        held = data.table_path(name, _earlier(version))
        assert held.read_text(encoding="utf-8") == "old"
    again = run("--yes")
    assert "Downloading" not in again.output and len(data.asked) == len(ALL)


@pytest.mark.parametrize("held", ["this one", "an earlier one"])
def test_a_missing_wanted_table_is_fetched_where_the_item_tables_are_constructed(
    site: Site, data: Data, built: list[list[str]], version: str, held: str
) -> None:
    """A download by v0.8.0 holds the item tables and no race table."""
    if held == "this one":
        for name in twink.TABLES:
            _keep(name, version, "old")
        missing = [twink.RACE_TABLE]
    else:  # and the new version partly filled
        _downloaded_before(version)
        _keep(twink.TABLES[0], version, "old")
        missing = [*twink.TABLES[1:], twink.RACE_TABLE]
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert data.asked == [(name, version) for name in (*missing, *MORE, *ICONS)]
    assert data.table_path(twink.TABLES[0], version).read_text(encoding="utf-8") == "old"


@pytest.mark.parametrize("held", ["nothing", "only some", "part of this one"])
def test_a_player_who_never_downloaded_is_not_signed_up_constructed(
    site: Site, data: Data, built: list[list[str]], version: str, held: str
) -> None:
    if held == "only some":  # `lookup --fetch` and the like
        _keep("ItemSparse", _earlier(version), "old")
    elif held == "part of this one":  # setup's download cut short, nothing before
        _keep(twink.TABLES[0], version, "old")
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert data.asked == [] and "Downloading" not in done.output
    assert "battlehoned char upgrades" in " ".join(done.output.split())
    assert "char twink" not in sent_kinds(site) and "char show" in sent_kinds(site)


@pytest.mark.parametrize("held", ["1.15.0.1", "999.0.0.1", "another major"])
def test_a_download_for_any_game_version_is_the_choice_constructed(
    site: Site, data: Data, built: list[list[str]], version: str, held: str
) -> None:
    if held == "another major":
        held = f"{int(version.split('.')[0]) + 10}.0.0.1"
    for name in twink.TABLES:
        _keep(name, held, "old")
    done = run("--yes")
    assert done.exit_code == 0, done.output
    # Only the installed version is fetched.
    assert data.asked == [(name, version) for name in ALL]


def test_nothing_is_fetched_for_a_game_whose_reports_are_not_sent_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    assert run("scopes", "--character", CHARACTER, "--off", "reports").exit_code == 0
    assert run("--yes").exit_code == 0
    assert data.asked == []


def test_setup_does_not_ask_a_player_who_has_downloaded_before_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    done = run("setup", stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "Download it now?" not in said
    assert said.count("The game's data for this game version comes with the next") == 1
    assert "`battlehoned sync pause` holds it" in said
    assert data.asked == []


def test_setup_says_nothing_of_item_data_when_no_reports_are_sent_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    assert run("scopes", "--character", CHARACTER, "--off", "reports").exit_code == 0
    done = run("setup", stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "Download it now?" not in done.output and "item data" not in done.output


def test_setup_asks_a_player_with_only_part_and_their_no_stands_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _keep(twink.TABLES[0], version, "old")
    done = run("setup", stdin="n\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "Download it now?" in done.output
    assert run("--yes").exit_code == 0
    assert data.asked == []


@pytest.mark.parametrize("how", ["too slow", "no connection"])
def test_after_a_deadline_or_a_lost_connection_no_more_tables_are_tried_constructed(
    site: Site, data: Data, built: list[list[str]], version: str, how: str
) -> None:
    _downloaded_before(version)
    if how == "too slow":
        data.too_slow = True
    else:
        data.down_after = 0
    failed: dict[str, float] = {}
    assert _cmd_companion._full_pass(None, None, None, failed).sent
    assert len(data.asked) == 1 and list(failed) == [version]


def test_the_companions_download_is_bounded_and_a_sync_by_hand_is_not_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    start = time.monotonic()
    _cmd_companion._full_pass(None, None)
    assert data.until and len(set(data.until)) == 1  # one bound for all of it
    assert 0 < data.until[0] - start <= _cmd_sync._ITEM_DATA_BUDGET_S + 60
    assert _cmd_sync._ITEM_DATA_BUDGET_S == 600
    for name in ALL:
        data.table_path(name, version).unlink(missing_ok=True)
    data.until.clear()
    assert run("--yes").exit_code == 0
    assert data.until == []


def test_the_source_ends_every_download_by_the_bound_constructed() -> None:
    now = [0.0]
    status = [200]

    def body() -> Iterator[bytes]:
        yield b"ID\n"
        now[0] += 700.0
        yield b"1\n"

    def answer(request: httpx.Request) -> httpx.Response:
        if status[0] != 200:
            return httpx.Response(status[0])
        return httpx.Response(
            200,
            headers={
                "content-type": "text/csv",
                "content-disposition": "attachment; filename=Item.1.2.3.4.csv",
            },
            content=body(),
        )

    def why(source: gamedata.WagoSource, error: type[Exception]) -> str:
        with pytest.raises(error) as raised:
            source.fetch_table("Item", "1.2.3.4", io.BytesIO())
        return str(raised.value)

    with gamedata.WagoSource(
        transport=httpx.MockTransport(answer), monotonic=lambda: now[0], download_deadline=1800.0
    ) as source:
        with source.finish_by(now[0] + 600.0):
            said = why(source, gamedata.DownloadTooSlow)
        assert "the time for downloads ran out" in said and "1800" not in said
        with source.finish_by(now[0] - 1.0):  # no time left before the first attempt
            said = why(source, gamedata.SourceUnavailable)
        assert "the time for downloads ran out" in said and "1800" not in said
        source.fetch_table("Item", "1.2.3.4", io.BytesIO())  # the bound is gone
        status[0] = 503
        with source.finish_by(now[0] + 1.0):  # no time for the backoff
            said = why(source, gamedata.SourceUnavailable)
        assert "no time left in the time for downloads" in said and "1800" not in said

    # The per-table limit keeps its number when it is the one that applied.
    status[0] = 200
    with (
        gamedata.WagoSource(
            transport=httpx.MockTransport(answer), monotonic=lambda: now[0], download_deadline=500.0
        ) as source,
        source.finish_by(now[0] + 10_000.0),
    ):
        assert "the 500 s deadline ran out" in why(source, gamedata.DownloadTooSlow)
    status[0] = 503
    with gamedata.WagoSource(
        transport=httpx.MockTransport(answer), monotonic=lambda: now[0], download_deadline=1.0
    ) as source:
        with source.finish_by(now[0] + 10_000.0):
            said = why(source, gamedata.SourceUnavailable)
        assert "no time left in the 1 s deadline" in said


def test_a_long_download_says_it_is_still_working_constructed(
    monkeypatch: pytest.MonkeyPatch, data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    heard = threading.Event()
    real, note = data.table, cli._note

    def slow(name: str, build: str) -> Path:
        heard.wait(10)
        return real(name, build)

    def listen(message: str, *values: object) -> None:
        note(message, *values)
        if message.startswith("Still downloading"):
            heard.set()

    monkeypatch.setattr(data, "table", slow)
    monkeypatch.setattr(cli, "_note", listen)
    monkeypatch.setattr(_cmd_sync, "_PROGRESS_EVERY_S", 0.05)
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert "Still downloading the game data: " in done.output


def test_a_retry_held_by_a_running_game_looks_again_only_after_a_minute_constructed(
    monkeypatch: pytest.MonkeyPatch, data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    probes: list[int] = []
    state: list[bool | None] = [None]

    def probe(*_: object) -> bool | None:
        probes.append(1)
        return state[0]

    monkeypatch.setattr(cli, "_client_running", probe)
    failed = {version: time.monotonic() - _cmd_sync._ITEM_DATA_WAIT_S - 1}
    before = failed[version]
    for _ in range(5):
        assert not _cmd_sync._item_data_retry(None, None, failed)
    assert len(probes) == 1 and failed[version] == before  # not a new failure
    state[0] = False
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert len(probes) == 1
    failed[_cmd_sync._GAME_SEEN] -= _cmd_sync._ITEM_DATA_LOOK_S
    assert _cmd_sync._item_data_retry(None, None, failed)
    assert failed == {}


@pytest.mark.parametrize("running", [True, None], ids=["running", "cannot be told"])
def test_the_companion_waits_for_the_game_to_close_constructed(
    site: Site,
    data: Data,
    built: list[list[str]],
    version: str,
    game: dict[str, bool | None],
    running: bool | None,
) -> None:
    _downloaded_before(version)
    game["running"] = running
    assert _cmd_companion._full_pass(None, None).sent
    assert data.asked == [] and "char show" in sent_kinds(site)
    game["running"] = False
    _cmd_companion._full_pass(None, None)
    assert len(data.asked) == len(ALL) and "char twink" in sent_kinds(site)


@pytest.mark.parametrize("running", [True, None], ids=["running", "cannot be told"])
def test_a_sync_by_hand_downloads_with_the_game_open_constructed(
    site: Site,
    data: Data,
    built: list[list[str]],
    version: str,
    game: dict[str, bool | None],
    running: bool | None,
) -> None:
    _downloaded_before(version)
    game["running"] = running
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert len(data.asked) == len(ALL) and "char twink" in sent_kinds(site)
    assert "game data is downloaded once" not in done.output


def test_an_unpublished_icon_table_holds_nothing_back_and_is_no_reason_to_retry_constructed(
    site: Site, data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    data.unpublished = set(ICONS)
    failed: dict[str, float] = {}
    assert _cmd_companion._full_pass(None, None, None, failed).sent
    assert "char twink" in sent_kinds(site)
    assert gamedata.missing_tables(WANTED, version) == []
    assert list(failed) == [f"icons:{version}"]
    asked = len(data.asked)
    # An hour on: no retry of its own, and nothing about the item data is missing.
    failed[f"icons:{version}"] -= _cmd_sync._ITEM_DATA_WAIT_S * 2
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert len(data.asked) == asked
    # By hand it is tried again, and there is no hint.
    done = run("--yes")
    assert len(data.asked) > asked and "battlehoned char upgrades" not in done.output


def test_an_icon_table_is_not_asked_again_within_the_hour_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    data.unpublished = set(ICONS)
    failed: dict[str, float] = {}
    _cmd_companion._full_pass(None, None, None, failed)
    asked = len(data.asked)
    _cmd_companion._full_pass(None, None, None, failed)
    assert len(data.asked) == asked


def test_a_dry_run_downloads_nothing_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    assert run("--dry-run").exit_code == 0
    assert data.asked == []


def test_pause_holds_the_download_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    assert run("pause").exit_code == 0
    assert run("--yes").exit_code == 0
    assert not _cmd_companion._full_pass(None, None).sent
    failed = {version: -_cmd_sync._ITEM_DATA_WAIT_S * 2}
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert data.asked == []
    assert run("resume").exit_code == 0
    assert run("--yes").exit_code == 0
    assert len(data.asked) == len(ALL)


def test_the_match_pass_downloads_nothing_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    opt_in("--on", "matches")
    _cmd_companion._one_pass(None, None)
    assert data.asked == []


def test_a_partial_download_loses_no_report_and_a_sync_by_hand_tries_at_once_constructed(
    site: Site, data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    data.down_after = 2
    done = run("--yes")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert said.count("The item data could not be downloaded") == 1
    everything = {k for k in syncpacket.REPORT_KINDS if k not in ("addons updates", "char twink")}
    assert set(sent_kinds(site)) == everything
    data.down_after = None
    assert run("--yes").exit_code == 0
    assert gamedata.missing_tables(WANTED, version) == []
    assert "char twink" in sent_kinds(site)


def test_an_unexpected_error_in_the_download_does_not_stop_a_sync_constructed(
    monkeypatch: pytest.MonkeyPatch, site: Site, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)

    def broken() -> Any:
        raise RuntimeError("constructed")

    monkeypatch.setattr(cli, "_open_gamedata", broken)
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert "RuntimeError" in done.output and "char show" in sent_kinds(site)


def test_the_companion_waits_an_hour_after_a_failure_constructed(
    capsys: pytest.CaptureFixture[str],
    site: Site,
    data: Data,
    built: list[list[str]],
    version: str,
    game: dict[str, bool | None],
) -> None:
    _downloaded_before(version)
    data.down_after = 0
    failed: dict[str, float] = {}
    assert _cmd_companion._full_pass(None, None, None, failed).sent
    assert list(failed) == [version] and len(data.asked) == 1
    data.down_after = None
    # Within the hour: neither another pass nor the retry asks again.
    _cmd_companion._full_pass(None, None, None, failed)
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert len(data.asked) == 1
    failed[version] -= _cmd_sync._ITEM_DATA_WAIT_S
    game["running"] = True
    capsys.readouterr()
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert len(data.asked) == 1
    assert capsys.readouterr().err == ""  # asked every look, so it says nothing
    game["running"] = False
    failed[_cmd_sync._GAME_SEEN] -= _cmd_sync._ITEM_DATA_LOOK_S
    assert _cmd_sync._item_data_retry(None, None, failed)
    assert failed == {} and len(data.asked) == 1 + len(ALL)
    assert _cmd_companion._full_pass(None, None, None, failed).sent
    assert "char twink" in sent_kinds(site)


@pytest.mark.parametrize("running", [True, None, False])
def test_a_retry_that_works_makes_the_full_pass_due_only_with_the_game_closed_constructed(
    running: bool | None,
) -> None:
    passes: list[int] = []
    due = [False]
    now = [100.0]

    def full() -> companion.PassResult:
        passes.append(1)
        return companion.PassResult()

    loop = companion.Companion(
        watched=lambda: (),
        sync_pass=companion.PassResult,
        paused=lambda: False,
        set_paused=lambda _: None,
        saved_watched=lambda: ((), running),
        full_pass=full,
        full_retry=lambda: due.pop() if due else False,
        clock=lambda: now[0],
    )
    loop.tick()
    before = len(passes)
    now[0] += 4000.0
    due[:] = [True]
    loop.tick()
    assert len(passes) - before == (1 if running is False else 0)


def test_a_game_update_changes_what_the_companion_watches_constructed(
    built: list[list[str]], version: str
) -> None:
    seen, _running = _cmd_companion._saved_watch(None, None)
    assert (f"version:{FOREVER}:{version}", 0, 0) in seen


def test_each_character_gets_one_line_and_there_is_one_summary_constructed(
    root: Path, built: list[list[str]]
) -> None:
    other = _second_character(root)
    assert run("scopes", "--character", other, "--on", "reports").exit_code == 0
    done = run("--yes")
    assert done.exit_code == 0, done.output
    lines = done.output.splitlines()
    assert sum(line.startswith("Reports for ") for line in lines) == 2
    assert sum(line.startswith("Built the reports for 2 characters in ") for line in lines) == 1
    assert "Building reports" not in done.output


def test_a_slow_report_does_not_leave_the_screen_silent_constructed(
    monkeypatch: pytest.MonkeyPatch, built: list[list[str]]
) -> None:
    release = threading.Event()
    real = cli._run_report

    def slow(argv: list[str]) -> tuple[int, str]:
        if _kind_of(argv) == "char show":
            release.wait(10)
        return real(argv)  # type: ignore[no-any-return]

    said: list[str] = []
    note = cli._note

    def heard(message: str, *values: object) -> None:
        said.append(message)
        if message.startswith("Still building"):
            release.set()
        note(message, *values)

    monkeypatch.setattr(cli, "_run_report", slow)
    monkeypatch.setattr(cli, "_note", heard)
    monkeypatch.setattr(_cmd_sync, "_PROGRESS_EVERY_S", 0.05)
    assert run("--yes").exit_code == 0
    assert any(message.startswith("Still building reports: ") for message in said)


@pytest.mark.parametrize("code", [1, 3, -1, -2, -3])
def test_no_printed_sync_or_companion_line_holds_twink_constructed(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    data: Data,
    version: str,
    code: int,
) -> None:
    _downloaded_before(version)
    data.down_after = 0
    monkeypatch.setattr(cli, "_run_report", lambda argv: (code, ""))
    monkeypatch.setattr(_cmd_sync, "_PROGRESS_EVERY_S", 0.0001)
    said = [run("--yes").output, run("--dry-run").output, run("--help").output]
    capsys.readouterr()
    result = _cmd_companion._full_pass(None, None, set(), {})
    if result.message:
        said.append(result.message.format(*result.values))
    heard = capsys.readouterr()
    said += [heard.out, heard.err]
    assert "gear upgrades" in "".join(said)
    assert "twink" not in "".join(said).lower()


def test_cached_any_is_a_whole_set_of_one_version_constructed(tmp_path: Path) -> None:
    for version, names in (("2.1.0.5", ("A",)), ("3.0.0.1", ("B",))):
        for name in names:
            path = tmp_path / "tables" / version / f"{name}.csv"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("ID", encoding="utf-8")
    assert not gamedata.cached_any(("A", "B"), cache_dir=tmp_path)  # split over two
    assert gamedata.cached_any(("A",), cache_dir=tmp_path)
    assert not gamedata.cached_any(("A",), cache_dir=tmp_path / "none")


# ─── M30-28: a download skipped for another open game is tried later ──────────

OTHER = "_other_"  # constructed: a second game folder, under no real name


class Waiting:
    """The companion's real loop on a fake clock, with a fake client state per
    game folder. The player's folder is closed; the other one starts open."""

    def __init__(self, monkeypatch: pytest.MonkeyPatch) -> None:
        self.now = 1000.0
        self.open: dict[str, bool | None] = {FOREVER: False, OTHER: True}
        self.looked: list[str] = []
        monkeypatch.setattr(cli, "_client_running", self.client)
        clock = types.SimpleNamespace(monotonic=lambda: self.now, sleep=time.sleep)
        monkeypatch.setattr(_cmd_sync, "time", clock)
        self.failed: dict[str, float] = {}
        self.loop = self.start(self.failed)

    def client(self, _inst: object, chosen: Any) -> bool | None:
        self.looked.append(chosen.folder)
        return self.open[chosen.folder]

    def start(self, failed: dict[str, float]) -> companion.Companion:
        return companion.Companion(
            watched=lambda: (),
            sync_pass=companion.PassResult,
            paused=lambda: False,
            set_paused=lambda _: None,
            saved_watched=lambda: _cmd_companion._saved_watch(None, None),
            full_pass=lambda: _cmd_companion._full_pass(None, None, None, failed),
            full_retry=lambda: _cmd_sync._item_data_retry(None, None, failed),
            clock=lambda: self.now,
        )

    def run(self, seconds: float) -> None:
        end = self.now + seconds
        while self.now < end:
            self.loop.tick()
            self.now += self.loop.poll


@pytest.fixture
def waiting(
    monkeypatch: pytest.MonkeyPatch,
    root: Path,
    data: Data,
    built: list[list[str]],
    version: str,
) -> Waiting:
    other = root / OTHER
    other.mkdir()
    shutil.copy2(root / FOREVER / ".flavor.info", other / ".flavor.info")
    inst, _ = cli._discover(root)
    assert sorted(f.folder for f in inst.flavors) == [FOREVER, OTHER]
    _downloaded_before(version)
    return Waiting(monkeypatch)


HELD = "The missing game data is downloaded once every version of the game is closed."


@pytest.mark.parametrize("running", [True, None], ids=["running", "cannot be told"])
def test_a_download_skipped_for_another_game_runs_once_when_it_closes_constructed(
    capsys: pytest.CaptureFixture[str],
    waiting: Waiting,
    site: Site,
    data: Data,
    running: bool | None,
) -> None:
    waiting.open[OTHER] = running
    waiting.run(30)
    assert data.asked == [] and "char show" in sent_kinds(site)
    waiting.open[OTHER] = False
    waiting.run(_cmd_sync._ITEM_DATA_LOOK_S + 30)
    assert len(data.asked) == len(ALL) and "char twink" in sent_kinds(site)
    assert waiting.failed == {}
    waiting.run(2 * _cmd_sync._ITEM_DATA_WAIT_S)
    assert len(data.asked) == len(ALL)
    assert capsys.readouterr().err.count(HELD) == 1


def test_a_game_left_open_brings_no_download_and_one_line_constructed(
    capsys: pytest.CaptureFixture[str], root: Path, waiting: Waiting, data: Data
) -> None:
    waiting.run(600)
    # A logout of the player's own brings another full pass while it waits.
    saved = next((root / FOREVER / "WTF" / "Account").rglob("SavedVariables"))
    (saved / "Battlehoned.lua").write_text("", encoding="utf-8")
    waiting.loop.sync_now()
    waiting.run(600)
    assert data.asked == []
    assert set(waiting.failed) == {_cmd_sync._OWED, _cmd_sync._GAME_SEEN}
    err = capsys.readouterr().err
    assert err.count(HELD) == 1 and "data" not in err.replace(HELD, "")


def test_waiting_looks_at_the_other_game_no_more_than_once_a_minute_constructed(
    waiting: Waiting,
) -> None:
    waiting.run(60)
    before = waiting.looked.count(OTHER)
    waiting.run(600)
    assert waiting.looked.count(OTHER) - before <= 10


def test_a_download_that_fails_after_the_wait_keeps_the_hour_constructed(
    waiting: Waiting, data: Data, version: str
) -> None:
    waiting.run(30)
    data.down_after = 0
    waiting.open[OTHER] = False
    waiting.run(600)
    assert len(data.asked) == 1 and list(waiting.failed) == [version]
    data.down_after = None
    waiting.run(_cmd_sync._ITEM_DATA_WAIT_S)
    assert len(data.asked) == 1 + len(ALL) and waiting.failed == {}


def test_all_closed_from_the_start_downloads_at_once_and_owes_nothing_constructed(
    capsys: pytest.CaptureFixture[str], waiting: Waiting, data: Data
) -> None:
    waiting.open[OTHER] = False
    waiting.run(2)
    assert len(data.asked) == len(ALL) and waiting.failed == {}
    assert HELD not in capsys.readouterr().err


def test_a_companion_stopped_while_waiting_leaves_nothing_behind_constructed(
    waiting: Waiting, data: Data, user_data: Path, root: Path
) -> None:
    def files() -> set[Path]:
        return {p for top in (user_data, root) for p in top.rglob("*") if p.is_file()}

    before = sync.read_state().model_dump()
    held_before = {p for p in files() if "tables" in p.parts}
    waiting.run(120)
    waiting.loop.quit()
    assert {p for p in files() if "tables" in p.parts} == held_before
    assert set(sync.read_state().model_dump()) == set(before)
    assert not any("owed" in p.read_text(errors="ignore") for p in files() if p.suffix == ".json")
    # The next start behaves as before: a full pass at once, which skips again.
    waiting.open[OTHER] = False
    fresh: dict[str, float] = {}
    waiting.loop = waiting.start(fresh)
    waiting.run(2)
    assert len(data.asked) == len(ALL) and fresh == {}


# ─── M31-19: talent data and the names of classes and professions ────────────


def _items_current(version: str) -> None:
    """A player who said yes before this release, with this version's item tables."""
    for name in (*WANTED, *ICONS):
        _keep(name, version, "old")


def _asked(data: Data) -> list[str]:
    return [name for name, _ in data.asked]


def test_the_new_tables_are_fetched_once_and_said_once_constructed(
    capsys: pytest.CaptureFixture[str], data: Data, built: list[list[str]], version: str
) -> None:
    _items_current(version)
    failed: dict[str, float] = {}
    for _ in range(3):
        _cmd_companion._full_pass(None, None, None, failed)
    assert _asked(data) == list(MORE) and failed == {}
    assert {"SpellName", "TraitNode", "ChrClasses", "SkillLine"} <= set(MORE)
    assert capsys.readouterr().err.count(TOLD) == 1
    # A new build: the tables again, and the line not again.
    for name in MORE:
        data.table_path(name, version).unlink()
    data.asked.clear()
    _cmd_companion._full_pass(None, None, None, failed)
    assert _asked(data) == list(MORE)
    assert TOLD not in capsys.readouterr().err


def test_a_player_who_said_no_gets_none_of_it_constructed(
    data: Data, built: list[list[str]]
) -> None:
    done = run("setup", stdin="n\ny\ny\n")
    assert done.exit_code == 0, done.output
    again = run("--yes")
    _cmd_companion._full_pass(None, None, None, {})
    assert data.asked == [] and TOLD not in done.output + again.output


def test_setup_names_all_of_it_downloads_it_and_needs_no_second_line_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    done = run("setup", stdin="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    for word in ("items, talents, and the names of classes and professions", "about 18 MB"):
        assert word in said
    # The pictures' tables follow with the first sync.
    assert _asked(data) == [*WANTED, *MORE]
    for name in MORE:
        data.table_path(name, version).unlink()
    assert TOLD not in run("--yes").output


def test_the_new_tables_wait_for_the_game_then_keep_the_hour_after_a_failure_constructed(
    capsys: pytest.CaptureFixture[str], waiting: Waiting, data: Data, version: str
) -> None:
    for name in (*WANTED, *ICONS):
        _keep(name, version, "old")
    waiting.run(600)
    assert data.asked == []
    data.down_after = 0
    waiting.open[OTHER] = False
    waiting.run(600)
    assert _asked(data) == [MORE[0]] and list(waiting.failed) == [f"more:{version}"]
    waiting.run(600)
    assert len(data.asked) == 1  # within the hour
    data.down_after = None
    waiting.run(_cmd_sync._ITEM_DATA_WAIT_S)
    assert _asked(data)[1:] == list(MORE) and waiting.failed == {}
    err = capsys.readouterr().err
    assert err.count(HELD) == 1 and err.count(TOLD) == 1
    assert err.count("The talent data and names could not be downloaded") == 1
    assert "item data could not" not in err


def test_an_item_table_that_is_not_published_does_not_hold_the_talent_data_back_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _downloaded_before(version)
    data.unpublished = {"ItemSparse"}
    failed: dict[str, float] = {}
    _cmd_companion._full_pass(None, None, None, failed)
    assert gamedata.missing_tables(MORE, version) == [] and list(failed) == [version]


class Recorded:
    """The recorded wago.tools tables of 70058 where there is one (served as
    the installed version's, constructed), else a constructed one-line table."""

    name = "fixtures"

    def __init__(self) -> None:
        self.asked: list[str] = []

    def fetch_builds(self, dest: BinaryIO) -> str:
        raise AssertionError("not needed")

    def fetch_table(self, table: str, build: str, dest: BinaryIO) -> str:
        self.asked.append(table)
        wago = Path(__file__).resolve().parent / "fixtures" / "wago"
        for suffix in (".csv", ".subset.csv"):
            path = wago / f"{table}.1.60.1.70058{suffix}"
            if path.is_file():
                dest.write(path.read_bytes())
                break
        else:
            dest.write(b"ID\n")
        return f"fixture:{table}.{build}.csv"


def test_the_talents_report_built_after_the_download_has_the_tree_constructed(
    monkeypatch: pytest.MonkeyPatch,
    root: Path,
    built: list[list[str]],
    version: str,
    user_data: Path,
) -> None:
    source = Recorded()

    @contextlib.contextmanager
    def opened() -> Iterator[gamedata.GameData]:
        yield gamedata.GameData(source)

    monkeypatch.setattr(cli, "_open_gamedata", opened)
    row = next(r for r in sync.read_state().characters if r.scopes)
    argv = _cmd_sync._report_argv("talents char", row, "Sandgraal", root)

    def report() -> dict[str, Any]:
        done = CliRunner().invoke(cli.app, argv)
        assert done.exit_code == 0, done.output
        return json.loads(done.stdout)  # type: ignore[no-any-return]

    before = report()
    assert before["tree"] is None and before["tables_missing"] and source.asked == []
    _downloaded_before(version)
    assert _cmd_companion._full_pass(None, None, None, {}).sent
    after = report()
    assert after["tables_missing"] == [] and after["tree"]["nodes"]
    assert after["class_name"] is not None


def test_a_retry_that_brings_some_of_the_talent_tables_makes_the_reports_due_once_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _items_current(version)
    data.unpublished = {"SkillLine"}
    key = f"more:{version}"
    failed = {key: time.monotonic() - _cmd_sync._ITEM_DATA_WAIT_S - 1}
    assert _cmd_sync._item_data_retry(None, None, failed)
    assert gamedata.missing_tables(MORE, version) == ["SkillLine"]
    # The failure still holds the next try for the hour.
    assert list(failed) == [key]
    assert not _cmd_sync._item_data_retry(None, None, failed)
    # A later try that brings nothing new makes nothing due.
    failed[key] -= _cmd_sync._ITEM_DATA_WAIT_S + 1
    data.asked.clear()
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert _asked(data) == ["SkillLine"] and list(failed) == [key]


def test_a_retry_that_brings_no_talent_table_makes_nothing_due_constructed(
    data: Data, built: list[list[str]], version: str
) -> None:
    _items_current(version)
    data.down_after = 0
    key = f"more:{version}"
    failed = {key: time.monotonic() - _cmd_sync._ITEM_DATA_WAIT_S - 1}
    assert not _cmd_sync._item_data_retry(None, None, failed)
    assert _asked(data) == [MORE[0]] and list(failed) == [key]


def test_quit_during_the_download_ends_it_without_calling_it_failed_constructed(
    site: Site,
    data: Data,
    built: list[list[str]],
    version: str,
    capsys: pytest.CaptureFixture[str],
) -> None:
    _downloaded_before(version)
    failed: dict[str, float] = {}
    # Quit lands while the first table is being fetched.
    result = _cmd_companion._full_pass(None, None, None, failed, lambda: bool(data.asked))
    said = capsys.readouterr()
    assert not result.sent and result.message is None and failed == {}
    assert built == [] and "could not be downloaded" not in said.out + said.err
    # Only the set of tables already being fetched: no talent or picture tables.
    assert {name for name, _ in data.asked} <= set(WANTED)

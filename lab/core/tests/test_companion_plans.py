"""The companion applies the site's plans by itself (M28-04, ADR-0054).

Two layers. The loop's timing (`battlehoned.companion`) with constructed
passes: the plans pass runs at start, every `PLANS_EVERY` seconds and on
Sync now, never while paused, and a lost login stops the loop. Then the
companion's own plans pass (`_plans_pass`), on `test_cli_sync_apply.py`'s
fixtures (imported): the captured launch-client tree in `tmp_path`, a
**constructed** stand-in for `plans_pending` and `plan_mark`, no network,
no listening socket, a fake process table and redirected folders. CliRunner
gives no terminal, as a companion started at login has none. The plans are
constructed. Nothing reads or writes a real install.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from test_cli_sync_apply import (
    CHAR_ADDONS,
    SPEC,
    FakeProcess,
    Site,
    _use_table,
    make_plan,
    proposal_plan,
    run,
    tree,
)
from test_cli_sync_apply import flavor as flavor
from test_cli_sync_apply import idle as idle
from test_cli_sync_apply import no_listening as no_listening
from test_cli_sync_apply import site as site
from test_cli_sync_apply import user_data as user_data

from battlehoned import cli, companion, guard, httpsget, snapshot, sync

# ─── the loop (constructed passes) ───────────────────────────────────────────


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def _loop(clock: Clock, plans: list[str], result: companion.PassResult | None = None) -> Any:
    state = {"paused": False}

    def plans_pass() -> companion.PassResult:
        plans.append("plans")
        return result or companion.PassResult()

    c = companion.Companion(
        watched=lambda: (),
        sync_pass=lambda: companion.PassResult(),
        paused=lambda: state["paused"],
        set_paused=lambda p: state.update(paused=p),
        plans_pass=plans_pass,
        clock=clock,
    )
    return c


def test_plans_are_fetched_at_start_then_every_interval_constructed() -> None:
    clock, plans = Clock(), []
    c = _loop(clock, plans)
    c.tick()
    assert plans == ["plans"]
    clock.now += companion.PLANS_EVERY - 1
    c.tick()
    assert plans == ["plans"]
    clock.now += 1
    c.tick()
    assert plans == ["plans", "plans"]
    c.controls().sync_now()
    c.tick()
    assert plans == ["plans", "plans", "plans"]


def test_pause_holds_plans_constructed() -> None:
    clock, plans = Clock(), []
    c = _loop(clock, plans)
    c.controls().pause()
    for _ in range(3):
        c.tick()
        clock.now += companion.PLANS_EVERY
    c.controls().sync_now()
    c.tick()
    assert plans == []
    c.controls().resume()
    c.tick()
    assert plans == ["plans"]


def test_a_lost_login_in_the_plans_pass_stops_the_loop_constructed() -> None:
    clock, plans = Clock(), []
    said: list[str] = []
    c = _loop(clock, plans, companion.PassResult(message="Stopped: logged out", stop=True))
    c.say = lambda line, *values: said.append(line)
    c.tick()
    assert c.stopped
    assert "Stopped: logged out" in said


def test_a_site_that_is_down_backs_off_the_plans_constructed() -> None:
    clock, plans = Clock(), []
    c = _loop(clock, plans, companion.PassResult(retry=True))
    c.tick()
    clock.now += companion.PLANS_EVERY
    c.tick()
    assert plans == ["plans"]  # backing off past the interval
    clock.now += companion.RETRY_FIRST
    c.tick()
    assert plans == ["plans", "plans"]


# ─── the companion's plans pass, through the CLI's own path ──────────────────


@pytest.fixture(autouse=True)
def said_yes(request: pytest.FixtureRequest, user_data: Path, flavor: Path) -> None:
    """A player who already said yes, as every v0.7.0 player has: the first
    packet was shown (`shown`), with no consent record of setup's. The plans
    pass needs a login that has been agreed to (M30-02). It names `user_data`
    first: the folders are redirected before the login is made."""
    if "site" in request.fixturenames:
        request.getfixturevalue("site")
        sync.update_state(lambda s: s.model_copy(update={"shown": True}))


def _pass(seen: set[str] | None = None) -> companion.PassResult:
    return cli._cmd_companion._plans_pass(None, None, set() if seen is None else seen)


def _addons_plan() -> dict[str, Any]:
    return make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})


def test_a_plan_applies_with_no_terminal_and_is_reported_with_its_snapshot(
    site: Site, flavor: Path, no_listening: list[str], capsys: pytest.CaptureFixture[str]
) -> None:
    plan = _addons_plan()
    site.plans = [plan]
    result = _pass()
    assert b"Necrosis: enabled" in (flavor / CHAR_ADDONS).read_bytes()
    (record,) = guard.history()
    assert record.state == "committed"
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert result.message is not None and "applied" in result.message
    assert result.values == (1, 0)
    out = capsys.readouterr()
    assert "turn on the addon Necrosis" in out.out
    assert "Applied. A snapshot" in out.out
    assert no_listening == []
    assert run("undo", "--yes").exit_code == 0


def test_while_the_client_runs_nothing_is_fetched_and_the_plan_waits(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    plan = _addons_plan()
    site.plans = [plan]
    before = tree(flavor)
    exe = flavor / "World of Warcraft Classic.app" / "Contents" / "MacOS" / "World of Warcraft"
    _use_table(monkeypatch, FakeProcess(7300, "World of Warcraft", str(exe)))
    result = _pass()
    assert not result.stop and not result.retry and result.message is None
    assert site.requests == []
    assert tree(flavor) == before
    _use_table(monkeypatch)  # the game closed
    _pass()
    assert site.marks == [(plan["id"], "applied")]


def test_paused_nothing_is_fetched_or_applied(site: Site, flavor: Path) -> None:
    site.plans = [_addons_plan()]
    before = tree(flavor)
    assert run("sync", "pause").exit_code == 0
    site.requests.clear()
    result = _pass()
    assert result.message is None and not result.stop
    assert site.requests == []
    assert tree(flavor) == before


def test_signed_out_nothing_is_fetched_and_the_loop_stops(site: Site, flavor: Path) -> None:
    site.plans = [_addons_plan()]
    before = tree(flavor)
    assert run("sync", "logout").exit_code == 0
    site.requests.clear()
    result = _pass()
    assert result.stop
    assert site.requests == []
    assert tree(flavor) == before
    assert guard.history() == ()


def test_a_revoked_login_stops_the_loop(site: Site, flavor: Path) -> None:
    site.tokens.clear()
    site.plans = [_addons_plan()]
    result = _pass()
    assert result.stop
    assert guard.history() == ()


def test_a_failed_plan_is_reported_once_across_passes(
    site: Site, flavor: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    plan = proposal_plan(
        body={
            "character": SPEC,
            "changes": [{"op": "bind", "key": "CTRL-F11", "command": "NOT_A_COMMAND"}],
        }
    )
    site.plans = [plan]
    site.marks_down = 1  # the first mark cannot reach the site
    seen: set[str] = set()
    _pass(seen)
    first = capsys.readouterr()
    assert "The proposal was refused" in first.out
    assert site.marks == []
    _pass(seen)  # told again, not run again
    second = capsys.readouterr()
    assert "The proposal was refused" not in second.out
    assert site.marks == [(plan["id"], "refused")]
    _pass(seen)
    assert site.marks == [(plan["id"], "refused")]
    assert sync.read_state().plan_done(plan["id"]) is not None


def test_a_plan_waiting_for_this_computer_is_printed_once(
    site: Site, flavor: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    plan = proposal_plan(schema_version=2)  # a newer plan shape: update battlehoned
    site.plans = [plan]
    seen: set[str] = set()
    _pass(seen)
    assert "update battlehoned" in capsys.readouterr().out
    _pass(seen)
    assert "update battlehoned" not in capsys.readouterr().out
    assert site.marks == []


def test_an_expired_plan_is_never_applied(site: Site, flavor: Path) -> None:
    from datetime import UTC, datetime, timedelta

    before = tree(flavor)
    gone = datetime.now(UTC) - timedelta(hours=25)
    site.plans = [
        _addons_plan()
        | {"created_at": gone.isoformat(), "expires_at": (gone + timedelta(hours=24)).isoformat()}
    ]
    _pass()
    assert tree(flavor) == before
    assert site.marks == []  # the site marks it expired itself


def test_a_plan_expired_by_this_clock_is_given_back_and_not_reported_each_pass(
    site: Site, flavor: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    """The site still lists it (its clock is behind this one): each pass
    claims it and gives it back, prints it once, and reports no refusal, so
    the companion does not say "1 refused" every 30 seconds (constructed)."""
    from datetime import UTC, datetime, timedelta

    gone = datetime.now(UTC) - timedelta(hours=25)
    plan = _addons_plan() | {
        "created_at": gone.isoformat(),
        "expires_at": (gone + timedelta(hours=24)).isoformat(),
    }
    site.plans = [plan]
    seen: set[str] = set()
    results = [_pass(seen) for _ in range(3)]
    assert all(r.message is None and not r.stop and not r.retry for r in results)
    assert capsys.readouterr().out.count("expired at") == 1
    assert site.releases == [plan["id"]] * 3
    assert site.claimed == {}
    assert site.marks == []
    assert guard.history() == ()


def test_the_command_runs_the_plans_pass(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`battlehoned companion` wires the plans pass in: one tick applies a plan."""
    sync.save_state(sync.read_state().model_copy(update={"shown": True}))
    monkeypatch.setattr(
        cli._cmd_companion, "_one_pass", lambda root, flavor: companion.PassResult()
    )
    monkeypatch.setattr(companion.Companion, "run", lambda self: self.tick())
    plan = _addons_plan()
    site.plans = [plan]
    done = run("companion")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == [(plan["id"], "applied")]
    assert "Plans from the site: 1 applied, 0 refused." in done.stderr


def test_while_a_hand_run_sync_apply_takes_plans_the_companion_takes_none(
    site: Site, flavor: Path
) -> None:
    """One process takes plans at a time on this computer (constructed: the
    lock is held here as another process would hold it)."""
    site.plans = [_addons_plan()]
    with sync.plans_lock() as held:
        assert held
        result = _pass()
    assert result.message is None and not result.stop and not result.retry
    assert site.requests == []
    assert guard.history() == ()


# ─── what a login that was never agreed to does (M30-02) ─────────────────────


def test_an_existing_player_with_no_consent_record_still_has_plans_applied(
    site: Site, flavor: Path
) -> None:
    state = sync.read_state()
    assert state.shown is True and state.consent is None  # a v0.7.0 player
    plan = _addons_plan()
    site.plans = [plan]
    _pass()
    assert site.marks == [(plan["id"], "applied")]


def test_a_login_nobody_agreed_to_fetches_and_applies_nothing_but_does_not_stop(
    site: Site, flavor: Path
) -> None:
    sync.update_state(lambda s: s.model_copy(update={"shown": False}))
    site.plans = [_addons_plan()]
    before = tree(flavor)
    site.requests.clear()
    result = _pass()
    assert not result.stop and result.message is None
    assert site.requests == [] and tree(flavor) == before and site.marks == []


def test_signed_out_stops_the_loop_even_for_a_login_nobody_agreed_to(
    site: Site, flavor: Path
) -> None:
    sync.update_state(lambda s: s.model_copy(update={"shown": False}))
    assert run("sync", "logout").exit_code == 0
    assert _pass().stop


def test_a_revoked_login_agreed_to_by_setup_stops_the_loop(site: Site, flavor: Path) -> None:
    sync.update_state(lambda s: s.model_copy(update={"shown": False}))
    token = sync.read_device()
    assert token is not None
    row = sync.ConsentRow(
        flavor=flavor.name, account="LABACCOUNTA", character=SPEC, scopes=["matches"]
    )
    sync.update_state(lambda s: s.with_consent(token, [row], "2026-12-22T00:00:00+00:00"))
    site.tokens.clear()
    site.plans = [_addons_plan()]
    assert _pass().stop  # agreed to by setup's yes; the site no longer knows the token


# ─── after a plan, the lists are sent again (M31-11) ─────────────────────────


def _sending_companion(
    monkeypatch: pytest.MonkeyPatch, site: Site
) -> tuple[list[dict[str, Any]], companion.PassResult]:
    """`battlehoned companion` for one tick with its own plans and full
    passes, the character opted into reports, and the start-up send done.
    Returns the report packets sent after that, as the tick fills it.
    **Constructed**: the site's `sync_reports`, and a stand-in for the report
    child that answers `snap list` alone, from the real snapshot store."""
    assert run("sync", "scopes", "--character", SPEC, "--on", "reports").exit_code == 0
    monkeypatch.setattr(cli._cmd_sync, "_setup_missing", lambda *a, **k: {})
    # Constructed: the captured record holds no realm, and there is no combat log.
    monkeypatch.setattr(cli._cmd_sync, "_sync_identity_realm", lambda record: "Constructed")

    def child(argv: list[str]) -> tuple[int, str]:
        if not {"snap", "list"} <= set(argv):
            return 1, ""  # every other report is left out
        listing = snapshot.SnapshotStore().list_lenient()
        made = cli.SnapListReport(
            snapshots=[cli._cmd_snap._summary(m) for m in listing.manifests],
            damaged=[],
        )
        return 0, made.model_dump_json()

    monkeypatch.setattr(cli, "_run_report", child)
    packets: list[dict[str, Any]] = []

    def send(request: sync.RpcRequest) -> httpsget.Reply:
        if request.url.rsplit("/", 1)[1] in ("sync_reports", "sync_ingest"):
            body = json.loads(request.body)["packet"]
            packets.append(body)
            done = {"matches": 0, "characters": 0, "reports": len(body["items"]), "recaps": []}
            return httpsget.Reply(200, json.dumps(done).encode())
        return site(request)

    monkeypatch.setattr(sync, "urllib_send", send)
    first = cli._cmd_companion._full_pass(None, None)
    assert first.sent, first
    packets.clear()
    return packets, first


def _snap_lists(packets: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [i for p in packets for i in p["items"] if i.get("kind") == "snap list"]


def _tick_once(monkeypatch: pytest.MonkeyPatch) -> str:
    monkeypatch.setattr(
        cli._cmd_companion, "_one_pass", lambda root, flavor: companion.PassResult()
    )

    def one_tick(loop: companion.Companion) -> None:
        # The start-up send is over: only a plan makes the full pass due.
        assert loop.saved_watched is not None
        loop._saved_last = loop.saved_watched()[0]
        loop.tick()

    monkeypatch.setattr(companion.Companion, "run", one_tick)
    done = run("companion")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    return str(done.stderr)


def test_a_snapshot_plan_applied_sends_the_list_of_backups_in_the_same_pass(
    monkeypatch: pytest.MonkeyPatch, site: Site
) -> None:
    packets, _ = _sending_companion(monkeypatch, site)
    plan = make_plan("snap_create", {"message": "before raid", "screenshots": False})
    site.plans = [plan]
    said = _tick_once(monkeypatch)
    assert site.marks == [(plan["id"], "applied")]
    (listed,) = _snap_lists(packets)
    assert "before raid" in json.dumps(listed["body"])
    assert "Plans from the site: 1 applied, 0 refused." in said


@pytest.mark.parametrize("plans", [[], ["refused"]], ids=["none", "refused"])
def test_with_no_plan_applied_nothing_is_sent(
    plans: list[str], monkeypatch: pytest.MonkeyPatch, site: Site
) -> None:
    packets, _ = _sending_companion(monkeypatch, site)
    assert run("snap", "create", "-m", "made by hand").exit_code == 0  # there is news
    missing = {"snapshot": "0" * 64, "paths": None}
    site.plans = [make_plan("snap_restore", missing)] if plans else []
    _tick_once(monkeypatch)
    assert [outcome for _, outcome in site.marks] == ["refused"] * len(plans)
    assert packets == []


def test_what_was_applied_before_a_failure_is_still_sent(
    monkeypatch: pytest.MonkeyPatch, site: Site
) -> None:
    def part_way(*args: Any, tally: Any, **kwargs: Any) -> None:
        tally.applied = 1
        raise sync.SyncUnavailableError("constructed outage")

    monkeypatch.setattr(cli._cmd_companion, "_take_plans", part_way)
    result = _pass()
    assert result.applied and result.retry

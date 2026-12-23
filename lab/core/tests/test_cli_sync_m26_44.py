"""M26-44: `--flavor` in any case, and two battlehoned processes changing the sync
state without losing each other's writes. The install and the site are
`test_cli_sync`'s; everything here is constructed."""

from __future__ import annotations

import json
import subprocess
import sys
import threading
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_cli_sync import (
    CODE,
    FOREVER,
    KEY,
    URL,
    Site,
    ingests,
    login,
    opt_in,
    root,  # noqa: F401  (autouse)
    run,
    runner,
    site,  # noqa: F401
    user_data,  # noqa: F401  (autouse)
)

from battlehoned import cli, companion, sync

_CHILD = """
import sys
from pathlib import Path
import platformdirs
platformdirs.user_data_path = lambda *a, **k: Path(sys.argv[1])
from battlehoned import sync

for number in range(int(sys.argv[3])):
    entry = sync.LogEntry(at=f"{sys.argv[2]}-{number}", host="constructed", outcome="sent")
    sync.update_state(lambda s: s.with_log(entry))
"""


@pytest.mark.parametrize("spelled", [FOREVER.upper(), FOREVER.title(), FOREVER])
def test_sync_takes_a_flavor_in_any_case_constructed(
    site: Site,  # noqa: F811
    spelled: str,
) -> None:
    login()
    opt_in("--on", "gear_talents")
    done = run("--flavor", spelled, "--yes", "--json")
    assert done.exit_code == 0, done.output
    assert len(ingests(site)) == 1


def test_sync_refuses_a_flavor_the_install_does_not_have_constructed(
    site: Site,  # noqa: F811
) -> None:
    login()
    opt_in("--on", "gear_talents")
    done = run("--flavor", "_nothing_", "--yes")
    assert done.exit_code != 0 and "no flavor folder" in done.output
    assert ingests(site) == []


def test_the_companion_takes_a_flavor_in_any_case_constructed(
    site: Site,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    login()
    opt_in("--on", "matches")
    assert run("--yes").exit_code == 0
    state = sync.read_state().model_copy(update={"shown": True})
    sync.save_state(state)
    seen: list[companion.Fingerprint] = []

    class Loop:
        def __init__(self, **parts: Any) -> None:
            self.watched = parts["watched"]

        def run(self) -> None:
            seen.append(self.watched())

    monkeypatch.setattr(companion, "Companion", Loop)
    done = cli_companion("--flavor", FOREVER.upper())
    assert done.exit_code == 0, done.output
    assert any(name == f"client:{FOREVER}" for name, _, _ in seen[0])


def cli_companion(*args: str) -> Any:
    return runner.invoke(cli.app, ["companion", *args])


def test_a_pause_waits_for_a_change_in_progress_and_neither_is_lost_constructed() -> None:
    inside, go = threading.Event(), threading.Event()

    def slow(state: sync.SyncState) -> sync.SyncState:
        inside.set()
        assert go.wait(10)
        return state.model_copy(update={"requests": True})

    first = threading.Thread(target=sync.update_state, args=(slow,))
    second = threading.Thread(
        target=sync.update_state,
        args=(lambda s: s.model_copy(update={"paused": True}),),
    )
    first.start()
    assert inside.wait(10)
    second.start()
    second.join(0.3)
    assert second.is_alive()  # it waits for the lock, it does not read the old state
    go.set()
    first.join(10)
    second.join(10)
    state = sync.read_state()
    assert state.paused and state.requests


def test_two_processes_changing_the_state_keep_every_change_constructed() -> None:
    where = str(platformdirs.user_data_path("battlehoned"))
    children = [
        subprocess.Popen([sys.executable, "-c", _CHILD, where, who, "40"]) for who in ("a", "b")
    ]
    assert [child.wait(120) for child in children] == [0, 0]
    assert len({entry.at for entry in sync.read_state().log}) == 80


def test_a_busy_state_is_left_unchanged_and_said_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(sync, "_STATE_LOCK_WAIT_S", 0.0)
    errors: list[BaseException] = []

    def other() -> None:
        try:
            sync.update_state(lambda s: s.model_copy(update={"paused": True}))
        except sync.SyncError as exc:
            errors.append(exc)

    def holding(state: sync.SyncState) -> sync.SyncState:
        thread = threading.Thread(target=other)
        thread.start()
        thread.join(10)
        return state

    sync.update_state(holding)
    assert len(errors) == 1 and "busy" in str(errors[0])
    assert not sync.read_state().paused


def test_the_state_lock_is_in_the_user_data_directory_constructed(
    root: Path,  # noqa: F811
) -> None:
    before = sorted(root.rglob("*"))
    sync.update_state(lambda s: s.model_copy(update={"paused": True}))
    assert sync.state_lock_path().parent == sync.state_path().parent
    assert sorted(root.rglob("*")) == before


@pytest.mark.parametrize("change", ["pause", "login"])
def test_a_change_made_while_a_packet_is_sent_is_kept_constructed(
    site: Site,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
    change: str,
) -> None:
    login()
    opt_in("--on", "gear_talents")
    real = sync.ingest

    def while_sending(*args: Any, **kwargs: Any) -> sync.IngestResult:
        got = real(*args, **kwargs)
        if change == "pause":
            assert run("pause").exit_code == 0
        else:
            token = sync.read_device()
            assert token is not None
            sync.save_device(sync.DeviceToken("wld_" + "ef" * 32, URL, token.created_at))
            sync.update_state(lambda s: s.without_sent(URL).model_copy(update={"shown": False}))
        return got

    monkeypatch.setattr(sync, "ingest", while_sending)
    done = run("--yes")
    assert done.exit_code == 0, done.output
    state = sync.read_state()
    assert state.log[-1].outcome == "sent"
    if change == "pause":
        assert state.paused and state.sent[URL]
    else:
        # The new login has been sent nothing and shown nothing.
        assert URL not in state.sent and not state.shown


def test_a_login_with_the_state_busy_keeps_no_new_token_constructed(
    site: Site,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert run("config", "--url", URL, "--key", KEY).exit_code == 0
    monkeypatch.setattr(sync, "_STATE_LOCK_WAIT_S", 0.0)
    with sync.state_locked():
        done = run("login", CODE)
    assert done.exit_code == 1
    assert "not logged in" in done.output
    assert sync.read_device() is None


@pytest.mark.parametrize("answer", ["taken", "refused"])
def test_a_state_busy_after_a_send_says_what_happened_constructed(
    site: Site,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
    answer: str,
) -> None:
    login()
    opt_in("--on", "gear_talents")
    if answer == "refused":
        site.refuse_packet = "match is malformed"
    monkeypatch.setattr(sync, "_STATE_LOCK_WAIT_S", 0.0)
    real = sync.ingest
    held = sync.state_locked()

    def then_busy(*args: Any, **kwargs: Any) -> sync.IngestResult:
        try:
            return real(*args, **kwargs)
        finally:
            held.__enter__()

    monkeypatch.setattr(sync, "ingest", then_busy)
    done = run("--yes", "--json")
    held.__exit__(None, None, None)
    assert done.exit_code == 1
    error = json.loads(done.stdout)
    if answer == "refused":
        assert error["kind"] == "SyncRejectedError" and "match is malformed" in error["message"]
    else:
        assert "sends it again" in error["message"]
        assert not sync.read_state().sent

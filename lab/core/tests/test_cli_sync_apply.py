"""`battlehoned sync apply` (M26-16): the plans queued on the site, applied here.

ADR-0050 decision 9 and its amendment of 2026-12-14 ("Pull plans"), as
ADR-0054 changes it: a plan applies without a question here (the button
pressed on the site is the yes), still through the write gate, and each
applied or refused plan is told to the site once, with its snapshot. The
install is the captured launch-client tree (`fixtures/macos-70888/`, build
70888) copied into `tmp_path` with its flavor folder named as its provenance
row says (`_forever_`), with the same character's later lab-addon record from
`fixtures/macos-71139/`, as `test_cli_proposal_apply.py` sets it up: the
character's real `bindings-cache.wtf`, `macros-cache.txt` and `AddOns.txt`.

The site is a **constructed** stand-in for the two RPC functions of the
plans migration (`plans_pending`, `plan_mark`), handed to the client through
`sync.urllib_send` in PostgREST's shapes; no test reaches a network (every
outgoing connection is refused) and every attempt to bind or listen on a
socket is refused and recorded, so a test that passes proves none was made.
The plans are constructed. The user data and config directories are
redirected under `tmp_path`, and the process table is a fake one. Nothing
here reads or writes a real install.
"""

from __future__ import annotations

import hashlib
import json
import shutil
import socket
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import platformdirs
import psutil
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from typer.testing import CliRunner

from battlehoned import cli, guard, httpsget, install, sync

FIXTURES = Path(__file__).resolve().parent / "fixtures"
CAPTURE = FIXTURES / "macos-70888"
RECORD_71139 = (
    FIXTURES
    / "macos-71139/forever/WTF/Account/LABACCOUNTA/1/Sandgraal-Rizzen/SavedVariables/WowLab.lua"
)
FLAVOR = "_forever_"  # the provenance row's flavor folder; tests may name it (L6)
ACCOUNT = "LABACCOUNTA"
CHARACTER = "Sandgraal-Rizzen"
SPEC = f"1/{CHARACTER}"
CHAR_DIR = f"WTF/Account/{ACCOUNT}/1/{CHARACTER}"
CHAR_BINDS = f"{CHAR_DIR}/bindings-cache.wtf"
CHAR_MACROS = f"{CHAR_DIR}/macros-cache.txt"
CHAR_ADDONS = f"{CHAR_DIR}/AddOns.txt"
CHAR_RECORD = f"{CHAR_DIR}/SavedVariables/WowLab.lua"
URL = "https://constructedsite.supabase.co"
KEY = "sb_publishable_" + "constructed" * 2  # constructed: no real key
CODE = "wli_" + "ab" * 32
TOKEN = "wld_" + "cd" * 32

BIND_CHANGES = [
    {"op": "bind", "key": "CTRL-F11", "command": "JUMP"},
    {"op": "unbind", "key": "ALT-I"},
]

runner = CliRunner()


class FakeProcess:
    """The `psutil.Process` surface `battlehoned.process` reads."""

    def __init__(self, pid: int, name: str, exe: str) -> None:
        self._pid, self._name, self._exe = pid, name, exe

    @property
    def pid(self) -> int:
        return self._pid

    def name(self) -> str:
        return self._name

    def exe(self) -> str:
        return self._exe

    def cmdline(self) -> list[str]:
        return [self._exe]

    def status(self) -> str:
        return "running"


def _use_table(monkeypatch: pytest.MonkeyPatch, *procs: FakeProcess) -> None:
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(procs))


def _stamp(delta: timedelta) -> str:
    return (datetime.now(UTC) + delta).isoformat()


def make_plan(kind: str, body: dict[str, Any], **over: Any) -> dict[str, Any]:
    """A plan as `plans_pending` returns it (constructed)."""
    return {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "kind": kind,
        "body": body,
        "created_at": _stamp(timedelta(minutes=-5)),
        "expires_at": _stamp(timedelta(hours=23)),
    } | over


PAGE_BUDGET = 196608  # the migration's page budget and body cap, 192 KiB


def page_of(plans: list[dict[str, Any]], after: str | None) -> dict[str, Any]:
    """One page of `plans_pending`, as the migration builds it: after the
    plan `after`, oldest first, bodies adding up to the budget (at least one)."""
    start = 0
    if after is not None:
        start = next(i for i, p in enumerate(plans) if p["id"] == after) + 1
    page: list[dict[str, Any]] = []
    used = 0
    for plan in plans[start:]:
        size = len(json.dumps(plan["body"], ensure_ascii=False).encode())
        if page and used + size > PAGE_BUDGET:
            return {"plans": page, "more": True}
        used += size
        page.append(plan)
    return {"plans": page, "more": False}


class Site:
    """A constructed stand-in for `plans_pending`, `plans_claim`,
    `plans_release` and `plan_mark` (M28-04: a plan is claimed by one device,
    and only that device marks it; a claimed plan is no longer listed)."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.plans: list[dict[str, Any]] = []
        self.marks: list[tuple[str, str]] = []
        self.snapshots: dict[str, str] = {}
        self.tokens = {TOKEN}
        self.marks_down = 0  # this many marks answer 503 first (constructed outage)
        self.claimed: dict[str, str] = {}  # plan id -> the token that claimed it
        self.claims: list[str] = []
        self.releases: list[str] = []

    @staticmethod
    def _error(status: int, code: str, message: str) -> httpsget.Reply:
        body = {"code": code, "details": None, "hint": None, "message": message}
        return httpsget.Reply(status, json.dumps(body).encode())

    def __call__(self, request: sync.RpcRequest) -> httpsget.Reply:
        body = json.loads(request.body)
        function = request.url.rsplit("/", 1)[1]
        self.requests.append({"function": function, "body": body})
        if request.headers.get("apikey") != KEY:
            return self._error(401, "PGRST301", "No suitable key or wrong key type")
        if function == "redeem_invite":
            return httpsget.Reply(200, json.dumps(TOKEN).encode())
        if body.get("device_token") not in self.tokens:
            return self._error(403, "28000", "invalid device token")
        if function == "plans_pending":
            listed = [p for p in self.plans if p["id"] not in self.claimed]
            return httpsget.Reply(200, json.dumps(page_of(listed, body.get("after_id"))).encode())
        if function == "plans_claim":
            self.claims.append(body["plan_id"])
            found = [p for p in self.plans if p["id"] == body["plan_id"]]
            if not found or body["plan_id"] in self.claimed:
                return httpsget.Reply(200, b"null")
            self.claimed[body["plan_id"]] = body["device_token"]
            return httpsget.Reply(200, json.dumps(found[0]).encode())
        if function == "plans_release":
            self.releases.append(body["plan_id"])
            mine = self.claimed.get(body["plan_id"]) == body["device_token"]
            if mine:
                del self.claimed[body["plan_id"]]
            return httpsget.Reply(200, json.dumps(mine).encode())
        if function == "plan_mark":
            if self.marks_down:
                self.marks_down -= 1
                return httpsget.Reply(503, b"{}")
            ids = {p["id"] for p in self.plans}
            if body["plan_id"] not in ids:
                return self._error(404, "P0002", "no such plan")
            if self.claimed.get(body["plan_id"]) != body["device_token"]:
                return self._error(400, "22023", "plan is not claimed by this device")
            del self.claimed[body["plan_id"]]
            self.marks.append((body["plan_id"], body["outcome"]))
            if "snapshot_id" in body:
                self.snapshots[body["plan_id"]] = body["snapshot_id"]
            self.plans = [p for p in self.plans if p["id"] != body["plan_id"]]
            return httpsget.Reply(200, json.dumps(body["outcome"]).encode())
        return self._error(404, "PGRST202", "Could not find the function")


@pytest.fixture(autouse=True)
def no_listening(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """Every bind or listen on a socket is refused and recorded (constructed)."""
    tried: list[str] = []

    def refuse(what: str) -> Any:
        def call(*args: object, **kwargs: object) -> None:
            tried.append(what)
            raise AssertionError(f"a test tried to {what} a socket")

        return call

    monkeypatch.setattr(socket.socket, "bind", refuse("bind"))
    monkeypatch.setattr(socket.socket, "listen", refuse("listen"))
    monkeypatch.setattr(socket, "create_server", refuse("create a server on"))
    return tried


@pytest.fixture(autouse=True)
def user_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    redirected = tmp_path / "userdata" / "battlehoned"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: redirected)
    monkeypatch.setattr(
        platformdirs, "user_config_path", lambda *a, **k: tmp_path / "userconfig" / "battlehoned"
    )
    monkeypatch.delenv(sync.ENV_URL, raising=False)
    monkeypatch.delenv(sync.ENV_KEY, raising=False)
    return redirected


@pytest.fixture(autouse=True)
def idle(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    _use_table(monkeypatch, FakeProcess(101, "python3", str(tmp_path / "elsewhere" / "python3")))


@pytest.fixture(autouse=True)
def flavor(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    shutil.copytree(CAPTURE / "forever", root / FLAVOR)
    shutil.copy2(RECORD_71139, root / FLAVOR / CHAR_RECORD)
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    monkeypatch.delenv(install.ENV_FLAVOR, raising=False)
    monkeypatch.chdir(tmp_path)
    return root / FLAVOR


@pytest.fixture
def site(monkeypatch: pytest.MonkeyPatch) -> Site:
    fake = Site()
    monkeypatch.setattr(sync, "urllib_send", fake)
    done = run("sync", "config", "--url", URL, "--key", KEY)
    assert done.exit_code == 0, done.output
    done = run("sync", "login", CODE)
    assert done.exit_code == 0, done.output
    fake.requests.clear()
    return fake


def run(*args: str, input: str | None = None) -> Any:
    return runner.invoke(cli.app, list(args), input=input, terminal_width=10_000)


def tree(path: Path) -> dict[str, str]:
    return {
        p.relative_to(path).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(path.rglob("*"))
        if p.is_file()
    }


def proposal_plan(**over: Any) -> dict[str, Any]:
    body = over.pop("body", {"character": SPEC, "changes": BIND_CHANGES})
    return make_plan("proposal", body, **over)


# ─── the acceptance criteria ─────────────────────────────────────────────────


def test_it_applies_unasked_through_guard_marks_it_with_its_snapshot_and_undo_reverses_it(
    site: Site, flavor: Path, no_listening: list[str]
) -> None:
    before = tree(flavor)
    binds_before = (flavor / CHAR_BINDS).read_bytes()
    plan = proposal_plan()
    site.plans = [plan]
    # No input at all: nothing is asked (ADR-0054), and CliRunner's input is
    # no terminal, as for the companion started at login.
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    # The whole change is shown, by the same rendering as `binds coach --apply`.
    assert "Plan 1 of 1, queued on constructedsite.supabase.co" in done.stdout
    assert "2 key binding changes for 1/Sandgraal-Rizzen" in done.stdout
    assert "CTRL-F11: no line in this file -> JUMP" in done.stdout
    assert "ALT-I: ITEMTREE_OPEN -> NONE" in done.stdout
    assert f"replace  {CHAR_BINDS}" in done.stdout
    assert "yes, as you asked on the site." in done.stderr
    assert "[y/N]" not in done.stderr
    after = (flavor / CHAR_BINDS).read_bytes()
    assert after == binds_before.replace(
        b"bind ALT-I ITEMTREE_OPEN\r\n", b"bind ALT-I NONE\r\n"
    ) + (b"bind CTRL-F11 JUMP\r\n")
    (record,) = guard.history()
    assert record.label == f"sync apply --proposal {SPEC}"
    assert record.snapshot_id
    assert site.marks == [(plan["id"], "applied")]
    # The site hears the snapshot taken first, so it can offer undo.
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert f"Applied. A snapshot ({record.snapshot_id}) was taken first" in done.stdout
    assert "Plans: 1 applied, 0 refused, 0 left waiting." in done.stdout
    assert [r["function"] for r in site.requests] == ["plans_pending", "plans_claim", "plan_mark"]
    assert no_listening == []
    undone = run("undo", "--yes")
    assert undone.exit_code == 0, (undone.stdout, undone.stderr)
    assert tree(flavor) == before


def test_a_no_typed_at_the_terminal_is_not_asked_for(site: Site, flavor: Path) -> None:
    """Whatever is on the input, no question reads it: the plan applies."""
    plan = proposal_plan()
    site.plans = [plan]
    done = run("sync", "apply", input="n\n")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == [(plan["id"], "applied")]
    assert len(guard.history()) == 1


def test_yes_is_not_an_option_for_plans(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    site.plans = [proposal_plan()]
    for flag in ("--yes", "-y"):
        done = run("sync", "apply", flag)
        assert done.exit_code == 2, (done.stdout, done.stderr)
    assert tree(flavor) == before
    assert site.requests == []


def test_constructed_expired_plan_is_refused_unasked(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    site.plans = [
        proposal_plan(
            created_at=(gone := datetime.now(UTC) - timedelta(hours=25)).isoformat(),
            expires_at=(gone + timedelta(hours=24)).isoformat(),
        )
    ]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "refused, because it expired at" in done.stdout
    assert "Write 1 file?" not in done.stderr
    assert tree(flavor) == before
    assert guard.history() == ()
    # The site marks it expired itself; the device never says it was applied.
    assert site.marks == []


def test_while_the_client_runs_nothing_is_fetched_and_the_plan_waits(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = tree(flavor)
    plan = proposal_plan()
    site.plans = [plan]
    exe = flavor / "World of Warcraft Classic.app" / "Contents" / "MacOS" / "World of Warcraft"
    _use_table(monkeypatch, FakeProcess(7300, "World of Warcraft", str(exe)))
    done = run("sync", "apply")
    assert done.exit_code == 3, (done.stdout, done.stderr)
    assert "the game is running" in done.stderr
    assert "plans wait on the site" in done.stderr
    assert site.requests == []
    assert tree(flavor) == before
    # Closed again, the same plan applies.
    _use_table(monkeypatch)
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == [(plan["id"], "applied")]


def test_pause_holds_plans_and_fetches_nothing(site: Site, flavor: Path) -> None:
    before = tree(flavor)
    plan = proposal_plan()
    site.plans = [plan]
    assert run("sync", "pause").exit_code == 0
    site.requests.clear()
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "Paused: plans wait on the site." in done.stdout
    assert site.requests == []
    assert tree(flavor) == before
    assert run("sync", "resume").exit_code == 0
    done = run("sync", "apply")
    assert site.marks == [(plan["id"], "applied")], (done.stdout, done.stderr)


@pytest.mark.parametrize(
    ("label", "plan"),
    [
        (
            "constructed-bidi-addon",
            make_plan("addons", {"character": SPEC, "addon": "Evil\u202eKcah", "state": "enabled"}),
        ),
        (
            "constructed-escape-in-key",
            proposal_plan(
                body={"character": SPEC, "changes": [{"op": "unbind", "key": "\x1b[2J"}]}
            ),
        ),
        (
            "constructed-extra-field",
            proposal_plan(
                body={"character": SPEC, "changes": BIND_CHANGES, "files": {"x": "AAAA"}}
            ),
        ),
        ("constructed-no-zone", proposal_plan(expires_at="2099-01-01T00:00:00")),
    ],
    ids=lambda v: v if isinstance(v, str) else "",
)
def test_constructed_malformed_plan_is_refused_reported_and_never_echoed(
    site: Site, flavor: Path, label: str, plan: dict[str, Any]
) -> None:
    before = tree(flavor)
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "Plan 1 of 1: refused, because" in done.stdout
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "refused")]
    for raw in ("\u202e", "\x1b", "Kcah", "AAAA"):
        assert raw not in done.stdout and raw not in done.stderr


def test_addons_plan_goes_through_addons_enable(site: Site, flavor: Path) -> None:
    text = (flavor / CHAR_ADDONS).read_bytes()
    assert b"Necrosis: disabled" in text
    plan = make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "turn on the addon Necrosis for 1/Sandgraal-Rizzen" in done.stdout
    assert b"Necrosis: enabled" in (flavor / CHAR_ADDONS).read_bytes()
    (record,) = guard.history()
    assert record.label == f"addons enable Necrosis {SPEC}"
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}
    assert run("undo", "--yes").exit_code == 0
    assert (flavor / CHAR_ADDONS).read_bytes() == text


def test_profile_plan_goes_through_profile_apply(site: Site, flavor: Path) -> None:
    saved = run("profile", "save", "keys", "--preset", "bindings")
    assert saved.exit_code == 0, (saved.stdout, saved.stderr)
    binds = flavor / CHAR_BINDS
    original = binds.read_bytes()
    binds.write_bytes(original + b"bind CTRL-F12 JUMP\r\n")  # a change made since (constructed)
    plan = make_plan("profile", {"profile": "keys"})
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "put back the saved profile keys" in done.stdout
    assert binds.read_bytes() == original
    assert site.marks == [(plan["id"], "applied")]


def test_a_plan_already_in_place_is_marked_applied_without_a_snapshot(
    site: Site, flavor: Path
) -> None:
    plan = make_plan("addons", {"character": SPEC, "addon": "DBM-Core", "state": "enabled"})
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "already enabled" in done.stdout
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {}


def _refused_plan() -> dict[str, Any]:
    """A plan the local check refuses (constructed: no such command)."""
    return proposal_plan(
        body={
            "character": SPEC,
            "changes": [{"op": "bind", "key": "CTRL-F11", "command": "NOT_A_COMMAND"}],
        }
    )


def test_a_plan_the_local_check_refuses_writes_nothing_and_is_reported_refused(
    site: Site, flavor: Path
) -> None:
    before = tree(flavor)
    plan = _refused_plan()
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "The proposal was refused" in done.stdout
    assert tree(flavor) == before
    assert site.marks == [(plan["id"], "refused")]
    assert "Plans: 0 applied, 1 refused, 0 left waiting." in done.stdout


def test_a_failed_plan_is_reported_once_and_never_tried_again(site: Site, flavor: Path) -> None:
    """The site cannot be reached for the mark: the plan stays pending there,
    and the next fetch tells it again without running it again."""
    plan = _refused_plan()
    site.plans = [plan]
    site.marks_down = 1
    first = run("sync", "apply")
    assert first.exit_code == 0, (first.stdout, first.stderr)
    assert "The site was not told the plan was refused" in first.stderr
    assert site.marks == []
    second = run("sync", "apply")
    assert second.exit_code == 0, (second.stdout, second.stderr)
    assert "The proposal was refused" not in second.stdout
    assert "Plan 1 of 1, queued" not in second.stdout
    assert site.marks == [(plan["id"], "refused")]
    third = run("sync", "apply")
    assert "No plans are waiting" in third.stdout
    assert site.marks == [(plan["id"], "refused")]


def test_an_applied_plan_is_never_applied_twice(site: Site, flavor: Path) -> None:
    plan = make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})
    site.plans = [plan]
    site.marks_down = 1
    first = run("sync", "apply")
    assert first.exit_code == 0, (first.stdout, first.stderr)
    (record,) = guard.history()
    assert site.marks == []
    # Undone by hand before the site heard of it: a second fetch must not
    # turn it on again.
    assert run("undo", "--yes").exit_code == 0
    second = run("sync", "apply")
    assert second.exit_code == 0, (second.stdout, second.stderr)
    assert b"Necrosis: disabled" in (flavor / CHAR_ADDONS).read_bytes()
    assert site.marks == [(plan["id"], "applied")]
    assert site.snapshots == {plan["id"]: record.snapshot_id}


def test_a_revoked_token_fetches_nothing(site: Site, flavor: Path) -> None:
    site.tokens.clear()
    site.plans = [proposal_plan()]
    done = run("sync", "apply")
    assert done.exit_code != 0
    assert "device token" in done.stderr
    assert guard.history() == ()


def test_not_logged_in_fetches_nothing(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert run("sync", "logout").exit_code == 0
    done = run("sync", "apply")
    assert done.exit_code != 0
    assert "not logged in" in done.stderr
    assert site.requests == []
    assert guard.history() == ()


def test_no_plans(site: Site, flavor: Path) -> None:
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "No plans are waiting on constructedsite.supabase.co." in done.stdout


def test_refused_when_it_cannot_tell_whether_the_client_runs(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def unreadable(*args: object, **kwargs: object) -> Any:
        raise psutil.AccessDenied()  # constructed: the process table cannot be read

    monkeypatch.setattr(psutil, "process_iter", unreadable)
    monkeypatch.setattr(cli, "_client_running", lambda inst, chosen: None)
    before = tree(flavor)
    site.plans = [proposal_plan()]
    done = run("sync", "apply")
    assert done.exit_code == 3, (done.stdout, done.stderr)
    assert "could not tell whether the game is running" in done.stderr
    assert site.requests == []
    assert tree(flavor) == before


def test_a_write_that_rolled_back_is_reported_refused(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    addons = flavor / CHAR_ADDONS
    plan = make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})
    site.plans = [plan]

    def yes_after_a_change(question: str) -> None:
        addons.write_bytes(addons.read_bytes() + b"Other: enabled\n")  # constructed race

    monkeypatch.setattr(cli, "_plan_yes", yes_after_a_change)
    done = run("sync", "apply")
    (record,) = guard.history()
    assert record.state != "committed"
    assert site.marks == [(plan["id"], "refused")], (done.stdout, done.stderr)
    assert "1 refused" in done.stdout


def test_a_plan_whose_write_meets_a_client_just_started_waits(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The game starts between the check and the write: the write gate
    refuses, and the plan waits for the game to close (constructed)."""
    plan = make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})
    site.plans = [plan]
    exe = flavor / "World of Warcraft Classic.app" / "Contents" / "MacOS" / "World of Warcraft"

    def the_game_starts(question: str) -> None:
        _use_table(monkeypatch, FakeProcess(7300, "World of Warcraft", str(exe)))

    monkeypatch.setattr(cli, "_plan_yes", the_game_starts)
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == []
    assert site.releases == [plan["id"]]  # given back, for any computer
    assert "1 left waiting" in done.stdout
    assert b"Necrosis: disabled" in (flavor / CHAR_ADDONS).read_bytes()
    # Closed again, it applies.
    monkeypatch.setattr(cli, "_plan_yes", lambda question: None)
    _use_table(monkeypatch)
    done = run("sync", "apply")
    assert site.marks == [(plan["id"], "applied")], (done.stdout, done.stderr)


def _queued_ahead() -> dict[str, Any]:
    """A plan queued two hours ahead of this run's own clock, read when the
    test runs (never at collection, which can be long before), so it stays
    far past `syncplan.SKEW` however slow the suite is (constructed)."""
    ahead = datetime.now(UTC) + timedelta(hours=2)
    return proposal_plan(
        created_at=ahead.isoformat(), expires_at=(ahead + timedelta(hours=1)).isoformat()
    )


@pytest.mark.parametrize(
    ("label", "make", "said"),
    [
        (
            "constructed-raw-bytes",
            lambda: make_plan("file", {"path": "WTF/Config.wtf", "bytes": "AAAA"}),
            "a newer battlehoned may",
        ),
        ("constructed-version-2", lambda: proposal_plan(schema_version=2), "update battlehoned"),
        ("constructed-clock-behind", _queued_ahead, "clock may be wrong"),
    ],
    ids=lambda v: v if isinstance(v, str) else "",
)
def test_constructed_refusals_of_this_computer_leave_the_plan_waiting(
    site: Site, flavor: Path, label: str, make: Callable[[], dict[str, Any]], said: str
) -> None:
    """A plan refused for this computer's clock or battlehoned version is left
    waiting, and never applied."""
    before = tree(flavor)
    site.plans = [make()]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert said in done.stdout
    assert "left waiting on the site" in done.stdout
    assert site.marks == []
    assert tree(flavor) == before
    assert "AAAA" not in done.stdout


def test_an_unknown_flavor_fetches_nothing(site: Site, flavor: Path) -> None:
    site.plans = [proposal_plan()]
    done = run("sync", "apply", "--flavor", "_nosuch_")
    assert done.exit_code == 2, (done.stdout, done.stderr)
    assert site.requests == []


@pytest.mark.parametrize("kind", ["proposal", "addons"])
def test_a_plan_that_expires_just_before_its_write_writes_nothing(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch, kind: str
) -> None:
    """The plan's end passes after it was fetched and before its write:
    nothing is written and the plan is not marked (the site marks it
    expired itself)."""
    from battlehoned import syncplan

    plan = (
        proposal_plan()
        if kind == "proposal"
        else make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})
    )
    site.plans = [plan]
    before = tree(flavor)
    over = {"now": False}
    real_expired = syncplan.expired

    def expired(p: Any, now: Any = None) -> bool:
        return True if over["now"] else real_expired(p, now)

    def too_late(question: str) -> None:
        over["now"] = True  # the clock passes the plan's end just before the write

    monkeypatch.setattr(syncplan, "expired", expired)
    monkeypatch.setattr(cli, "_plan_yes", too_late)
    done = run("sync", "apply")
    assert "expired just before it was written" in done.stderr, (done.stdout, done.stderr)
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == []
    assert "1 left waiting" in done.stdout


# ─── one plan, one computer (M28-04 review) ──────────────────────────────────


def test_a_plan_another_computer_claimed_is_not_applied_here(site: Site, flavor: Path) -> None:
    """Two computers of one player: the one that claims a plan first applies
    it; this one skips it, writes nothing and marks nothing."""
    before = tree(flavor)
    plan = _addons_plan_for_claims()
    site.plans = [plan]
    site.claimed[plan["id"]] = "wld_" + "ef" * 32  # constructed: the other computer's token
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == []


def test_the_site_hands_the_plan_to_one_claim_only(site: Site, flavor: Path) -> None:
    """The body applied is the one the claim returned: listed, then claimed
    by another computer before this one asks, it is not applied here."""
    plan = _addons_plan_for_claims()
    site.plans = [plan]
    original = Site.__call__

    def claimed_elsewhere_first(self: Site, request: Any) -> Any:
        if request.url.endswith("/plans_claim"):
            self.claimed.setdefault(plan["id"], "wld_" + "ef" * 32)
        return original(self, request)

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(Site, "__call__", claimed_elsewhere_first)
        done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert guard.history() == ()
    assert site.marks == []


def test_a_second_battlehoned_on_this_computer_takes_no_plan(site: Site, flavor: Path) -> None:
    """While another process holds this computer's plans lock (the companion,
    say), `sync apply` fetches nothing."""
    plan = _addons_plan_for_claims()
    site.plans = [plan]
    with sync.plans_lock() as held:
        assert held
        done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "is applying plans now; nothing was fetched" in done.stdout
    assert site.requests == []
    done = run("sync", "apply")
    assert site.marks == [(plan["id"], "applied")], (done.stdout, done.stderr)


def test_a_logout_during_a_batch_stops_it(
    site: Site, flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    first, second = _addons_plan_for_claims(), proposal_plan()
    site.plans = [first, second]

    def logged_out_meanwhile(question: str) -> None:
        sync.clear_device()

    monkeypatch.setattr(cli, "_plan_yes", logged_out_meanwhile)
    done = run("sync", "apply")
    assert done.exit_code != 0
    assert "logged out while plans were applied" in done.stderr
    (record,) = guard.history()  # the first plan only
    assert record.label.startswith("addons enable")
    assert second["id"] not in site.claimed


def _addons_plan_for_claims() -> dict[str, Any]:
    return make_plan("addons", {"character": SPEC, "addon": "Necrosis", "state": "enabled"})


# ─── a redaction placeholder never reaches a file (M28-04 review) ────────────


@pytest.mark.parametrize(
    ("label", "plan"),
    [
        (
            "constructed-macro-body",
            proposal_plan(
                body={
                    "character": SPEC,
                    "changes": [
                        {
                            "op": "macro add",
                            "scope": "character",
                            "name": "Whisper",
                            "body": "/w <BATTLETAG> inc",
                        }
                    ],
                }
            ),
        ),
        (
            "constructed-macro-name",
            proposal_plan(
                body={
                    "character": SPEC,
                    "changes": [
                        {"op": "macro add", "scope": "account", "name": "<ACCOUNT>", "body": "/y"}
                    ],
                }
            ),
        ),
        (
            "constructed-note",
            make_plan("note", {"character": SPEC, "text": "Mail <EMAIL> after the match."}),
        ),
    ],
    ids=lambda v: v if isinstance(v, str) else "",
)
def test_constructed_a_plan_holding_a_redaction_placeholder_is_refused_once(
    site: Site, flavor: Path, label: str, plan: dict[str, Any]
) -> None:
    """A synced report shows `<ACCOUNT>`, `<EMAIL>`... in place of private
    details; a site edit built from one must not write the placeholder into
    the player's files, now that plans apply unasked."""
    before = tree(flavor)
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert "this text holds a placeholder the site shows instead of a private detail" in (
        done.stdout
    )
    assert tree(flavor) == before
    assert guard.history() == ()
    assert site.marks == [(plan["id"], "refused")]
    again = run("sync", "apply")
    assert "No plans are waiting" in again.stdout
    assert site.marks == [(plan["id"], "refused")]
    shown = run("char", "note", "show", "--character", SPEC)
    assert "<EMAIL>" not in shown.stdout


def test_text_with_angle_brackets_but_no_placeholder_is_applied(site: Site, flavor: Path) -> None:
    plan = make_plan("note", {"character": SPEC, "text": "Kite <them> to the <FLAG>."})
    site.plans = [plan]
    done = run("sync", "apply")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert site.marks == [(plan["id"], "applied")]
    shown = run("char", "note", "show", "--character", SPEC)
    assert shown.stdout == "Kite <them> to the <FLAG>.\n"

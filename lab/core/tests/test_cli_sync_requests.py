"""Read requests in `battlehoned sync` (M27-23): off by default, allowlisted, cleaned.

ADR-0050 decision 6 and the owner's approval of 2026-12-14. The install is
the captured launch-client tree (`fixtures/macos-70888/`, build 70888) copied
into `tmp_path` with its flavor folder named as its provenance row says
(`_forever_`) and the same character's later lab-addon record from
`fixtures/macos-71139/`, as `test_cli_sync_apply.py` sets it up. Added to it,
each labelled **constructed**:

- a second account folder, `LABACCOUNTB`, with one character, opted into
  nothing: a request must never answer for it;
- a SavedVariables file in the opted-in account holding an email address,
  a BattleTag, a GUID and a home folder's path, so the cleaning is seen to
  work on every read that can show it.

The site is a constructed stand-in for `requests_pending` and
`request_answer`, handed to the client through `sync.urllib_send`; every
outgoing connection is refused (`test_bnet.no_network`), so a test that
passes proves no read made one. Each read runs in this process
(`_run_request` replaced by a `CliRunner` call in the run folder), with the
user data and config directories redirected under `tmp_path` and a fake
process table. Nothing here reads or writes a real install.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import platformdirs
import psutil
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every connection refused)
from typer.testing import CliRunner

from battlehoned import cli, httpsget, install, redact, sync
from battlehoned.cli import _cmd_sync

FIXTURES = Path(__file__).resolve().parent / "fixtures"
CAPTURE = FIXTURES / "macos-70888"
RECORD_71139 = (
    FIXTURES
    / "macos-71139/forever/WTF/Account/LABACCOUNTA/1/Sandgraal-Rizzen/SavedVariables/WowLab.lua"
)
FLAVOR = "_forever_"  # the provenance row's flavor folder; tests may name it (L6)
ACCOUNT = "LABACCOUNTA"
OTHER_ACCOUNT = "LABACCOUNTB"  # constructed
CHARACTER = "1/Sandgraal-Rizzen"
OTHER_CHARACTER = "1/Constructedother-Rizzen"  # constructed, in OTHER_ACCOUNT
URL = "https://constructedsite.supabase.co"
KEY = "sb_publishable_" + "constructed" * 2  # constructed: no real key
CODE = "wli_" + "ab" * 32
TOKEN = "wld_" + "cd" * 32
SHARE = "!WA:2!" + "A" * 40  # constructed

# Constructed identifiers planted in a SavedVariables file of the opted-in account.
EMAIL = "constructed.player@example.com"
BATTLETAG = "Constructedtag#4242"
GUID = "Player-4242-0ABCDEF0"
HOME_PATH = "/Users/constructedlogin/Documents/notes.txt"
PLANTED = (
    "ConstructedIdsDB = {\n"
    f'\t["mail"] = "{EMAIL}",\n'
    f'\t["tag"] = "{BATTLETAG}",\n'
    f'\t["{GUID}"] = true,\n'
    f'\t["file"] = "{HOME_PATH}",\n'
    "}\n"
)

# Constructed: other players, in the crew book, the tooltip records and Spy's
# file of the opted-in account. No read may ever send them (ADR-0036).
CREW_MATE = "Constructedcrewmate-Rizzen"
CREW_NOTE = "constructed crew note"
DESK_MATE = "Constructeddeskmate-Rizzen"
SPY_FOE = "Constructedspyfoe-Rizzen"
CREW_LUA = (
    "WowLabDB = {\n"
    '\t["schema"] = 4,\n'
    "}\n"
    "WowLabCrewDB = {\n"
    '\t["schema"] = 4,\n'
    '\t["players"] = {\n'
    f'\t\t["{CREW_MATE}"] = {{ ["note"] = "{CREW_NOTE}", ["rating"] = 1 }},\n'
    "\t},\n"
    "}\n"
    "WowLabDeskDB = {\n"
    f'\t["players"] = {{ ["{DESK_MATE}"] = "2-1" }},\n'
    "}\n"
)
SPY_LUA = f'SpyDB = {{\n\t["kosData"] = {{ ["{SPY_FOE}"] = true }},\n}}\n'
CREW_VALUES = (CREW_MATE, CREW_NOTE, DESK_MATE, SPY_FOE)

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


def make_request(command: str, args: dict[str, Any], **over: Any) -> dict[str, Any]:
    """A request as `requests_pending` returns it (constructed)."""
    now = datetime.now(UTC)
    return {
        "id": str(uuid.uuid4()),
        "schema_version": 1,
        "command": command,
        "args": args,
        "created_at": (now - timedelta(minutes=5)).isoformat(),
        "expires_at": (now + timedelta(hours=23)).isoformat(),
    } | over


class Site:
    """A constructed stand-in for `requests_pending` and `request_answer`,
    and for the report and packet functions a sync calls."""

    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.requests: list[dict[str, Any]] = []
        self.answers: dict[str, dict[str, Any]] = {}

    @staticmethod
    def _error(status: int, code: str, message: str) -> httpsget.Reply:
        body = {"code": code, "details": None, "hint": None, "message": message}
        return httpsget.Reply(status, json.dumps(body).encode())

    def __call__(self, request: sync.RpcRequest) -> httpsget.Reply:
        body = json.loads(request.body)
        function = request.url.rsplit("/", 1)[1]
        self.calls.append({"function": function, "body": body})
        if function == "redeem_invite":
            return httpsget.Reply(200, json.dumps(TOKEN).encode())
        if body.get("device_token") != TOKEN:
            return self._error(403, "28000", "invalid device token")
        if function == "requests_pending":
            page = {"requests": self.requests, "more": False}
            return httpsget.Reply(200, json.dumps(page).encode())
        if function == "request_answer":
            ids = {r["id"] for r in self.requests}
            if body["request_id"] not in ids:
                return self._error(404, "P0002", "no such request")
            self.answers[body["request_id"]] = body
            self.requests = [r for r in self.requests if r["id"] != body["request_id"]]
            return httpsget.Reply(200, json.dumps(body["outcome"]).encode())
        return self._error(404, "PGRST202", "Could not find the function")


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
    proc = FakeProcess(101, "python3", str(tmp_path / "elsewhere" / "python3"))
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter([proc]))


@pytest.fixture(autouse=True)
def root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    shutil.copytree(CAPTURE / "forever", root / FLAVOR)
    accounts = root / FLAVOR / "WTF" / "Account"
    shutil.copy2(RECORD_71139, accounts / ACCOUNT / CHARACTER / "SavedVariables" / "WowLab.lua")
    # Constructed: the identifiers a read must never send.
    (accounts / ACCOUNT / "SavedVariables" / "ConstructedIds.lua").write_text(
        PLANTED, encoding="utf-8"
    )
    saved = accounts / ACCOUNT / "SavedVariables"
    (saved / "WowLab.lua").write_text(CREW_LUA, encoding="utf-8")
    (saved / "Spy.lua").write_text(SPY_LUA, encoding="utf-8")
    # Constructed: another account, opted into nothing.
    other = accounts / OTHER_ACCOUNT
    shutil.copytree(accounts / ACCOUNT / CHARACTER, other / OTHER_CHARACTER)
    shutil.copytree(accounts / ACCOUNT / "SavedVariables", other / "SavedVariables")
    shutil.copy2(accounts / ACCOUNT / "bindings-cache.wtf", other / "bindings-cache.wtf")
    (other / "SavedVariables" / "OnlyOther.lua").write_text("OnlyOtherDB = {}\n", encoding="utf-8")
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    monkeypatch.delenv(install.ENV_FLAVOR, raising=False)
    monkeypatch.chdir(tmp_path)
    return root


def run(*args: str, input: str | None = None) -> Any:
    return runner.invoke(cli.app, list(args), input=input, terminal_width=10_000)


def in_process(argv: list[str], cwd: Path) -> tuple[int, str]:
    """`_run_request`'s stand-in: the read run in this process, in the run
    folder, so the refused sockets and the redirected folders hold for it."""
    assert "--fetch" not in argv
    here = Path.cwd()
    os.chdir(cwd)
    try:
        done = runner.invoke(cli.app, argv, terminal_width=10_000)
    finally:
        os.chdir(here)
    return done.exit_code, done.stdout


@pytest.fixture
def site(monkeypatch: pytest.MonkeyPatch) -> Site:
    fake = Site()
    monkeypatch.setattr(sync, "urllib_send", fake)
    assert run("sync", "config", "--url", URL, "--key", KEY).exit_code == 0
    assert run("sync", "login", CODE).exit_code == 0
    fake.calls.clear()
    return fake


@pytest.fixture
def ran(monkeypatch: pytest.MonkeyPatch) -> list[list[str]]:
    """Every read run, by argv; each runs in this process."""
    seen: list[list[str]] = []

    def record(argv: list[str], cwd: Path) -> tuple[int, str]:
        seen.append(argv)
        return in_process(argv, cwd)

    monkeypatch.setattr(_cmd_sync, "_run_request", record)
    # A sync's own reports are another ticket's: none is built here.
    monkeypatch.setattr(_cmd_sync, "_sync_items", lambda *a, **k: ([], []))
    return seen


def opt_in(*scopes: str, character: str = CHARACTER, account: str = ACCOUNT) -> None:
    state = sync.read_state()
    row = sync.CharacterScopes(
        flavor=FLAVOR, account=account, character=character, scopes=list(scopes), set_at="x"
    )
    sync.save_state(state.with_scopes(row).model_copy(update={"shown": True}))


def tree_of(path: Path) -> dict[str, str]:
    return {
        str(p.relative_to(path)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(path.rglob("*"))
        if p.is_file()
    }


def answer(site: Site, command: str, args: dict[str, Any]) -> dict[str, Any]:
    """Queue one request, sync, and return what the site was sent for it."""
    request = make_request(command, args)
    site.requests = [request]
    done = run("sync", "--json")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    return site.answers[request["id"]]


# ─── off by default ──────────────────────────────────────────────────────────


def test_requests_are_off_by_default_and_nothing_is_fetched(
    site: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    site.requests = [make_request("snap show", {"id": "latest"})]
    done = run("sync", "--json")
    assert done.exit_code == 0, (done.stdout, done.stderr)
    assert json.loads(done.stdout)["requests"] == []
    assert "requests_pending" not in [c["function"] for c in site.calls]
    assert ran == []
    assert sync.read_state().requests is False


def test_on_and_off_are_set_here_and_say_so() -> None:
    shown = json.loads(run("sync", "requests", "--json").stdout)
    assert shown == {"enabled": False, "changed": False}
    on = run("sync", "requests", "on")
    assert on.exit_code == 0 and "Read requests are on" in on.stdout
    assert sync.read_state().requests is True
    assert json.loads(run("sync", "requests", "on", "--json").stdout)["changed"] is False
    off = json.loads(run("sync", "requests", "off", "--json").stdout)
    assert off == {"enabled": False, "changed": True}
    assert run("sync", "requests", "maybe").exit_code == 2


def test_a_paused_sync_answers_nothing(site: Site, ran: list[list[str]]) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    run("sync", "pause")
    site.requests = [make_request("snap show", {"id": "latest"})]
    assert run("sync", "--json").exit_code == 0
    assert "requests_pending" not in [c["function"] for c in site.calls]
    assert ran == []


def test_a_dry_run_answers_nothing(site: Site, ran: list[list[str]]) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    site.requests = [make_request("snap show", {"id": "latest"})]
    assert run("sync", "--dry-run", "--json").exit_code == 0
    assert site.calls == [] and ran == []


# ─── every allowlisted read: no identifier, no write, no network ─────────────

READS: list[tuple[str, dict[str, Any]]] = [
    ("tree", {"flavor": None, "path": None, "explain": False}),
    ("tree", {"flavor": FLAVOR, "path": "WTF/Account", "explain": True}),
    ("explain", {"flavor": None, "path": f"WTF/Account/{ACCOUNT}/SavedVariables/WowLab.lua"}),
    ("sv dump", {"flavor": None, "character": None, "file": "ConstructedIds", "path": None}),
    ("sv dump", {"flavor": None, "character": CHARACTER, "file": "GodMacro", "path": None}),
    ("sv dump", {"flavor": None, "character": None, "file": "WowLab", "path": None}),
    ("cvar list", {"flavor": None, "scope": "global", "character": None}),
    ("cvar list", {"flavor": None, "scope": "account", "character": None}),
    ("binds list", {"flavor": None, "character": None}),
    ("binds list", {"flavor": None, "character": CHARACTER}),
    ("macros list", {"flavor": None, "character": None}),
    ("macros list", {"flavor": None, "character": CHARACTER}),
    ("lookup", {"flavor": None, "text": "Linen", "kind": None, "limit": 5}),
    ("share show", {"text": SHARE}),
    ("share diff", {"flavor": None, "texts": [SHARE, SHARE + "B"], "config": False}),
    ("share diff", {"flavor": None, "texts": [SHARE], "config": True}),
    ("talents decode", {"text": "C4QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}),
    ("snap show", {"id": "latest"}),
    ("snap diff", {"a": "latest-user", "b": "latest"}),
]


@pytest.fixture
def snapshots(root: Path) -> None:
    """Two snapshots of the install in the redirected store (the second after
    a constructed change), so `snap show` and `snap diff` have something."""
    assert run("snap", "create", "-m", "first", "--json").exit_code == 0
    record = root / FLAVOR / "WTF" / "Account" / ACCOUNT / "SavedVariables" / "ConstructedIds.lua"
    record.write_text(PLANTED.replace("true", "false"), encoding="utf-8")
    crew = root / FLAVOR / "WTF" / "Account" / ACCOUNT / "SavedVariables" / "WowLab.lua"
    crew.write_text(CREW_LUA.replace('["rating"] = 1', '["rating"] = 2'), encoding="utf-8")
    assert run("snap", "create", "-m", "second", "--json").exit_code == 0


def test_the_reads_cover_the_allowlist() -> None:
    from battlehoned import syncrequest

    assert {c for c, _ in READS} == set(syncrequest.COMMANDS)


@pytest.mark.parametrize(
    ("command", "args"), READS, ids=[f"{c}-{i}" for i, (c, _) in enumerate(READS)]
)
def test_each_read_is_answered_with_no_account_identifier_no_write_and_no_network(
    site: Site,
    ran: list[list[str]],
    root: Path,
    tmp_path: Path,
    snapshots: None,
    request: pytest.FixtureRequest,
    command: str,
    args: dict[str, Any],
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    before = tree_of(root)
    sent = answer(site, command, args)
    assert tree_of(root) == before, "a read request wrote into the install"
    assert request.getfixturevalue("no_network") == []
    assert sent["outcome"] == "answered", sent.get("reason")
    assert len(ran) == 1 and ran[0][: len(command.split())] == command.split()
    text = json.dumps(sent["result"], ensure_ascii=False)
    assert redact.identifier_kinds(text) == []
    for leaked in (
        *CREW_VALUES,
        ACCOUNT,
        OTHER_ACCOUNT,
        "Constructedother",
        EMAIL,
        "example.com",
        BATTLETAG,
        "#4242",
        GUID,
        "0ABCDEF0",
        "constructedlogin",
        str(tmp_path),
        str(root),
        str(Path.home()),
    ):
        assert leaked not in text, leaked


def test_the_planted_identifiers_are_read_and_replaced(site: Site, ran: list[list[str]]) -> None:
    """The sv dump of the constructed file: its values are there, cleaned."""
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(
        site,
        "sv dump",
        {"flavor": None, "character": None, "file": "ConstructedIds", "path": None},
    )
    text = json.dumps(sent["result"])
    assert "<EMAIL>" in text and "<BATTLETAG>" in text and "<GUID>" in text
    assert "<ACCOUNT>" in text


# ─── refusals ────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "args",
    [
        {"flavor": None, "path": "../../../../etc", "explain": False},
        {"flavor": None, "path": "/etc", "explain": False},
        {"flavor": None, "path": "C:/Windows", "explain": False},
        {"flavor": None, "path": "WTF/../../..", "explain": False},
    ],
    ids=["constructed-up", "constructed-absolute", "constructed-drive", "constructed-inner-up"],
)
def test_a_path_outside_the_install_is_refused_and_never_run(
    site: Site, ran: list[list[str]], args: dict[str, Any]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(site, "tree", args)
    assert sent["outcome"] == "refused" and sent["reason"] == "invalid"
    assert sent["result"] is None
    assert ran == []


@pytest.mark.parametrize(
    ("command", "args"),
    [
        ("sv dump", {"flavor": None, "character": None, "file": "--root=/", "path": None}),
        ("binds list", {"flavor": "--root=/", "character": None}),
        ("tree", {"flavor": None, "path": None, "explain": False, "install": True}),
        ("lookup", {"flavor": None, "text": "x", "kind": None, "limit": 5, "fetch": True}),
        ("talents decode", {"text": "C4QA --tree 1"}),
        ("snap show", {"id": "latest; rm -rf ~"}),
    ],
    ids=["file-option", "flavor-option", "install", "fetch", "talents-tree", "shell"],
)
def test_constructed_argument_injection_is_refused_and_never_run(
    site: Site, ran: list[list[str]], command: str, args: dict[str, Any]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(site, command, args)
    assert (sent["outcome"], sent["reason"]) == ("refused", "invalid")
    assert ran == []


def test_a_command_off_the_list_is_left_waiting_and_never_run(
    site: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    request = make_request("log tail", {"lines": 50})
    site.requests = [request]
    report = json.loads(run("sync", "--json").stdout)
    assert report["requests"] == [
        {"id": request["id"], "command": None, "outcome": "waiting", "reason": None}
    ]
    assert site.answers == {} and ran == []


def test_without_the_reports_scope_nothing_is_run(site: Site, ran: list[list[str]]) -> None:
    opt_in("matches")
    run("sync", "requests", "on")
    sent = answer(site, "snap show", {"id": "latest"})
    assert (sent["outcome"], sent["reason"]) == ("refused", "not_opted_in")
    assert ran == []


def test_another_accounts_character_is_never_answered_for(site: Site, ran: list[list[str]]) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    for command in ("binds list", "macros list"):
        sent = answer(site, command, {"flavor": None, "character": OTHER_CHARACTER})
        assert (sent["outcome"], sent["reason"]) == ("refused", "not_opted_in")
    assert ran == []


def test_another_accounts_folders_are_left_out_of_a_listing(
    site: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(site, "tree", {"flavor": None, "path": "WTF", "explain": False})
    assert sent["outcome"] == "answered"
    paths = [item["path"] for item in sent["result"]["items"]]
    assert any(p.startswith("WTF/Account/<ACCOUNT>/1/Sandgraal-Rizzen") for p in paths)
    assert not any("Constructedother" in p for p in paths)
    # A path that names it is refused, the folder's name never sent.
    sent = answer(site, "explain", {"flavor": None, "path": f"WTF/Account/{OTHER_ACCOUNT}"})
    assert (sent["outcome"], sent["reason"]) == ("refused", "other_account")


def test_an_expired_request_is_not_run(site: Site, ran: list[list[str]]) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    old = datetime.now(UTC) - timedelta(hours=25)
    site.requests = [
        make_request(
            "snap show",
            {"id": "latest"},
            created_at=old.isoformat(),
            expires_at=(old + timedelta(hours=24)).isoformat(),
        )
    ]
    report = json.loads(run("sync", "--json").stdout)
    assert [r["outcome"] for r in report["requests"]] == ["expired"]
    assert site.answers == {} and ran == []


def test_at_most_five_requests_are_answered_in_a_run(site: Site, ran: list[list[str]]) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    site.requests = [
        make_request("binds list", {"flavor": None, "character": None}) for _ in range(8)
    ]
    report = json.loads(run("sync", "--json").stdout)
    assert len(report["requests"]) == sync.MAX_REQUESTS == 5
    assert len(site.answers) == 5 and len(ran) == 5


def test_answers_go_to_the_logged_in_site_only_and_are_logged(
    site: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    answer(site, "binds list", {"flavor": None, "character": None})
    functions = [c["function"] for c in site.calls]
    assert functions == ["requests_pending", "request_answer"]
    assert all(c["body"]["device_token"] == TOKEN for c in site.calls)
    (entry,) = [e for e in sync.read_state().log if e.requests]
    assert entry.requests == 1 and entry.host == "constructedsite.supabase.co"


def test_a_result_with_an_identifier_shape_is_withheld(
    site: Site, ran: list[list[str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Constructed: a cleaning pass that missed one. The client's last scan
    catches it, and only the reason is sent."""
    opt_in("reports")
    run("sync", "requests", "on")
    monkeypatch.setattr(_cmd_sync.syncrequest, "clean_result", lambda body, **kw: {"leak": EMAIL})
    sent = answer(site, "binds list", {"flavor": None, "character": None})
    assert (sent["outcome"], sent["reason"], sent["result"]) == ("refused", "withheld", None)
    assert EMAIL not in json.dumps(site.calls)


def test_a_report_over_the_cap_is_refused_as_too_large(site: Site, ran: list[list[str]]) -> None:
    """The character's whole lab-addon record dumps to more than a result holds."""
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(
        site,
        "sv dump",
        {"flavor": None, "character": CHARACTER, "file": "WowLab.lua", "path": None},
    )
    assert (sent["outcome"], sent["reason"], sent["result"]) == ("refused", "too_large", None)


def test_a_file_only_another_account_has_is_never_read(site: Site, ran: list[list[str]]) -> None:
    """Constructed: a SavedVariables name only the other account has. The
    read is held to the opted-in account (`--account`), so it finds nothing
    and says so; nothing of the other account is sent."""
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(
        site, "sv dump", {"flavor": None, "character": None, "file": "OnlyOther", "path": None}
    )
    assert f"--account={ACCOUNT}" in ran[0]
    assert sent["outcome"] == "answered"
    assert sent["result"]["kind"] == "CliError" and "values" not in sent["result"]
    assert OTHER_ACCOUNT not in json.dumps(site.calls)


def test_constructed_deeply_nested_site_answer_is_unavailable_not_a_crash(
    site: Site, ran: list[list[str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A reply nested deeper than the JSON reader goes is the site's failure;
    the sync's report still comes out, with a note."""
    nested = b"[" * 200_000 + b"]" * 200_000

    def deep(request: sync.RpcRequest) -> httpsget.Reply:
        return httpsget.Reply(200, nested)

    assert run("sync", "requests", "on").exit_code == 0
    opt_in("reports")
    monkeypatch.setattr(sync, "urllib_send", deep)
    token = sync.read_device()
    loaded = sync.load_site()
    assert token is not None and loaded is not None
    with pytest.raises(sync.SyncUnavailableError):
        sync.pending_requests(loaded, token)
    done = run("sync", "--json")
    assert done.exit_code == 0, done.stdout
    report = json.loads(done.stdout)
    assert any("not fetched" in n for n in report["notes"])
    assert ran == []


def test_an_answer_failing_midway_leaves_the_sync_whole(
    site: Site, ran: list[list[str]], monkeypatch: pytest.MonkeyPatch
) -> None:
    """The answer call failing midway (the site down) stops the requests and
    keeps the sync's report; the rest wait."""
    opt_in("reports")
    run("sync", "requests", "on")
    site.requests = [make_request("binds list", {"flavor": None, "character": None})]

    def down(*a: Any, **k: Any) -> int:
        raise sync.SyncUnavailableError("could not reach the site: constructed")

    monkeypatch.setattr(sync, "answer_request", down)
    done = run("sync", "--json")
    assert done.exit_code == 0, done.stdout
    report = json.loads(done.stdout)
    assert [r["outcome"] for r in report["requests"]] == ["waiting"]
    assert any("Read requests stopped" in n for n in report["notes"])


def test_a_diff_of_the_two_snapshots_holds_no_crew_change(
    site: Site, ran: list[list[str]], snapshots: None
) -> None:
    """The second snapshot changed a crew rating and a planted value: the
    planted change is sent, the crew change is not."""
    listed = json.loads(run("snap", "list", "--json").stdout)["snapshots"]
    first, second = (s["id"] for s in listed)
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(site, "snap diff", {"a": first, "b": second})
    assert sent["outcome"] == "answered", sent.get("reason")
    text = json.dumps(sent["result"])
    lua = [c["path"] for f in sent["result"]["changed"] for c in (f["lua"] or [])]
    assert any(p.startswith("ConstructedIdsDB") for p in lua)
    assert not any(p.startswith(("WowLabCrewDB", "WowLabDeskDB", "SpyDB")) for p in lua)
    for value in CREW_VALUES:
        assert value not in text


@pytest.mark.parametrize(
    "args",
    [
        {"flavor": None, "character": None, "file": "WowLab.lua", "path": "WowLabCrewDB"},
        {"flavor": None, "character": None, "file": "WowLab", "path": "WowLabDeskDB.players"},
        {"flavor": None, "character": None, "file": "Spy", "path": None},
    ],
    ids=["constructed-crew-book", "constructed-desk", "constructed-spy-file"],
)
def test_a_read_of_other_players_is_refused_and_never_run(
    site: Site, ran: list[list[str]], args: dict[str, Any]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    sent = answer(site, "sv dump", args)
    assert (sent["outcome"], sent["reason"], sent["result"]) == ("refused", "invalid", None)
    assert ran == []


def test_constructed_quit_between_requests_leaves_the_rest_waiting(
    site: Site, ran: list[list[str]]
) -> None:
    opt_in("reports")
    run("sync", "requests", "on")
    first = make_request("binds list", {"flavor": None, "character": None})
    second = make_request("binds list", {"flavor": None, "character": None})
    site.requests = [first, second]
    token = sync.read_device()
    logged_in = sync.load_site()
    assert token is not None and logged_in is not None
    none, _ = _cmd_sync._answer_requests(logged_in, token, None, stopping=lambda: True)
    assert none == [] and site.answers == {}
    answers, _ = _cmd_sync._answer_requests(
        logged_in, token, None, stopping=lambda: bool(site.answers)
    )
    assert [a.outcome for a in answers] == ["answered"] and list(site.answers) == [first["id"]]
    (entry,) = [e for e in sync.read_state().log if e.requests]
    assert entry.requests == 1

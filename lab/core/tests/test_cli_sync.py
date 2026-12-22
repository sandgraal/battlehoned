"""`wowlab sync` (M26-07): config, login, scopes, sending, the log and the pause switch.

The install is the `macos-71139` capture's flavor folder (the first real
schema-5 lab-addon record, with gear, bindings and macros), with the
`macos-70888` capture's `.build.info` and `Config.wtf` (which names the
region `US`), copied into `tmp_path`. The user data and config directories
are redirected under `tmp_path` and every socket is refused.

The site is a **constructed** stand-in (`Site`), handed to the client
through `sync.urllib_send`: it answers `redeem_invite`, `sync_ingest` and
`sync_reports` as
the migration's functions do, in PostgREST's shapes (a JSON value on
success; `{"code", "message", "details", "hint"}` with the HTTP status
PostgREST gives the SQLSTATE on failure). No Supabase project exists to
record from yet; no test reaches one (ADR-0012), and none reads or writes a
real install. The match summaries are constructed until match cutting
(M26-06) lands.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import stat
import sys
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, get_args

import _user_dirs
import platformdirs
import pytest
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from typer.testing import CliRunner

from wowlab_core import addonupdates, cli, httpsget, install, sync, syncpacket

# The real function, kept before a fixture replaces it in this process: the
# child processes of the no-network test resolve their data folder with it.
_REAL_USER_DATA_PATH = platformdirs.user_data_path
FIXTURES = Path(__file__).resolve().parent / "fixtures"
RECORD = FIXTURES / "macos-71139" / "forever"
LAUNCH = FIXTURES / "macos-70888"
FOREVER = "_forever_"
CHARACTER = "1/Sandgraal-Rizzen"
URL = "https://constructedsite.supabase.co"
KEY = "sb_publishable_" + "constructed" * 2  # constructed: no real key
CODE = "wli_" + "ab" * 32
TOKEN = "wld_" + "cd" * 32

runner = CliRunner()


class Site:
    """A constructed stand-in for the site's two RPC functions."""

    on_crew: Callable[[], None] | None = None
    """Constructed: what happens on the player's computer while a crew packet is out."""

    def __init__(self) -> None:
        self.requests: list[dict[str, Any]] = []
        self.codes = {CODE}
        self.tokens = {TOKEN}
        self.refuse_packet: str | None = None
        self.down = False
        self.full = False
        """Constructed: the player already has ten computers (`redeem_invite`, 54000)."""

    @staticmethod
    def _error(status: int, code: str, message: str) -> httpsget.Reply:
        body = {"code": code, "details": None, "hint": None, "message": message}
        return httpsget.Reply(status, json.dumps(body).encode())

    def __call__(self, request: sync.RpcRequest) -> httpsget.Reply:
        body = json.loads(request.body)
        self.requests.append({"url": request.url, "headers": dict(request.headers), "body": body})
        if self.down:
            raise sync.SyncUnavailableError("could not reach the site: refused (constructed)")
        if request.headers.get("apikey") != KEY:
            return self._error(401, "PGRST301", "No suitable key or wrong key type")
        function = request.url.rsplit("/", 1)[1]
        if function == "redeem_invite":
            if self.full:
                return self._error(
                    400, "54000", "a player keeps at most 10 devices; remove one first"
                )
            if body.get("code") not in self.codes:
                return self._error(403, "28000", "invalid invite")
            self.codes.discard(body["code"])
            return httpsget.Reply(200, json.dumps(TOKEN).encode())
        if function == "requests_pending":
            if body.get("device_token") not in self.tokens:
                return self._error(403, "28000", "invalid device token")
            return httpsget.Reply(200, json.dumps({"requests": [], "more": False}).encode())
        if function == "sync_ingest":
            if body.get("device_token") not in self.tokens:
                return self._error(403, "28000", "invalid device token")
            if self.refuse_packet is not None:
                return self._error(400, "22023", self.refuse_packet)
            packet = syncpacket.SyncPacket.model_validate(body["packet"])
            matches = [i for i in packet.items if isinstance(i, syncpacket.MatchSummary)]
            return httpsget.Reply(
                200,
                json.dumps(
                    {
                        "matches": len(matches),
                        "characters": len(packet.items) - len(matches),
                        "recaps": [
                            {
                                "match_id": m.match_id,
                                "recap_id": "00000000-0000-4000-8000-000000000001",
                            }
                            for m in matches
                        ],
                    }
                ).encode(),
            )
        if function == "sync_reports":
            if body.get("device_token") not in self.tokens:
                return self._error(403, "28000", "invalid device token")
            if body["packet"].get("scopes") != ["reports"]:
                return self._error(401, "42501", "a reports packet has the reports scope alone")
            packet = syncpacket.SyncPacket.model_validate(body["packet"])
            return httpsget.Reply(200, json.dumps({"reports": len(packet.items)}).encode())
        if function == "sync_crew":
            if body.get("device_token") not in self.tokens:
                return self._error(403, "28000", "invalid device token")
            packet = syncpacket.SyncPacket.model_validate(body["packet"])
            if self.on_crew is not None:
                self.on_crew()
            return httpsget.Reply(200, json.dumps({"crew": len(packet.items)}).encode())
        return self._error(404, "PGRST202", "Could not find the function")


@pytest.fixture(autouse=True, params=["apart", "same"])
def user_data(
    request: pytest.FixtureRequest, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> Path:
    redirected = tmp_path / "userdata" / "wowlab"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: redirected)
    config = redirected if request.param == "same" else tmp_path / "userconfig" / "wowlab"
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: config)
    monkeypatch.delenv(sync.ENV_URL, raising=False)
    monkeypatch.delenv(sync.ENV_KEY, raising=False)
    return redirected


@pytest.fixture(autouse=True)
def root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    found = tmp_path / "World of Warcraft"
    found.mkdir()
    shutil.copy2(LAUNCH / ".build.info", found / ".build.info")
    shutil.copytree(RECORD, found / FOREVER)
    shutil.copy2(LAUNCH / "forever" / "WTF" / "Config.wtf", found / FOREVER / "WTF" / "Config.wtf")
    monkeypatch.setenv(install.ENV_ROOT, str(found))
    monkeypatch.delenv(install.ENV_FLAVOR, raising=False)
    monkeypatch.chdir(tmp_path)
    return found


@pytest.fixture
def site(monkeypatch: pytest.MonkeyPatch) -> Site:
    fake = Site()
    monkeypatch.setattr(sync, "urllib_send", fake)
    return fake


def run(*args: str, stdin: str | None = None) -> Any:
    return runner.invoke(cli.app, ["sync", *args], input=stdin)


def configure() -> None:
    done = run("config", "--url", URL, "--key", KEY)
    assert done.exit_code == 0, done.output


def login() -> None:
    configure()
    done = run("login", CODE)
    assert done.exit_code == 0, done.output


def opt_in(*flags: str) -> None:
    done = run("scopes", "--character", CHARACTER, *flags)
    assert done.exit_code == 0, done.output


def tree(path: Path) -> dict[str, str]:
    """Every file under `path` with its SHA-256."""
    return {
        str(p.relative_to(path)): hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(path.rglob("*"))
        if p.is_file()
    }


def ingests(fake: Site) -> list[dict[str, Any]]:
    return [r for r in fake.requests if r["url"].endswith("/sync_ingest")]


def report_calls(fake: Site) -> list[dict[str, Any]]:
    return [r for r in fake.requests if r["url"].endswith("/sync_reports")]


# What `syncpacket.character_ref` makes of the capture's character: the
# folder's game name, the realm part of its own unit name in the newest
# combat log that names it (the ruleset on Forever), the region of Config.wtf.
ME = syncpacket.CharacterRef(name="Sandgraal-Rizzen", realm="Roleplay PvP", region="us")
START = datetime(2026, 12, 13, 20, 15, 30, tzinfo=UTC)


def constructed_match(
    status: str = "final", ref: syncpacket.CharacterRef = ME
) -> syncpacket.MatchSummary:
    return syncpacket.MatchSummary.model_validate(
        {
            "match_id": syncpacket.make_match_id(ref, "Warsong Gulch", START),
            "character": ref.model_dump(),
            "map_name": "Warsong Gulch",
            "kind": "battleground",
            "bracket": "20-29",
            "started_at": START.isoformat(),
            "duration_seconds": 900,
            "result": "win",
            "status": status,
            "player": {"damage": 1000, "healing": 10, "killing_blows": 2, "deaths": 1},
            "killers": [{"name": "Constructedfoe", "at_seconds": 30.0}],
        }
    )


# The capture's record's own GUID (`identity.guid`), and which character recap
# counted in each constructed match (by match id; GUID when not named).
GUID = "Player-9999-00000001"
OWNERS: dict[str, str | None] = {}


@pytest.fixture
def matches(monkeypatch: pytest.MonkeyPatch) -> Iterator[list[syncpacket.MatchSummary]]:
    """What match cutting finds; constructed, set by the test."""
    found: list[syncpacket.MatchSummary] = []

    def fake(*args: object, **kwargs: object) -> tuple[list[Any], None]:
        return [(OWNERS.get(m.match_id, GUID), m) for m in found], None

    monkeypatch.setattr(cli, "_sync_matches", fake)
    yield found
    OWNERS.clear()


# ─── offline ─────────────────────────────────────────────────────────────────


def test_without_a_site_or_a_login_nothing_is_sent_constructed(site: Site) -> None:
    done = run("--yes")
    assert done.exit_code == 1
    assert "wowlab sync config" in " ".join(done.stderr.split())
    configure()
    done = run("--yes", "--json")
    assert done.exit_code == 1
    assert json.loads(done.stdout)["kind"] == "SyncNotLoggedInError"
    assert site.requests == []


def test_the_offline_commands_work_without_a_login_constructed(
    site: Site, root: Path, matches: list[syncpacket.MatchSummary]
) -> None:
    before = tree(root)
    opt_in("--on", "matches", "--on", "gear_talents", "--on", "binds_macros")
    matches.append(constructed_match())
    for args in (("scopes",), ("log",), ("pause",), ("resume",), ("--dry-run",)):
        done = run(*args, "--json") if args[0] != "--dry-run" else run("--dry-run", "--json")
        assert done.exit_code == 0, (args, done.output)
        json.loads(done.stdout)
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["sent"] is False and report["dry_run"] is True
    assert len(report["packets"]) == 1 and report["new"] == 2
    assert site.requests == []
    assert tree(root) == before


def test_log_and_scopes_without_a_change_write_nothing_constructed(
    site: Site, user_data: Path, tmp_path: Path
) -> None:
    login()
    opt_in("--on", "matches")
    before = tree(tmp_path)
    for args in (("log", "--json"), ("scopes", "--json"), ("log",), ("scopes",)):
        assert run(*args).exit_code == 0
    assert tree(tmp_path) == before


# ─── config ──────────────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "url",
    [
        "http://constructedsite.supabase.co",
        "https://constructedsite.supabase.co:8443",
        "https://user@constructedsite.supabase.co",
        "https://constructedsite.supabase.co/rest/v1",
        "https://127.0.0.1",
        "https://constructedsite.supabase.co/?x=1",
    ],
)
def test_a_site_address_that_is_not_https_and_a_host_is_refused_constructed(url: str) -> None:
    done = run("config", "--url", url)
    assert done.exit_code == 1
    assert not sync.site_path().exists()


def _jwt(role: str) -> str:
    import base64

    def part(obj: object) -> str:
        return base64.urlsafe_b64encode(json.dumps(obj).encode()).decode().rstrip("=")

    return f"{part({'alg': 'HS256'})}.{part({'role': role, 'iss': 'supabase'})}.{'s' * 43}"


@pytest.mark.parametrize("key", ["sb_secret_constructed0123456789", _jwt("service_role"), "nope"])
def test_a_secret_or_unknown_key_is_refused_and_never_kept_constructed(key: str) -> None:
    done = run("config", "--url", URL, "--key", key)
    assert done.exit_code == 1
    assert key not in done.output
    assert not sync.site_path().exists()


def test_the_anon_jwt_and_the_environment_are_taken_constructed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert run("config", "--url", URL, "--key", _jwt("anon")).exit_code == 0
    report = json.loads(run("config", "--json").stdout)
    assert report["url"] == URL and report["key_set"] and report["url_from"] == "config"
    monkeypatch.setenv(sync.ENV_URL, "https://other.supabase.co")
    report = json.loads(run("config", "--json").stdout)
    assert report["url"] == "https://other.supabase.co" and report["url_from"] == "env"
    assert "key" not in report


# ─── login ───────────────────────────────────────────────────────────────────


def test_login_keeps_the_token_private_and_outside_the_install_constructed(
    site: Site, root: Path, user_data: Path
) -> None:
    login()
    path = sync.device_path()
    assert path.is_file() and path.is_relative_to(user_data)
    assert not path.resolve().is_relative_to(root.resolve())
    if os.name == "posix":
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
        assert stat.S_IMODE(path.parent.stat().st_mode) == 0o700
    assert TOKEN in path.read_text()
    assert not any(TOKEN.encode() in p.read_bytes() for p in root.rglob("*") if p.is_file())
    (redeem,) = site.requests
    assert redeem["url"] == f"{URL}/rest/v1/rpc/redeem_invite"
    assert redeem["body"] == {"code": CODE}
    assert redeem["headers"]["apikey"] == KEY
    report = json.loads(run("log", "--json").stdout)
    assert report["logged_in"] is True and report["host"] == "constructedsite.supabase.co"


def test_a_code_the_site_refuses_keeps_nothing_constructed(site: Site) -> None:
    configure()
    site.codes.clear()
    done = run("login", CODE)
    assert done.exit_code == 1
    assert "invite code" in done.stderr and CODE not in done.output
    assert not sync.device_path().exists()


def test_a_code_of_the_wrong_shape_is_not_sent_constructed(site: Site) -> None:
    configure()
    done = run("login", "wli_short")
    assert done.exit_code == 1
    assert site.requests == []


def test_the_token_file_is_refused_inside_an_install_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    configure()
    inside = root / FOREVER / "wowlab"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: inside)
    done = run("login", CODE)
    assert done.exit_code == 1
    assert "refused" in done.stderr
    assert not inside.exists()


@pytest.mark.skipif(os.name != "posix", reason="POSIX file modes")
def test_a_token_others_can_read_is_not_used_constructed(site: Site) -> None:
    login()
    sync.device_path().chmod(0o644)
    opt_in("--on", "gear_talents")
    done = run("--yes")
    assert done.exit_code == 1
    assert "other users" in done.stderr
    assert ingests(site) == []


def test_logout_forgets_the_token_constructed(site: Site) -> None:
    login()
    assert json.loads(run("logout", "--json").stdout)["removed"] is True
    assert not sync.device_path().exists()
    assert json.loads(run("logout", "--json").stdout)["removed"] is False


@pytest.mark.parametrize("other_site", [False, True], ids=["same-site", "other-site"])
def test_a_new_login_is_sent_everything_again_constructed(site: Site, other_site: bool) -> None:
    """Review of M26-07 (sent history across logins): login A, sync, login
    B (another invite, on the same site or another): the unchanged item is
    sent again, since B's account may never have had it."""
    login()
    opt_in("--on", "gear_talents")
    assert run("--yes").exit_code == 0
    assert len(ingests(site)) == 1
    assert json.loads(run("--json").stdout)["unchanged"] == 1
    second = "wli_" + "ef" * 32
    site.codes.add(second)
    if other_site:
        assert run("config", "--url", "https://othersite.supabase.co").exit_code == 0
    done = run("login", second)
    assert done.exit_code == 0, done.output
    done = run("--yes", "--json")
    assert done.exit_code == 0, done.output
    report = json.loads(done.stdout)
    assert report["sent"] is True and report["new"] == 1 and report["unchanged"] == 0
    first, again = ingests(site)
    assert first["body"]["packet"]["items"] == again["body"]["packet"]["items"]
    if other_site:
        assert again["url"].startswith("https://othersite.supabase.co/")


# ─── scopes ──────────────────────────────────────────────────────────────────


def test_scopes_are_set_per_character_and_kept_constructed() -> None:
    opt_in("--on", "matches", "--on", "binds-macros")
    report = json.loads(run("scopes", "--json").stdout)
    (row,) = report["characters"]
    assert row["character"] == CHARACTER and row["flavor"] == FOREVER
    assert row["scopes"] == ["matches", "binds_macros"]
    opt_in("--off", "matches", "--off", "binds_macros")
    assert json.loads(run("scopes", "--json").stdout)["characters"] == []


def test_scopes_need_a_character_and_a_scope_together_constructed() -> None:
    assert run("scopes", "--on", "matches").exit_code == 2
    assert run("scopes", "--character", CHARACTER).exit_code == 2
    assert run("scopes", "--character", "Nobody", "--on", "matches").exit_code != 0
    assert run("scopes", "--character", CHARACTER, "--on", "everything").exit_code == 2
    assert (
        run("scopes", "--character", CHARACTER, "--on", "matches", "--off", "matches").exit_code
        == 2
    )
    assert not sync.state_path().exists()


# ─── sending ─────────────────────────────────────────────────────────────────


def test_slot_tokens_follow_the_client_slot_numbers_constructed() -> None:
    assert [cli._slot_token(n) for n in (1, 11, 12, 13, 14, 16, 17, 19)] == [
        "head",
        "finger1",
        "finger2",
        "trinket1",
        "trinket2",
        "main_hand",
        "off_hand",
        "tabard",
    ]
    assert cli._slot_token(0) is None and cli._slot_token(20) is None


def test_the_first_send_shows_the_packet_and_asks_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents", "--on", "binds_macros")
    done = run(stdin="n\n")
    assert done.exit_code == 1
    # a short readable list, not the raw JSON (the owner's decision of 2026-12-22);
    # the whole packet is `--dry-run --json`
    assert "Sandgraal-Rizzen: level 30" in done.stdout and "gear and talents:" in done.stdout
    assert '"schema_version"' not in done.stdout and "--dry-run --json" in done.stdout
    assert ingests(site) == []
    done = run(stdin="y\n")
    assert done.exit_code == 0, done.output
    (sent,) = ingests(site)
    assert sent["body"]["device_token"] == TOKEN
    assert TOKEN not in done.output
    (item,) = sent["body"]["packet"]["items"]
    assert item["type"] == "character" and item["level"] == 30 and item["class_name"] == "WARLOCK"
    slots = [g["slot"] for g in item["gear"]]
    assert slots and set(slots) <= set(get_args(syncpacket.GearSlot))
    assert len(set(slots)) == len(slots)
    assert re.fullmatch(syncpacket.TALENTS_PATTERN, item["talents"] or "x")
    assert re.fullmatch(r"[A-Z]{2,16}", item["class_name"])
    assert item["binds"]["binds"] > 0
    assert sent["body"]["packet"]["scopes"] == ["gear_talents", "binds_macros"]
    # The second send asks nothing and sends nothing: the item is unchanged.
    done = run("--json")
    assert done.exit_code == 0, done.output
    report = json.loads(done.stdout)
    assert report["sent"] is False and report["unchanged"] == 1 and report["new"] == 0
    assert len(ingests(site)) == 1
    log = json.loads(run("log", "--json").stdout)
    (entry,) = log["entries"]
    assert entry["outcome"] == "sent" and entry["characters"] == 1
    assert TOKEN not in json.dumps(log)


def test_json_without_yes_refuses_a_packet_it_has_not_shown_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    done = run("--json")
    assert done.exit_code == 2
    assert ingests(site) == []
    done = run("--json", "--yes")
    assert done.exit_code == 0, done.output
    report = json.loads(done.stdout)
    assert report["sent"] is True and report["packets"] is not None
    assert report["results"] == [
        {"matches": 0, "characters": 1, "reports": 0, "crew": 0, "recaps": []}
    ]


def test_a_scope_not_opted_in_is_never_sent_constructed(
    site: Site, matches: list[syncpacket.MatchSummary]
) -> None:
    login()
    matches.append(constructed_match())
    opt_in("--on", "matches")
    assert run("--yes").exit_code == 0
    (sent,) = ingests(site)
    packet = sent["body"]["packet"]
    assert packet["scopes"] == ["matches"]
    assert [i["type"] for i in packet["items"]] == ["match"]
    # A character not opted in at all: nothing of it.
    opt_in("--off", "matches")
    matches.append(
        constructed_match("final", syncpacket.CharacterRef(name="Other", realm="1", region="us"))
    )
    assert run("--yes", "--json").exit_code == 0
    assert len(ingests(site)) == 1


def test_a_match_of_another_character_is_dropped_constructed(
    site: Site, matches: list[syncpacket.MatchSummary]
) -> None:
    login()
    other = constructed_match(
        "final", syncpacket.CharacterRef(name="Other", realm="1", region="us")
    )
    matches.append(other)
    OWNERS[other.match_id] = "Player-9999-00000002"  # recap counted another character
    opt_in("--on", "matches")
    report = json.loads(run("--yes", "--json").stdout)
    assert report["new"] == 0 and ingests(site) == []


def test_a_final_match_replaces_the_provisional_one_once_constructed(
    site: Site, matches: list[syncpacket.MatchSummary]
) -> None:
    login()
    opt_in("--on", "matches")
    matches.append(constructed_match("provisional"))
    assert run("--yes").exit_code == 0
    assert run("--yes").exit_code == 0
    assert len(ingests(site)) == 1
    matches[:] = [constructed_match("final")]
    assert run("--yes").exit_code == 0
    assert len(ingests(site)) == 2
    assert ingests(site)[1]["body"]["packet"]["items"][0]["status"] == "final"
    matches[:] = [constructed_match("provisional")]
    report = json.loads(run("--yes", "--json").stdout)
    assert report["new"] == 0 and len(ingests(site)) == 2
    log = json.loads(run("log", "--json").stdout)
    assert log["entries"][-1]["recaps"][0]["match_id"] == matches[0].match_id


def test_a_bad_token_is_refused_and_logged_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    site.tokens.clear()
    done = run("--yes", "--json")
    assert done.exit_code == 1
    error = json.loads(done.stdout)
    assert error["kind"] == "SyncAuthError" and "wowlab sync login" in error["message"]
    log = json.loads(run("log", "--json").stdout)
    assert log["entries"][-1]["outcome"] == "refused"
    # Nothing was remembered as sent: a new token sends it again.
    site.tokens.add(TOKEN)
    assert json.loads(run("--yes", "--json").stdout)["sent"] is True


def test_a_bad_packet_is_refused_and_logged_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    site.refuse_packet = "match is malformed"
    done = run("--yes", "--json")
    assert done.exit_code == 1
    error = json.loads(done.stdout)
    assert error["kind"] == "SyncRejectedError" and "match is malformed" in error["message"]
    assert json.loads(run("log", "--json").stdout)["entries"][-1]["outcome"] == "refused"


def test_a_site_that_cannot_be_reached_is_logged_as_failed_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    site.down = True
    done = run("--yes")
    assert done.exit_code == 1
    assert json.loads(run("log", "--json").stdout)["entries"][-1]["outcome"] == "failed"


def test_pause_stops_sending_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    assert json.loads(run("pause", "--json").stdout) == {"paused": True, "changed": True}
    report = json.loads(run("--yes", "--json").stdout)
    assert report["paused"] is True and report["sent"] is False
    assert ingests(site) == []
    assert json.loads(run("resume", "--json").stdout)["paused"] is False
    assert json.loads(run("--yes", "--json").stdout)["sent"] is True


def test_the_token_goes_only_to_the_site_it_was_issued_for_constructed(site: Site) -> None:
    login()
    opt_in("--on", "gear_talents")
    assert run("config", "--url", "https://elsewhere.supabase.co").exit_code == 0
    done = run("--yes", "--json")
    assert done.exit_code == 1
    assert json.loads(done.stdout)["kind"] == "SyncNotLoggedInError"
    assert ingests(site) == []


def test_show_shows_the_packet_again_and_asks_constructed(
    site: Site, matches: list[syncpacket.MatchSummary]
) -> None:
    login()
    opt_in("--on", "matches")
    matches.append(constructed_match("provisional"))
    assert run("--yes").exit_code == 0
    matches[:] = [constructed_match("final")]
    done = run(stdin="")
    assert done.exit_code == 0 and "schema_version" not in done.stdout  # shown once already
    matches[:] = [constructed_match("final")]
    assert len(ingests(site)) == 2
    done = run("--show", stdin="n\n")
    assert "Nothing new" in done.stdout and len(ingests(site)) == 2


def test_a_packet_holding_an_identifier_is_withheld_and_logged_constructed(
    site: Site, matches: list[syncpacket.MatchSummary], monkeypatch: pytest.MonkeyPatch
) -> None:
    """A killer's spell is free text the models take, so a reader's bug could
    put an identifier there; the last check before sending finds it."""
    login()
    opt_in("--on", "matches")
    good = constructed_match()
    bad = syncpacket.MatchSummary.model_validate(
        good.model_dump()
        | {
            "killers": [
                {"name": "Constructedfoe", "spell": "someone@example.invalid", "at_seconds": 3.0}
            ]
        }
    )
    matches.append(bad)
    done = run("--yes", "--json")
    assert done.exit_code == 1
    error = json.loads(done.stdout)
    assert error["kind"] == "SyncIdentifierError"
    assert "someone@example.invalid" not in done.output
    assert ingests(site) == []
    log = json.loads(run("log", "--json").stdout)
    assert log["entries"][-1]["outcome"] == "withheld"
    assert "someone@example.invalid" not in json.dumps(log)
    assert "someone@example.invalid" not in sync.state_path().read_text()


def test_the_snapshot_names_the_character_as_a_match_does_constructed(site: Site) -> None:
    """One rule for both (`syncpacket.character_ref`): the snapshot's realm is
    the realm part of the player's own unit name in the capture's combat
    log (`Sandgraal-Rizzen-Roleplay PvP-US`), never the numeric folder."""
    opt_in("--on", "gear_talents")
    (packet,) = json.loads(run("--dry-run", "--json").stdout)["packets"]
    (item,) = packet["items"]
    assert item["character"] == ME.model_dump()


# A constructed line (not from a capture): the capture's first line naming
# the character, its unit changed to a player with the same first and second
# name on another realm, under another GUID, put before every real line.
SAME_NAME_GUID = "Player-9999-00000077"


def _same_named_stranger(root: Path) -> None:
    log = root / FOREVER / "Logs" / "WoWCombatLog-080227_122158.txt"
    data = log.read_bytes()
    mine = f'{GUID},"Sandgraal-Rizzen-Roleplay PvP-US"'.encode()
    start = data.rindex(b"\n", 0, data.index(mine)) + 1
    line = data[start : data.index(b"\n", start) + 1]
    stranger = line.replace(
        mine, f'{SAME_NAME_GUID},"Sandgraal-Rizzen-Otherrealm-US"'.encode()
    ).replace(GUID.encode(), SAME_NAME_GUID.encode())
    assert stranger != line and GUID.encode() not in stranger
    log.write_bytes(data[:start] + stranger + data[start:])


def test_the_snapshot_realm_comes_from_the_records_guid_not_the_name_constructed(
    site: Site, root: Path
) -> None:
    """Review of M26-07 (cross-realm name match): a same-named player of
    another realm, logged first, is not taken; the unit that has the
    record's own GUID gives the realm. Neither GUID is sent."""
    _same_named_stranger(root)
    opt_in("--on", "gear_talents")
    done = run("--dry-run", "--json")
    (packet,) = json.loads(done.stdout)["packets"]
    (item,) = packet["items"]
    assert item["character"] == ME.model_dump()
    assert GUID not in done.stdout and SAME_NAME_GUID not in done.stdout


def test_without_the_records_guid_the_log_is_not_guessed_from_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """No GUID in the record: no unit name is taken from the log by name;
    the record's own realm stands (none on Forever, so nothing is sent)."""
    _same_named_stranger(root)
    monkeypatch.setattr(cli, "_identity_guid", lambda record: None)
    opt_in("--on", "gear_talents")
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None
    assert any("realm is not known" in s for s in report["skipped"])


def test_without_a_log_naming_the_character_nothing_of_it_is_sent_constructed(
    site: Site, root: Path
) -> None:
    shutil.rmtree(root / FOREVER / "Logs")
    opt_in("--on", "gear_talents")
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None and report["new"] == 0
    assert any("realm is not known" in s for s in report["skipped"])


def _sibling_with_realm(
    root: Path,
    folder: str,
    realm: str | None,
    *,
    guid: str | None = None,
    account: str = "LABACCOUNTA",
    realm_folder: str = "1",
) -> None:
    """Constructed: the capture's record copied to `folder`, its realm line set
    (None leaves the capture's: no realm) and its GUID changed if given."""
    accounts = root / FOREVER / "WTF" / "Account"
    other = accounts / account / realm_folder / folder
    shutil.copytree(accounts / "LABACCOUNTA" / "1" / "Sandgraal-Rizzen", other)
    lua = other / "SavedVariables" / "WowLab.lua"
    if guid is not None:
        lua.write_bytes(lua.read_bytes().replace(GUID.encode(), guid.encode()))
    if realm is None:
        return
    text = lua.read_text(encoding="utf-8")
    lines = text.splitlines(keepends=True)
    at = next(i for i, ln in enumerate(lines) if ln.lstrip().startswith('["realm_absent"]'))
    lines[at : at + 1] = [f'["realm"] = "{realm}",\n', '["realm_from"] = "realm_name",\n']
    lua.write_text("".join(lines), encoding="utf-8")


def _assert_told(
    report: dict[str, Any],
    sibling: str,
    realm: str = "Roleplay PvP",
    *,
    source: str = "record",
) -> None:
    said = f'using "{realm}", taken from {sibling}\'s {source}'
    assert any(said in n and "as wowlab's owner states it" in n for n in report["notes"])
    assert not any(said in n for n in report["skipped"])


@pytest.mark.parametrize(
    ("guid", "account", "realm_folder"),
    [
        ("Player-8888-00000003", "LABACCOUNTA", "1"),
        (None, "LABACCOUNTA", "2"),
        (None, "LABACCOUNTB", "1"),
    ],
    ids=["other-server-digits", "other-realm-folder", "other-account"],
)
def test_a_character_that_is_no_sibling_gives_no_realm_constructed(
    site: Site, root: Path, guid: str | None, account: str, realm_folder: str
) -> None:
    shutil.rmtree(root / FOREVER / "Logs")
    _sibling_with_realm(
        root,
        "Sandgraal-Other",
        "Roleplay PvP",
        guid=guid,
        account=account,
        realm_folder=realm_folder,
    )
    done = run(
        "scopes", "--account", "LABACCOUNTA", "--character", CHARACTER, "--on", "gear_talents"
    )
    assert done.exit_code == 0, done.output
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None
    assert any("realm is not known" in s for s in report["skipped"])


def test_a_siblings_log_realm_is_preferred_to_a_records_constructed(site: Site, root: Path) -> None:
    """A record's realm may be another kind of string than the log's ruleset:
    where a sibling has a log value, record values are not used."""
    other = _second_character(root)
    _sibling_with_realm(root, "Sandgraal-Third", "Some Realm", guid="Player-9999-00000003")
    done = run("scopes", "--character", other, "--on", "gear_talents")
    assert done.exit_code == 0, done.output
    report = json.loads(run("--dry-run", "--json").stdout)
    _assert_told(report, "Sandgraal-Rizzen", source="combat log line")


def test_a_record_with_no_realm_takes_its_siblings_constructed(site: Site, root: Path) -> None:
    """M26-38: no realm in the record, no log: the realm every sibling record
    under the same realm folder agrees on is taken, and the output says from
    where."""
    shutil.rmtree(root / FOREVER / "Logs")
    _sibling_with_realm(root, "Sandgraal-Other", "Roleplay PvP")
    _sibling_with_realm(root, "Sandgraal-Third", "Roleplay PvP")
    opt_in("--on", "gear_talents")
    report = json.loads(run("--dry-run", "--json").stdout)
    (packet,) = report["packets"]
    assert {i["character"]["realm"] for i in packet["items"]} == {"Roleplay PvP"}
    _assert_told(report, "Sandgraal-Other")
    text = run("--dry-run").stdout
    assert "as wowlab's owner states it" in " ".join(text.split())


def test_siblings_that_disagree_give_no_realm_constructed(site: Site, root: Path) -> None:
    shutil.rmtree(root / FOREVER / "Logs")
    _sibling_with_realm(root, "Sandgraal-Other", "Roleplay PvP")
    _sibling_with_realm(root, "Sandgraal-Third", "Normal")
    opt_in("--on", "gear_talents")
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None
    assert any("name different realms" in s for s in report["skipped"] + report["notes"])


def test_siblings_with_no_realm_either_give_none_constructed(site: Site, root: Path) -> None:
    shutil.rmtree(root / FOREVER / "Logs")
    _sibling_with_realm(root, "Sandgraal-Other", None)
    opt_in("--on", "gear_talents")
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None
    assert any("realm is not known" in s for s in report["skipped"] + report["notes"])


def test_a_siblings_realm_can_come_from_the_log_constructed(site: Site, root: Path) -> None:
    """M26-38: the launch client's records hold no realm; the sibling the
    combat log names by its GUID gives it to the one the log does not name."""
    other = _second_character(root)
    done = run("scopes", "--character", other, "--on", "gear_talents")
    assert done.exit_code == 0, done.output
    report = json.loads(run("--dry-run", "--json").stdout)
    (packet,) = report["packets"]
    assert {i["character"]["realm"] for i in packet["items"]} == {"Roleplay PvP"}
    _assert_told(report, "Sandgraal-Rizzen", source="combat log line")


def _add_log_line(root: Path, guid: str, unit: str, *, newer: bool) -> None:
    """Constructed: a line naming `guid` as `unit` in a log of its own, newer
    or older than the capture's by modification time."""
    logs = root / FOREVER / "Logs"
    stamps = [p.stat().st_mtime for p in logs.glob("WoWCombatLog*.txt")]
    log = logs / "WoWCombatLog-010127_000000.txt"
    log.write_bytes(f'1/1/2027 10:00:00.000  SPELL_CAST_SUCCESS,{guid},"{unit}",0x511\r\n'.encode())
    when = max(stamps) + 60 if newer else min(stamps) - 60
    os.utime(log, (when, when))


@pytest.mark.parametrize(("newer", "realm"), [(True, "Normal"), (False, "Roleplay PvP")])
def test_siblings_log_values_that_differ_give_the_latest_lines_constructed(
    site: Site, root: Path, newer: bool, realm: str
) -> None:
    """The owner: changing realm type changes every character, so the latest
    line holds the current one."""
    other = _second_character(root)
    third = "Player-9999-00000003"
    _sibling_with_realm(root, "Sandgraal-Third", None, guid=third)
    _add_log_line(root, third, "Sandgraal-Third-Normal-US", newer=newer)
    done = run("scopes", "--character", other, "--on", "gear_talents")
    assert done.exit_code == 0, done.output
    report = json.loads(run("--dry-run", "--json").stdout)
    who = "Sandgraal-Third" if newer else "Sandgraal-Rizzen"
    _assert_told(report, who, realm, source="combat log line")
    (packet,) = report["packets"]
    assert {i["character"]["realm"] for i in packet["items"]} == {realm}


def test_the_realm_lines_come_once_and_before_the_question_constructed(
    site: Site, root: Path
) -> None:
    login()
    other = _second_character(root)
    done = run("scopes", "--character", other, "--on", "gear_talents")
    assert done.exit_code == 0, done.output
    said = " ".join(run(stdin="y\n").output.split())
    assert said.count("no realm in its record") == 1
    assert said.index("no realm in its record") < said.index("Send this to")


def test_a_realm_disagreement_comes_before_the_question_constructed(site: Site, root: Path) -> None:
    login()
    shutil.rmtree(root / FOREVER / "Logs")
    _sibling_with_realm(root, "Sandgraal-Other", "Roleplay PvP")
    _sibling_with_realm(root, "Sandgraal-Third", "Normal")
    opt_in("--on", "gear_talents")
    done = run("scopes", "--character", "1/Sandgraal-Other", "--on", "gear_talents")
    assert done.exit_code == 0, done.output
    said = " ".join(run(stdin="y\n").output.split())
    assert said.count("name different realms") == 1
    assert said.index("name different realms") < said.index("Send this to")


def test_the_matches_are_recaps_own_constructed(site: Site) -> None:
    """No stand-in: `wowlab sync` reads the capture's logs through `wowlab
    recap`; a match it sends is one recap shows with a summary."""
    login()
    opt_in("--on", "matches")
    recap = runner.invoke(cli.app, ["recap", "--json"])
    assert recap.exit_code in (0, 1), recap.output
    shown = json.loads(recap.stdout).get("matches", []) if recap.stdout else []
    want = {m["summary"]["match_id"] for m in shown if m.get("summary")}
    report = json.loads(run("--dry-run", "--json").stdout)
    sent = {
        i["match_id"]
        for p in report["packets"] or []
        for i in p["items"]
        if i["type"] == "match" and i["character"] == ME.model_dump()
    }
    mine = {
        m["summary"]["match_id"]
        for m in shown
        if m.get("summary") and m["summary"]["character"] == ME.model_dump()
    }
    assert sent == mine and sent <= want
    # The capture's one battleground had the log off for the match, so recap
    # shows it without a summary; sync sends nothing of it and says why.
    assert len(shown) == 1 and not want
    assert any("realm is not known" in n for n in report["notes"] + report["skipped"])


def _second_character(root: Path) -> str:
    """A second character in the same account: the capture's record copied,
    its GUID changed (constructed). Returns its `--character`."""
    account = root / FOREVER / "WTF" / "Account" / "LABACCOUNTA" / "1"
    other = account / "Sandgraal-Other"
    shutil.copytree(account / "Sandgraal-Rizzen", other)
    lua = other / "SavedVariables" / "WowLab.lua"
    lua.write_bytes(lua.read_bytes().replace(GUID.encode(), b"Player-9999-00000002"))
    return "1/Sandgraal-Other"


@pytest.mark.parametrize("same_name", [True, False], ids=["names-equal", "names-differ"])
def test_another_characters_match_is_never_sent_constructed(
    site: Site, matches: list[syncpacket.MatchSummary], root: Path, same_name: bool
) -> None:
    """Two characters in one account, one opted in: a match recap counted
    for the other is not sent, whatever its name; only the GUID decides."""
    _second_character(root)
    opt_in("--on", "matches")
    mine = constructed_match()
    other_ref = (
        ME
        if same_name
        else syncpacket.CharacterRef(name="Sandgraal-Other", realm="Roleplay PvP", region="us")
    )
    theirs = syncpacket.MatchSummary.model_validate(
        constructed_match(ref=other_ref).model_dump()
        | {
            "started_at": "2026-12-13T21:00:00+00:00",
            "match_id": syncpacket.make_match_id(
                other_ref, "Warsong Gulch", datetime(2026, 12, 13, 21, tzinfo=UTC)
            ),
        }
    )
    matches += [mine, theirs]
    OWNERS[theirs.match_id] = "Player-9999-00000002"
    report = json.loads(run("--dry-run", "--json").stdout)
    sent = [i["match_id"] for p in report["packets"] or [] for i in p["items"]]
    assert sent == [mine.match_id]


def test_matches_need_the_records_guid_constructed(
    site: Site, matches: list[syncpacket.MatchSummary], monkeypatch: pytest.MonkeyPatch
) -> None:
    matches.append(constructed_match())
    opt_in("--on", "matches")
    monkeypatch.setattr(cli, "_identity_guid", lambda record: None)
    report = json.loads(run("--dry-run", "--json").stdout)
    assert report["packets"] is None
    assert any("no GUID in the lab-addon record" in s for s in report["skipped"])


def test_an_item_is_checked_against_its_own_rows_scopes_constructed() -> None:
    """`packets_of` keyed by the opted-in row, not by the item's character:
    a match under a row opted into gear only is refused."""
    match = constructed_match()
    with pytest.raises(sync.SyncError, match="matches"):
        sync.packets_of(
            [match], {"row-a": ["gear_talents"], "row-b": ["matches"]}, owners=["row-a"]
        )
    assert sync.packets_of([match], {"row-b": ["matches"]}, owners=["row-b"])


# ─── reports (M26-11) ────────────────────────────────────────────────────────

REPORTS = Path(__file__).resolve().parents[3] / "web" / "fixtures" / "reports"


def _kind_of(argv: list[str]) -> str:
    """The allowlisted kind an argv runs (the longest that starts it)."""
    found = [k for k in syncpacket.REPORT_KINDS if argv[: len(k.split())] == k.split()]
    return max(found, key=len)


@pytest.fixture
def reports(monkeypatch: pytest.MonkeyPatch) -> Iterator[dict[str, Any]]:
    """The child `wowlab` runs, replaced: each answers with the committed
    fixture's body (`web/fixtures/reports/`; provenance row in
    `web/fixtures/README.md`), or with what a test puts in `over`. Every
    argv run is kept in `argv`."""
    seen: dict[str, Any] = {"argv": [], "over": {}}

    def fake(argv: list[str]) -> tuple[int, str]:
        seen["argv"].append(argv)
        kind = _kind_of(argv)
        if kind in seen["over"]:
            return seen["over"][kind]
        name = kind.replace(" --", "--").replace(" ", "-") + ".json"
        body = json.loads((REPORTS / name).read_text(encoding="utf-8"))["body"]
        return 0, json.dumps(body)

    monkeypatch.setattr(cli, "_run_report", fake)
    yield seen


def test_reports_are_sent_alone_to_sync_reports(site: Site, reports: dict[str, Any]) -> None:
    login()
    opt_in("--on", "reports", "--on", "gear_talents")
    done = run("--yes", "--json")
    assert done.exit_code == 0, done.output
    (ingest,) = ingests(site)
    assert ingest["body"]["packet"]["scopes"] == ["gear_talents"]
    (sent,) = report_calls(site)
    packet = sent["body"]["packet"]
    assert sent["body"]["device_token"] == TOKEN
    assert packet["scopes"] == ["reports"]
    kinds = [i["kind"] for i in packet["items"]]
    assert sorted(kinds) == sorted(k for k in syncpacket.REPORT_KINDS if k != "addons updates")
    assert all(i["character"] == ME.model_dump() for i in packet["items"])
    report = json.loads(done.stdout)
    assert report["results"][-1]["reports"] == len(kinds)
    log = json.loads(run("log", "--json").stdout)
    assert log["entries"][-1]["reports"] == len(kinds)
    assert log["entries"][-1]["scopes"] == ["reports"]
    # Unchanged reports are not sent again, though each run is a new time.
    again = json.loads(run("--yes", "--json").stdout)
    assert again["new"] == 0 and len(report_calls(site)) == 1


def test_reports_need_the_reports_scope(site: Site, reports: dict[str, Any]) -> None:
    login()
    opt_in("--on", "gear_talents")
    assert run("--yes").exit_code == 0
    assert report_calls(site) == [] and reports["argv"] == []


def test_each_report_is_run_for_the_opted_in_character(root: Path, reports: dict[str, Any]) -> None:
    """Each command gets the opted-in row's flavor, account and character
    (the practice trends the game name), the install's root and `--json`;
    `addons updates`, which asks GitHub, is never run, `char twink` runs
    with `--cached-only`, which downloads no game table, and `live recap`
    with `--character-only`, which reads nothing of the crew book."""
    opt_in("--on", "reports")
    done = run("--dry-run", "--json")
    assert done.exit_code == 0, done.output
    runs = {_kind_of(a): a for a in reports["argv"]}
    assert "addons updates" not in runs
    assert "--cached-only" in runs["char twink"]
    assert all("--cached-only" not in a for k, a in runs.items() if k != "char twink")
    assert len(runs) == len(syncpacket.REPORT_KINDS) - 1

    def value(argv: list[str], option: str) -> str | None:
        found = [a.split("=", 1)[1] for a in argv if a.startswith(option + "=")]
        return found[0] if found else None

    for kind, argv in runs.items():
        assert argv[-1] == "--json"
        # Every value is joined to its option: none can be read as one.
        assert all(a.startswith("--") for a in argv[len(kind.split()) :])
        if kind not in (
            "snap list",
            "log practice-trends",
            "market history",
            "snap verify",
            "profile list",
            "mcp log",
            "talents list",
            "looks list",
        ):
            assert value(argv, "--root") == str(root)
    assert value(runs["char show"], "--character") == CHARACTER
    assert value(runs["char show"], "--flavor") == FOREVER
    assert value(runs["log practice-trends"], "--character") == ME.name
    assert "--character-only" in runs["live recap"]
    assert value(runs["live recap"], "--character") == CHARACTER
    assert value(runs["log practice"], "--character") == CHARACTER
    assert value(runs["char kept"], "--account") and not value(runs["char kept"], "--flavor")
    for kind in ("snap verify", "profile list", "mcp log", "talents list", "looks list"):
        assert runs[kind] == [*kind.split(), "--json"]


def test_a_character_not_opted_in_never_reaches_the_kept_report_constructed(
    root: Path, site: Site, reports: dict[str, Any]
) -> None:
    body = json.loads((REPORTS / "char-kept.json").read_text(encoding="utf-8"))["body"]
    (row,) = body["kept"]
    row.update(flavor=FOREVER, account="LABACCOUNTA")
    gone = {**row, "label": "Constructedgone-Rizzen", "first_name": "Constructedgone"}
    body["kept"] = [row, gone]
    reports["over"]["char kept"] = (0, json.dumps(body))
    login()
    opt_in("--on", "reports")
    # `row` was opted in before its folder went; `gone` never was.
    state = sync.read_state()
    earlier = sync.CharacterScopes(
        flavor=FOREVER,
        account="LABACCOUNTA",
        character=f"{row['realm_folder']}/{row['label']}",
        scopes=["reports"],
        set_at="2026-12-01T00:00:00+00:00",
    )
    sync.save_state(state.with_scopes(earlier))
    done = run("--yes", "--json")
    assert done.exit_code == 0, done.output
    sent = [
        i
        for call in report_calls(site)
        for i in call["body"]["packet"]["items"]
        if i["kind"] == "char kept"
    ]
    assert sent
    for item in sent:
        assert [r["label"] for r in item["body"]["kept"]] == [row["label"]]
        assert "Constructedgone" not in json.dumps(item)


def test_the_last_addons_updates_run_is_sent_dated_when_it_ran_constructed(
    root: Path, site: Site, reports: dict[str, Any]
) -> None:
    body = json.loads((REPORTS / "addons-updates.json").read_text(encoding="utf-8"))["body"]
    when = datetime(2026, 12, 1, 8, 30, tzinfo=UTC)
    addonupdates.keep_run(FOREVER, root, body, when)
    login()
    opt_in("--on", "reports")
    done = run("--yes", "--json")
    assert done.exit_code == 0, done.output
    (sent,) = report_calls(site)
    (updates,) = [i for i in sent["body"]["packet"]["items"] if i["kind"] == "addons updates"]
    assert datetime.fromisoformat(updates["synced_at"]) == when
    assert all(_kind_of(a) != "addons updates" for a in reports["argv"])


def test_a_report_is_redacted_and_stripped_of_paths_constructed(
    root: Path, reports: dict[str, Any]
) -> None:
    """A constructed doctor body naming the install, the account folder and
    an email: the packet holds none of them."""
    account = next((root / FOREVER / "WTF" / "Account").iterdir()).name
    body = json.loads((REPORTS / "doctor.json").read_text(encoding="utf-8"))["body"]
    body["install_root"] = str(root)
    body["install_error"] = f"{root}/{FOREVER}/WTF/Account/{account} someone@example.invalid"
    reports["over"]["doctor"] = (0, json.dumps(body))
    opt_in("--on", "reports")
    done = run("--dry-run", "--json")
    assert done.exit_code == 0, done.output
    text = json.dumps(json.loads(done.stdout)["packets"])
    assert str(root) not in text and account not in text
    assert "someone@example.invalid" not in text
    (doctor,) = [
        i for p in json.loads(done.stdout)["packets"] for i in p["items"] if i["kind"] == "doctor"
    ]
    assert doctor["body"]["install_root"] == "<install>"


def test_char_twink_with_no_cached_tables_is_left_out_and_said(
    reports: dict[str, Any],
) -> None:
    """M26-26: the child refuses (exit 3) when its game tables are not
    cached; the sync skips the kind with a note and sends the rest."""
    reports["over"]["char twink"] = (3, "")
    opt_in("--on", "reports")
    report = json.loads(run("--dry-run", "--json").stdout)
    kinds = {i["kind"] for p in report["packets"] for i in p["items"]}
    assert "char twink" not in kinds and "char show" in kinds
    (note,) = [s for s in report["skipped"] if "reports were not sent" in s]
    assert "the gear upgrades still missing (the game's item data is not downloaded yet" in note


def test_a_report_that_cannot_be_read_is_left_out_and_said(reports: dict[str, Any]) -> None:
    reports["over"]["doctor"] = (2, "")
    reports["over"]["snap list"] = (0, '{"not": "a snap list"}')
    opt_in("--on", "reports")
    report = json.loads(run("--dry-run", "--json").stdout)
    kinds = {i["kind"] for p in report["packets"] for i in p["items"]}
    assert "doctor" not in kinds and "snap list" not in kinds and "char show" in kinds
    (note,) = [s for s in report["skipped"] if "reports were not sent" in s]
    assert "doctor (exit 2, no report)" in note
    assert "snap list (a report the site does not take)" in note


def test_a_report_command_runs_as_a_child_wowlab(
    root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The real runner: a child `wowlab` with stdin closed, its home moved
    under `tmp_path` so it reads and writes nothing of the machine's."""
    for name in ("HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "XDG_DATA_HOME"):
        monkeypatch.setenv(name, str(tmp_path / "childhome"))
    before = tree(root)
    code, out = cli._run_report(
        ["addons", "list", "--flavor", FOREVER, "--root", str(root), "--json"]
    )
    assert code == 0
    assert isinstance(json.loads(out), dict)
    assert tree(root) == before


@pytest.mark.parametrize("exe", ["", "python3", "bin/python"], ids=["empty", "name", "relative"])
def test_no_report_runs_without_an_absolute_interpreter_constructed(
    exe: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Security review of M26-11: the child is this interpreter by absolute
    path, never a name looked up on PATH; anything else refuses, and no
    process is started."""
    import subprocess

    started: list[object] = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: started.append(a))
    monkeypatch.setattr(sys, "executable", exe)
    with pytest.raises(sync.SyncError, match="absolute path"):
        cli._run_report(["snap", "list", "--json"])
    assert started == []


def test_a_sync_with_reports_refuses_without_an_absolute_interpreter_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    login()
    opt_in("--on", "reports")
    monkeypatch.setattr(sys, "executable", "")
    done = run("--yes", "--json")
    assert done.exit_code != 0
    assert report_calls(site) == [] and ingests(site) == []


# A constructed `sitecustomize`, put first on the children's import path:
# every socket a child opens, and every name it looks up, is written to the
# file `WOWLAB_TEST_NET_LOG` names and refused. Each child also leaves a file
# of its own in the folder `WOWLAB_TEST_NET_LOADED` names: children run at
# once, and on Windows their appends to one shared file overwrite each other.
_NO_NETWORK = """
import os, socket, tempfile
_log = os.environ["WOWLAB_TEST_NET_LOG"]
os.close(tempfile.mkstemp(dir=os.environ["WOWLAB_TEST_NET_LOADED"])[0])
def _refuse(*args, **kwargs):
    with open(_log, "a", encoding="utf-8") as f:
        f.write(repr(args[:2]) + "\\n")
    raise OSError("no network in a sync's report (test)")
socket.socket.connect = _refuse
socket.socket.connect_ex = _refuse
socket.create_connection = _refuse
socket.getaddrinfo = _refuse
"""


@pytest.mark.parametrize("cached", [False, True], ids=["empty-cache", "filled-cache"])
def test_no_report_a_sync_runs_asks_the_network(
    root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, cached: bool
) -> None:
    """Security review of M26-11: every kind a sync runs, run for real
    through `_run_report` with an empty user data folder (so no game table
    is cached) and the network refused in the child, makes no request and
    still prints its report."""
    hook = tmp_path / "nonet"
    hook.mkdir()
    (hook / "sitecustomize.py").write_text(_NO_NETWORK, encoding="utf-8")
    log = tmp_path / "net.log"
    monkeypatch.setenv("PYTHONPATH", str(hook))
    monkeypatch.setenv("WOWLAB_TEST_NET_LOG", str(log))
    loaded = tmp_path / "net.loaded"
    loaded.mkdir()
    monkeypatch.setenv("WOWLAB_TEST_NET_LOADED", str(loaded))
    _user_dirs.redirect_user_dirs(monkeypatch, tmp_path / "emptyhome", separate=False)
    row = sync.CharacterScopes(
        flavor=FOREVER, account=_account(root), character=CHARACTER, scopes=["reports"], set_at="t"
    )
    printed: list[str] = []

    def run_and_keep(argv: list[str]) -> tuple[int, str]:
        code, out = cli._run_report(argv)
        if out.strip().startswith("{") and code != 3:  # 3: refused, its error printed
            printed.append(_kind_of(argv))
        return code, out

    if cached:
        _cache_twink_tables()
    items, notes = cli._sync_reports(row, ME, root, run_and_keep)
    assert not log.exists() or log.read_text(encoding="utf-8") == ""
    if cached:
        assert sorted(printed) == sorted(cli._REPORT_RUN), notes
        assert "char twink" in [i.kind for i in items]
    else:
        # M26-26: nothing cached, so `char twink` is refused, not downloaded.
        assert sorted(printed) == sorted(k for k in cli._REPORT_RUN if k != "char twink")
        assert any(
            "the gear upgrades still missing (the game's item data is not downloaded yet" in n
            for n in notes
        )
        assert "char twink" not in [i.kind for i in items]
    # The hook ran in every child: one file per process started.
    assert len(list(loaded.iterdir())) >= len(cli._REPORT_RUN)
    assert items


def _cache_twink_tables() -> None:
    """Put the recorded tables of the capture's build in the (redirected)
    user data folder the children read; the same files a download makes."""
    from wowlab_core import twink

    wago = FIXTURES / "wago"
    build = "1.60.1.70888"
    folder = _REAL_USER_DATA_PATH("wowlab") / "gamedata" / "tables" / build
    folder.mkdir(parents=True, exist_ok=True)
    for name in twink.TABLES:
        whole = wago / f"{name}.{build}.csv"
        src = whole if whole.is_file() else wago / f"{name}.{build}.subset.csv"
        shutil.copy2(src, folder / f"{name}.csv")


def _account(root: Path) -> str:
    return next((root / FOREVER / "WTF" / "Account").iterdir()).name


def test_a_child_that_prints_too_much_is_stopped_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Security review of M26-11: output past the cap stops the child; the
    report is left out as too large."""
    monkeypatch.setattr(cli, "_REPORT_OUTPUT_CAP", 1024)
    script = tmp_path / "loud.py"
    script.write_text("import sys\nwhile True: sys.stdout.write('x' * 4096)\n", encoding="utf-8")
    monkeypatch.setattr(cli, "_wowlab_argv", lambda: [sys.executable, str(script)])
    assert cli._run_report([]) == (cli._REPORT_TOO_LARGE, "")


def test_a_child_that_does_not_finish_is_stopped_constructed(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(cli, "_REPORT_TIMEOUT_S", 0.5)
    script = tmp_path / "slow.py"
    script.write_text("import time\ntime.sleep(60)\n", encoding="utf-8")
    monkeypatch.setattr(cli, "_wowlab_argv", lambda: [sys.executable, str(script)])
    assert cli._run_report([]) == (cli._REPORT_TIMED_OUT, "")


def test_too_large_and_timed_out_reports_are_named(reports: dict[str, Any]) -> None:
    reports["over"]["doctor"] = (cli._REPORT_TOO_LARGE, "")
    reports["over"]["snap list"] = (cli._REPORT_TIMED_OUT, "")
    opt_in("--on", "reports")
    report = json.loads(run("--dry-run", "--json").stdout)
    (note,) = [s for s in report["skipped"] if "reports were not sent" in s]
    assert "doctor (too large)" in note and "snap list (did not finish in time)" in note


_CREW_REF = syncpacket.CharacterRef(region="us", realm="Constructedrealm", name="Constructeda")


def _crew_bodies() -> list[tuple[str, str, dict[str, Any]]]:
    """Constructed: a book of no players, as `crewsync.build` returns it."""
    from wowlab_core import crewsync

    page = crewsync.CrewListBody(
        page=1,
        pages=1,
        total=0,
        cut=0,
        players=[],
        keep=[crewsync.CrewRef(kind="crew list", subject="1")],
    ).model_dump(mode="json")
    return [("crew list", "1", page)]


def _sent(site: Site, function: str) -> int:
    return [r["url"].rsplit("/", 1)[-1] for r in site.requests].count(function)


def test_a_book_empty_in_the_shown_run_is_shown_before_it_goes_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "gear-talents", "--on", "crew")
    book: list[tuple[str, str, dict[str, Any]]] = []
    monkeypatch.setattr(crewsync, "build", lambda *a, **k: list(book))
    first = run("--yes", "--json")
    assert first.exit_code == 0, first.output
    state = sync.read_state()
    assert state.shown is True and state.crew_shown == []  # nothing of the book was seen
    # The companion's matches go on: it never carries the book.
    run_companion = cli._cmd_companion._one_pass(None, None)
    assert not run_companion.stop
    book.extend(_crew_bodies())
    refused = run("--json")
    assert refused.exit_code == 2 and "what the packet holds" in refused.output
    assert _sent(site, "sync_crew") == 0
    second = run(stdin="y\n")
    assert second.exit_code == 0, second.output
    assert "crew book: 0 players" in second.output  # listed before it went
    assert _sent(site, "sync_crew") == 1
    assert len(sync.read_state().crew_shown) == 1


def test_crew_turned_on_during_a_send_is_shown_next_time_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "gear-talents")
    monkeypatch.setattr(crewsync, "build", lambda *a, **k: _crew_bodies())
    real = sync.ingest

    def turn_on(*a: Any, **k: Any) -> Any:
        state = sync.read_state()
        (row,) = state.characters
        sync.save_state(state.with_scopes(row.model_copy(update={"scopes": [*row.scopes, "crew"]})))
        monkeypatch.setattr(sync, "ingest", real)
        return real(*a, **k)

    monkeypatch.setattr(sync, "ingest", turn_on)
    assert run("--yes").exit_code == 0
    assert _sent(site, "sync_crew") == 0 and sync.read_state().crew_shown == []
    refused = run("--json")
    assert refused.exit_code == 2 and _sent(site, "sync_crew") == 0


def test_a_crew_book_left_out_by_flavor_is_not_counted_as_shown_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "gear-talents")
    state = sync.read_state()
    (row,) = state.characters
    # Constructed: a second flavor's character, opted into crew.
    other = row.model_copy(update={"flavor": "_constructed_", "scopes": ["crew"]})
    sync.save_state(state.with_scopes(other))
    monkeypatch.setattr(crewsync, "build", lambda *a, **k: _crew_bodies())
    done = run("--flavor", FOREVER, "--yes")
    assert done.exit_code == 0, done.output
    state = sync.read_state()
    assert state.shown is True and state.crew_shown == []


def test_crew_turned_on_for_a_second_character_during_a_send_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "crew")
    (row,) = sync.read_state().characters
    book = (row.flavor, row.account)
    # Constructed: this account's book was shown before, so the run asks nothing.
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "crew_shown": [book]}))
    matches = crewsync.CrewMatchesBody(total=0, cut=0, matches=[]).model_dump(mode="json")
    bodies = [*_crew_bodies(), ("crew matches", "", matches)]
    monkeypatch.setattr(crewsync, "build", lambda *a, **k: list(bodies))
    monkeypatch.setattr(syncpacket, "MAX_ITEMS", 1)  # one item a packet

    def second_character_turns_crew_on() -> None:
        # What `sync scopes --on crew` leaves for another character of the account.
        state = sync.read_state()
        other = row.model_copy(update={"character": "Constructed/Second"})
        sync.save_state(state.with_scopes(other).model_copy(update={"crew_shown": []}))

    site.on_crew = second_character_turns_crew_on
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert _sent(site, "sync_crew") == 1  # nothing more: the book is shown again first
    assert "crew scope was turned on" in done.output
    state = sync.read_state()
    assert state.crew_shown == [] and len(state.characters) == 2
    refused = run("--json")
    assert refused.exit_code == 2 and _sent(site, "sync_crew") == 1


def test_an_empty_book_is_sent_only_for_what_this_site_was_sent_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "crew")
    asked: list[bool] = []

    def build(*a: Any, **k: Any) -> list[Any]:
        asked.append(k["emptied"])
        return _crew_bodies()

    monkeypatch.setattr(crewsync, "build", build)
    assert run("--yes").exit_code == 0  # the book goes to this site
    assert run("--yes").exit_code == 0
    assert asked == [False, True]
    # Constructed: the same memory, but under another site's address.
    state = sync.read_state()
    ((_, items),) = state.sent.items()
    sync.save_state(state.model_copy(update={"sent": {"https://other.invalid": items}}))
    assert run("--yes").exit_code == 0
    assert asked == [False, True, False]


def test_turning_crew_on_again_shows_the_book_again_constructed() -> None:
    opt_in("--on", "crew")
    (row,) = sync.read_state().characters
    book = (row.flavor, row.account)
    sync.save_state(sync.read_state().model_copy(update={"shown": True, "crew_shown": [book]}))
    opt_in("--on", "crew", "--on", "matches")
    assert sync.read_state().crew_shown == [book]  # already on: nothing new
    opt_in("--off", "crew")
    opt_in("--on", "crew")
    assert sync.read_state().crew_shown == []
    assert sync.read_state().shown is True  # the companion's matches go on


def test_crew_turned_off_between_two_crew_packets_sends_nothing_more_constructed(
    site: Site, monkeypatch: pytest.MonkeyPatch
) -> None:
    from wowlab_core import crewsync

    login()
    opt_in("--on", "crew")
    ref = syncpacket.CharacterRef(region="us", realm="Constructedrealm", name="Constructeda")
    page = crewsync.CrewListBody(
        page=1,
        pages=1,
        total=0,
        cut=0,
        players=[],
        keep=[crewsync.CrewRef(kind="crew list", subject="1")],
    ).model_dump(mode="json")
    matches = crewsync.CrewMatchesBody(total=0, cut=0, matches=[]).model_dump(mode="json")
    items = [
        syncpacket.make_crew_item(kind, subject, ref, body, install_root="/constructed/install")
        for kind, subject, body in (("crew list", "1", page), ("crew matches", "", matches))
    ]
    monkeypatch.setattr(cli, "_sync_items", lambda *a, **k: (list(items), []))
    monkeypatch.setattr(syncpacket, "MAX_ITEMS", 1)  # one item a packet

    def turn_off() -> None:
        state = sync.read_state()
        (row,) = state.characters
        sync.save_state(state.with_scopes(row.model_copy(update={"scopes": ["matches"]})))

    site.on_crew = turn_off
    done = run("--yes")
    assert done.exit_code == 0, done.output
    assert [r["url"].rsplit("/", 1)[-1] for r in site.requests].count("sync_crew") == 1
    state = sync.read_state()
    (row,) = state.characters
    assert row.scopes == ["matches"]  # the opt-out stays on disk
    assert len(state.crew_sent_of(ref)) == 1


def test_constructed_the_shown_packet_says_level_unknown(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """M26-42: a match sent with no level is named in what the player is shown."""
    from test_syncpacket import constructed_match, constructed_packet

    from wowlab_core.cli import _cmd_sync

    for over, expected in (({}, False), ({"bracket": None, "level": None}, True)):
        packet = syncpacket.SyncPacket.model_validate(
            constructed_packet(items=[constructed_match(**over)], scopes=["matches"])
        )
        _cmd_sync._packet_lines([packet])
        assert ("Level unknown:" in capsys.readouterr().out) is expected

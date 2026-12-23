"""Tests for the `reports` scope of `battlehoned.syncpacket` (M26-11).

The allowlist (every kind is a read command of the CLI whose help names the
model, no `crew` command is allowed, and no allowlisted model reaches a crew
book model), the redaction of account-level identifiers (ADR-0032 as amended
2026-11-23), the body's checks, and the packet rules for the scope.

The report bodies are `web/fixtures/reports/*.json`, the outputs of the
commands on the captured install `fixtures/macos-70888/`
(`scripts/gen_report_fixtures.py`, provenance row in `web/fixtures/README.md`).
What a test adds to one (an address, a GUID, a home folder, a path, a
padding string) is constructed, and its test id says so. `make_report_item`
builds its redactor and path sanitizer from the process's home, login and
user folders, so the `player` fixture points them into `tmp_path` and names
a constructed login; no test reads the machine's own.
"""

from __future__ import annotations

import dataclasses
import json
import types
import typing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import typer
from _user_dirs import redirect_user_dirs
from pydantic import BaseModel, ValidationError

from battlehoned import cli, redact, syncpacket
from battlehoned.syncpacket import (
    MAX_REPORT_BYTES,
    REPORT_KINDS,
    REPORT_MODELS,
    CharacterRef,
    PathSanitizer,
    ReportItem,
    SyncPacket,
    holds_path,
    make_report_item,
    report_command,
    report_model,
    report_schema_version,
)

ROOT = Path(__file__).resolve().parents[3]
REPORTS = ROOT / "web" / "fixtures" / "reports"
ME = CharacterRef(name="Constructedtwink", realm="Constructed Realm", region="us")
WHEN = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
CREW_MODULES = ("crewbook", "crewdb", "crewedit", "crewchat", "crewcount", "_cmd_crew")


LOGIN = "constructedlogin"
ACCOUNT = "CONSTRUCTEDACCT"


@dataclasses.dataclass
class Player:
    home: Path
    root: Path  # the install, `<home>/Games/World of Warcraft` (not created)
    data: Path  # battlehoned's user data directory


@pytest.fixture
def player(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Player:
    home = tmp_path / LOGIN
    home.mkdir()
    redirect_user_dirs(monkeypatch, home)
    for name in ("USER", "LOGNAME", "USERNAME"):
        monkeypatch.setenv(name, LOGIN)
    import platformdirs

    return Player(
        home, home / "Games" / "World of Warcraft", platformdirs.user_data_path("battlehoned")
    )


def validate(kind: str, body: dict[str, Any]) -> ReportItem:
    """`body` as a `ReportItem`, with no pass run on it."""
    return ReportItem.model_validate(
        {
            "kind": kind,
            "character": ME,
            "schema_version": report_schema_version(kind),
            "synced_at": WHEN,
            "body": body,
        }
    )


def fixture(kind: str) -> dict[str, Any]:
    """The committed report body of `kind`."""
    item = json.loads(
        (REPORTS / (kind.replace(" --", "--").replace(" ", "-") + ".json")).read_text(
            encoding="utf-8"
        )
    )
    body: dict[str, Any] = item["body"]
    return body


def _leaves() -> dict[str, Any]:
    """Every command of the CLI, as `"snap show"` -> its Click command."""
    found: dict[str, Any] = {}

    def walk(command: Any, path: tuple[str, ...]) -> None:
        children = getattr(command, "commands", None)
        if children:
            for name, child in children.items():
                walk(child, (*path, name))
        else:
            found[" ".join(path)] = command

    walk(typer.main.get_command(cli.app), ())
    return found


def _help_model(command: Any) -> str:
    """The first model the command's help names after the form feed ("JSON: X.")."""
    tail = str(command.help or "").split("\f", 1)[1]
    return tail.split("JSON:", 1)[1].strip().split()[0].rstrip(".,;")


def _command(kind: str) -> str:
    """`sv list --orphans` -> `sv list`; `char twink` -> `char upgrades`."""
    return report_command(kind).split(" --", 1)[0]


# --- the allowlist ---


def test_kinds_and_models_are_the_same_list() -> None:
    assert list(REPORT_MODELS) == list(REPORT_KINDS)
    assert len(set(REPORT_KINDS)) == len(REPORT_KINDS) == 41
    for kind, where in REPORT_MODELS.items():
        model = report_model(kind)
        assert f"{model.__module__}:{model.__qualname__}" == where


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_each_kind_is_a_command_whose_help_names_its_model(kind: str) -> None:
    command = _leaves()[_command(kind)]
    assert _help_model(command).rsplit(".", 1)[-1] == report_model(kind).__name__


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_each_kind_is_a_read_command(kind: str) -> None:
    params = {p.name for p in _leaves()[_command(kind)].params}
    assert "json_out" in params
    # A kind's flags are options of its command.
    for flag in kind.split(" --")[1:]:
        assert flag in params
    # `binds coach --apply` and `doctor --yes` change files; a synced run
    # passes neither (`binds coach`'s report is then the plan,
    # BindsCoachReport, never ProposalApplyReport).
    if kind not in ("binds coach", "doctor"):
        assert "yes" not in params and "apply" not in params


def test_no_crew_command_is_allowed() -> None:
    crew = sorted(name for name in _leaves() if name.split()[0] == "crew")
    assert len(crew) >= 8
    for kind in crew:
        assert kind not in REPORT_KINDS
        with pytest.raises(ValidationError):
            ReportItem.model_validate(
                {
                    "kind": kind,
                    "character": ME,
                    "schema_version": "0" * 16,
                    "synced_at": WHEN,
                    "body": {},
                }
            )
        with pytest.raises(KeyError):
            report_model(kind)


@pytest.mark.parametrize("kind", ["sv dump", "char list", "doctor --redact", "", "Char Show"])
def test_constructed_kind_outside_the_list_is_refused(kind: str, player: Player) -> None:
    with pytest.raises(ValidationError):
        make_report_item(kind, ME, {}, install_root=player.root, synced_at=WHEN)


def _models_reached(model: type[BaseModel]) -> set[type[BaseModel]]:
    seen: set[type[BaseModel]] = set()
    todo: list[Any] = [model]
    while todo:
        hint = todo.pop()
        if isinstance(hint, type) and issubclass(hint, BaseModel):
            if hint in seen:
                continue
            seen.add(hint)
            todo += [field.annotation for field in hint.model_fields.values()]
            continue
        origin = typing.get_origin(hint)
        if origin is typing.Annotated:
            todo.append(typing.get_args(hint)[0])
        elif origin is not None or isinstance(hint, types.UnionType):
            todo += list(typing.get_args(hint))
    return seen


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_no_allowlisted_report_reaches_a_crew_book_model(kind: str) -> None:
    for model in _models_reached(report_model(kind)):
        module = model.__module__.rsplit(".", 1)[-1]
        assert module not in CREW_MODULES, (kind, model.__qualname__, model.__module__)


def test_schema_versions_are_short_digests_of_the_models() -> None:
    versions = {kind: report_schema_version(kind) for kind in REPORT_KINDS}
    assert all(len(v) == 16 and set(v) <= set("0123456789abcdef") for v in versions.values())
    # One version per model: the three `sv list` kinds share theirs.
    models = {REPORT_MODELS[kind] for kind in REPORT_KINDS}
    assert len(set(versions.values())) == len(models) == len(REPORT_KINDS) - 2
    assert versions["sv list"] == versions["sv list --orphans"] == versions["sv list --unreadable"]
    assert report_schema_version("doctor") == report_schema_version("doctor")


# --- the body ---


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_each_committed_fixture_is_a_valid_report(kind: str, player: Player) -> None:
    assert validate(kind, fixture(kind)).body == fixture(kind)
    # `char kept` keeps only the characters named as opted in.
    opted_in = {
        (r["flavor"], r["account"], f"{r['realm_folder']}/{r['label']}")
        for r in fixture(kind).get("kept", [])
    }
    item = make_report_item(
        kind, ME, fixture(kind), install_root=player.root, synced_at=WHEN, opted_in=opted_in
    )
    assert item.body == fixture(kind)  # nothing left to replace
    dumped = item.model_dump(mode="json")
    assert ReportItem.model_validate(dumped) == item
    assert dumped["synced_at"] == "2026-12-14T12:00:00Z"


def test_constructed_body_off_its_model_is_refused() -> None:
    with pytest.raises(ValidationError, match="is not a 'snap list' report"):
        validate("snap list", fixture("snap list") | {"constructed_extra": 1})
    with pytest.raises(ValidationError, match="is not a 'doctor' report"):
        validate("doctor", fixture("snap list"))


def test_constructed_stale_schema_version_is_refused() -> None:
    with pytest.raises(ValidationError, match="schema_version"):
        ReportItem.model_validate(
            {
                "kind": "snap list",
                "character": ME,
                "schema_version": "0" * 16,
                "synced_at": WHEN,
                "body": fixture("snap list"),
            }
        )


def _padded(size: int) -> dict[str, Any]:
    """The `snap list` fixture, its label padded so the body is `size` bytes."""
    body = fixture("snap list")
    body["snapshots"][0]["label"] = ""
    body["snapshots"][0]["label"] = "x" * (size - syncpacket.body_bytes(body))
    assert syncpacket.body_bytes(body) == size
    return body


def test_constructed_body_at_the_cap_is_taken_and_one_byte_over_refused() -> None:
    validate("snap list", _padded(MAX_REPORT_BYTES))
    with pytest.raises(ValidationError, match="bytes, over"):
        validate("snap list", _padded(MAX_REPORT_BYTES + 1))


@pytest.mark.parametrize(
    ("label", "value", "spelled"),
    [
        ("constructed-ints", {"a": [1, -2, 0]}, '{"a": [1, -2, 0]}'),
        ("constructed-text", {"é": 'x\n"y\u0001'}, '{"é": "x\\n\\"y\\u0001"}'),
        ("constructed-literals", [True, False, None], "[true, false, null]"),
        ("constructed-small-float", [1e-07], "[0.0000001]"),
        ("constructed-large-float", [1.5e20], "[150000000000000000000]"),
        ("constructed-plain-float", [1.0, 0.25, -3.5], "[1.0, 0.25, -3.5]"),
        ("constructed-empty", {"a": {}, "b": []}, '{"a": {}, "b": []}'),
    ],
)
def test_body_bytes_spells_as_postgres_does(label: str, value: Any, spelled: str) -> None:
    # What Postgres 17 prints for each (checked against the server in
    # tests/web/test_sync_migration.py).
    assert syncpacket._jsonb_size(value) == len(spelled.encode("utf-8"))


@pytest.mark.parametrize("where", ["value", "key"])
def test_constructed_nul_is_refused_and_replaced(where: str, player: Player) -> None:
    # Code review: Postgres's jsonb rejects U+0000, so the site would refuse
    # the whole packet; the model refuses it, `make_report_item` replaces it.
    body = fixture("binds coach")
    if where == "value":
        body["unseen"] = "constructed\x00text"
    else:
        body["costs"]["table"]["keys"]["constructed\x00key"] = 1
    with pytest.raises(ValidationError, match="U\\+0000") as error:
        validate("binds coach", body)
    assert "constructed" not in str(error.value)
    item = make_report_item("binds coach", ME, body, install_root=player.root)
    text = json.dumps(item.body, ensure_ascii=False)
    assert "\x00" not in text and "constructed\ufffd" in text


def test_addons_list_over_the_cap_loses_only_the_toc_documents_constructed() -> None:
    """M26-38: the owner's real `addons list` was 2 MiB (every line of every
    TOC), so the whole report was left out of a sync. The synced copy drops
    each TOC's `document`; the rest, which the Addons page reads, stays."""
    body = fixture("addons list")
    line = body["addons"][0]["tocs"][0]["document"]["lines"][0]
    for toc in body["addons"][0]["tocs"]:
        toc["document"]["lines"] = [line] * 3000
    assert syncpacket.body_bytes(body) > MAX_REPORT_BYTES
    item = make_report_item("addons list", ME, body, install_root="/nowhere")
    assert syncpacket.body_bytes(item.body) <= MAX_REPORT_BYTES
    assert item.body["sources"] == body["sources"] and item.body["sizes"] == body["sizes"]
    assert [a["name"] for a in item.body["addons"]] == [a["name"] for a in body["addons"]]
    assert all(t["document"] is None for a in item.body["addons"] for t in a["tocs"])


@pytest.mark.parametrize("number", [float("nan"), float("inf"), float("-inf")])
def test_constructed_number_that_is_not_finite_is_refused(number: float) -> None:
    body = fixture("char pvp")
    body["world_kills"] = number
    with pytest.raises(ValidationError, match="not finite"):
        validate("char pvp", body)


# --- errors never show the body (security review L1) ---

SECRET = "CONSTRUCTEDSECRETVALUE"


@pytest.mark.parametrize(
    "build",
    [
        "report-extra-key",
        "report-wrong-type",
        "packet-extra-key",
        "packet-crew-kind",
        "packet-bad-character",
    ],
)
def test_constructed_errors_hold_no_body_value_or_key(build: str) -> None:
    body = fixture("macros list")
    item = {
        "type": "report",
        "kind": "macros list",
        "character": {"name": "Constructeda", "realm": "Constructed Realm", "region": "us"},
        "schema_version": report_schema_version("macros list"),
        "synced_at": "2026-12-14T00:00:00Z",
        "body": body,
    }
    if build == "report-extra-key":
        body[SECRET + "KEY"] = SECRET
    elif build == "report-wrong-type":
        body["account"] = {SECRET + "KEY": SECRET}
    elif build == "packet-extra-key":
        body[SECRET + "KEY"] = SECRET
    elif build == "packet-crew-kind":
        item["kind"] = "crew list"
        item["body"] = {SECRET + "KEY": SECRET}
    else:
        item["character"] = {"name": SECRET, "realm": "", "region": "xx"}
    with pytest.raises(ValidationError) as error:
        if build.startswith("report"):
            ReportItem.model_validate(item)
        else:
            SyncPacket.model_validate(
                {"client_version": "1", "scopes": ["reports"], "items": [item]}
            )
    text = str(error.value)
    assert SECRET not in text and "input_value" not in text


# --- redaction (ADR-0032 as amended 2026-11-23) ---


def _hostile_snap_list(player: Player) -> dict[str, Any]:
    """The `snap list` fixture with constructed identifiers in its text."""
    body = fixture("snap list")
    row = body["snapshots"][0]
    row["install_root"] = str(player.root)
    row["label"] = (
        f"constructed: {ACCOUNT} wrote constructed.player@example.invalid as "
        "Constructed#12345, Player-1234-0ABCDEF0 and BNetAccount-1-00AB"
    )
    row["flavor_folder"] = f"WTF/Account/{ACCOUNT}"
    return body


def test_constructed_identifiers_are_redacted(player: Player) -> None:
    item = make_report_item(
        "snap list", ME, _hostile_snap_list(player), install_root=player.root, accounts=[ACCOUNT]
    )
    text = json.dumps(item.body)
    for leak in (ACCOUNT, LOGIN, "example.invalid", "#12345", "Player-", "BNetAccount"):
        assert leak not in text
    row = item.body["snapshots"][0]
    assert row["install_root"] == "<install>"
    assert row["flavor_folder"] == "WTF/Account/<ACCOUNT>"
    for placeholder in ("<ACCOUNT>", "<EMAIL>", "<BATTLETAG>", "<GUID>"):
        assert placeholder in row["label"]
    # Character and realm names stay (ADR-0032 as amended).
    assert item.character == ME


def test_constructed_account_folders_of_the_install_are_redacted(player: Player) -> None:
    # Security review L2: the caller names only the install; the account
    # folders are found in it, as `advice.redactor` finds them.
    account = player.root / "_forever_" / "WTF" / "Account" / "CONSTRUCTEDFOUND"
    account.mkdir(parents=True)
    (player.root / "_forever_" / ".flavor.info").write_text("Product Flavor\nwowf\n")
    (player.root / ".build.info").write_text(
        (ROOT / "lab/core/tests/fixtures/macos-70888/.build.info").read_text()
    )
    body = fixture("snap list")
    body["snapshots"][0]["label"] = "constructed CONSTRUCTEDFOUND"
    item = make_report_item("snap list", ME, body, install_root=player.root)
    assert item.body["snapshots"][0]["label"] == "constructed <ACCOUNT>"


@pytest.mark.parametrize(
    "label",
    [
        "constructed.player@example.invalid",
        "Constructed#12345",
        "Player-1234-0ABCDEF0",
        "BNetAccount-1-00AB",
    ],
)
def test_constructed_unredacted_identifier_is_refused(label: str) -> None:
    body = fixture("snap list")
    body["snapshots"][0]["label"] = label
    with pytest.raises(ValidationError, match="account-level identifier") as error:
        validate("snap list", body)
    assert label not in str(error.value)


def test_constructed_identifier_in_a_key_is_redacted(player: Player) -> None:
    body = fixture("binds coach")
    body["costs"]["table"]["keys"]["constructed.player@example.invalid"] = 1
    with pytest.raises(ValidationError, match="account-level identifier"):
        validate("binds coach", body)
    item = make_report_item("binds coach", ME, body, install_root=player.root)
    assert "<EMAIL>" in item.body["costs"]["table"]["keys"]


def test_redaction_does_not_change_the_callers_body(player: Player) -> None:
    body = _hostile_snap_list(player)
    before = json.dumps(body)
    make_report_item("snap list", ME, body, install_root=player.root, accounts=[ACCOUNT])
    assert json.dumps(body) == before


# --- the packet ---


def _item(kind: str = "snap list") -> ReportItem:
    return validate(kind, fixture(kind))


def test_reports_packet_validates_and_round_trips() -> None:
    packet = SyncPacket(
        client_version="0.7.0", scopes=["reports"], items=[_item(), _item("doctor")]
    )
    again = SyncPacket.model_validate_json(packet.model_dump_json())
    assert again == packet
    assert [item.type for item in again.items] == ["report", "report"]


def test_report_needs_the_reports_scope() -> None:
    with pytest.raises(ValidationError, match="reports"):
        SyncPacket(client_version="0.7.0", scopes=["matches"], items=[_item()])


def test_reports_scope_travels_alone() -> None:
    with pytest.raises(ValidationError, match="alone"):
        SyncPacket(client_version="0.7.0", scopes=["reports", "matches"], items=[_item()])
    snapshot = syncpacket.CharacterSnapshot(
        character=ME, taken_at=WHEN, level=29, class_name="WARRIOR"
    )
    with pytest.raises(ValidationError, match="not a report"):
        SyncPacket(client_version="0.7.0", scopes=["reports"], items=[snapshot])


def test_the_other_scopes_still_work_without_reports() -> None:
    snapshot = syncpacket.CharacterSnapshot(
        character=ME, taken_at=WHEN, level=29, class_name="WARRIOR"
    )
    packet = SyncPacket(
        client_version="0.7.0", scopes=["matches", "gear_talents", "binds_macros"], items=[snapshot]
    )
    assert SyncPacket.model_validate_json(packet.model_dump_json()) == packet


def test_report_body_is_private_and_marked_for_the_generator() -> None:
    assert syncpacket.private_fields()["ReportItem"] == ["body"]
    schema = SyncPacket.model_json_schema(mode="serialization")
    body = schema["$defs"]["ReportItem"]["properties"]["body"]
    assert body["x-private"] is True and body["x-report-body"] is True


# --- sv list's three kinds ---


@pytest.mark.parametrize(
    ("kind", "flags"),
    [
        ("sv list", (False, False)),
        ("sv list --orphans", (True, False)),
        ("sv list --unreadable", (False, True)),
    ],
)
def test_sv_list_kind_must_match_the_bodys_flags(kind: str, flags: tuple[bool, bool]) -> None:
    body = fixture(kind)
    assert (body["orphans"], body["unreadable"]) == flags
    validate(kind, body)
    for other in ("sv list", "sv list --orphans", "sv list --unreadable"):
        if other != kind:
            with pytest.raises(ValidationError, match="flags"):
                validate(other, body)


# --- char pvp: no rating and no note (security review L4) ---


def test_char_pvp_holds_no_rating_or_note() -> None:
    reached = _models_reached(report_model("char pvp"))
    for model in reached:
        for name in model.model_fields:
            if model is report_model("char pvp") and name == "notes":
                continue  # battlehoned's own standing notes: fixed text, below
            assert "rating" not in name.lower() and "note" not in name.lower(), (model, name)
    # The standing notes are battlehoned's words, not the crew book's notes.
    from battlehoned.cli import _cmd_charpvp

    assert fixture("char pvp")["notes"] == list(_cmd_charpvp._PVP_NOTES)


# --- paths (ADR-0050 decision 6; security review H1, M1, L3) ---

HOME = "/Users/constructedlogin"
INSTALL_ROOT = f"{HOME}/Games/World of Warcraft"
DATA = f"{HOME}/Library/Application Support/battlehoned"


def _sanitizer(**over: Any) -> PathSanitizer:
    replace = redact.Redactor(accounts=[ACCOUNT], users=[LOGIN], homes=[HOME])
    return PathSanitizer(
        INSTALL_ROOT,
        flavor_folders=["_forever_"],
        others=[DATA, HOME],
        replace=over.get("replace", replace),
    )


def _clean(text: str) -> str:
    """As `make_report_item` runs them: the redactor, then the sanitizer."""
    replace = redact.Redactor(accounts=[ACCOUNT], users=[LOGIN], homes=[HOME])
    return _sanitizer()(replace(text))


@pytest.mark.parametrize(
    ("label", "text", "expected"),
    [
        ("constructed-root", INSTALL_ROOT, "<install>"),
        ("constructed-root-slash", INSTALL_ROOT + "/", "<install>"),
        ("constructed-flavor", f"{INSTALL_ROOT}/_forever_", "_forever_"),
        (
            "constructed-addon",
            f"{INSTALL_ROOT}/_forever_/Interface/AddOns/Questie",
            "Interface/AddOns/Questie",
        ),
        ("constructed-wtf", f"{INSTALL_ROOT}/_forever_/WTF/Config.wtf", "WTF/Config.wtf"),
        ("constructed-outside-flavor", f"{INSTALL_ROOT}/Data/data", "Data/data"),
        ("constructed-case", INSTALL_ROOT.upper() + "/_forever_/WTF", "WTF"),
        ("constructed-data-dir", f"{DATA}/binds_coach_costs.toml", "<path>"),
        ("constructed-home", f"{HOME}/notes.txt", "<path>"),
        ("constructed-other", "/opt/constructed/thing", "<path>"),
        ("constructed-not-the-root", INSTALL_ROOT + "x/WTF", "<path>"),
        (
            "constructed-in-text",
            f"run `battlehoned char list --root '{INSTALL_ROOT}'` now",
            "run `battlehoned char list --root '<install>'` now",
        ),
        (
            "constructed-inside-in-text",
            f"see {INSTALL_ROOT}/_forever_/Interface/AddOns/X, then",
            "see Interface/AddOns/X, then",
        ),
        ("constructed-data-in-text", f"kept in {DATA}/store today", "kept in <path> today"),
        (
            "constructed-data-as-tilde-in-text",
            "put it in ~/Library/Application Support/battlehoned/upgrades.toml (create it)",
            "put it in <path> (create it)",
        ),
        # Unknown paths run to the end of the line or their closing quote (H1).
        (
            "constructed-unknown-to-line-end",
            "see /etc/constructed/x.conf too\nnext",
            "see <path>\nnext",
        ),
        ("constructed-unknown-quoted", "err: '/opt/a b/x' gone", "err: '<path>' gone"),
        ("constructed-unknown-bracketed", "(/opt/a b/x) ok", "(<path>) ok"),
        ("constructed-capital-first-segment", "/World of Warcraft/_retail_/WTF", "<path>"),
        ("constructed-tilde", "~/wow/constructed.txt", "<path>"),
        ("constructed-tilde-user", "in ~constructed/wow ok", "in <path>"),
        ("constructed-drive", "C:\\Games\\World of Warcraft\\x", "<path>"),
        ("constructed-drive-in-text", "at D:/wow/x.lua now", "at <path>"),
        ("constructed-unc", "\\\\constructedhost\\share\\wow", "<path>"),
        ("constructed-unc-slash", "//constructedhost/share/wow", "<path>"),
        ("constructed-home-variable", "$HOME/x and %USERPROFILE%\\y", "<path>"),
        # M1: after [ < > : - and a non-ASCII letter, and file:/smb: URIs.
        ("constructed-after-bracket", "[/opt/constructed/x]", "[<path>]"),
        ("constructed-after-tag", "<b>/opt/constructed/x", "<b><path>"),
        ("constructed-after-colon", "Foo:/opt/constructed/x", "Foo:<path>"),
        ("constructed-after-dash", "-/opt/constructed/x", "-<path>"),
        ("constructed-after-accent", "é/opt/constructed/x", "é<path>"),
        ("constructed-after-arrow", "→/opt/constructed/x", "→<path>"),
        ("constructed-file-uri", "url file:///opt/constructed/x", "url <path>"),
        ("constructed-file-uri-short", "file:/opt/constructed/x", "<path>"),
        ("constructed-smb-uri", "smb://constructedhost/share", "<path>"),
        ("constructed-percent", "enc %2Fopt%2Fconstructed%2Fx", "enc <path>"),
        ("constructed-percent-uri", "enc file%3A%2F%2F%2Fopt%2Fx", "enc <path>"),
        # Left alone: not absolute paths.
        ("constructed-macro", "/cast [@mouseover,harm] Fear\n/reload", None),
        ("constructed-url", "https://github.com/Questie/Questie/releases", None),
        ("constructed-relative", "WTF/Account/<ACCOUNT>/macros-cache.txt", None),
        ("constructed-relative-placeholder", "<install>/WTF/x and <CHARACTER>/a/b", None),
        ("constructed-date", "2026/12/14 and 1/2", None),
        ("constructed-file-word", "not in a bindings file: the file may hold a/b", None),
        ("constructed-smb-word", "smb: off", None),
        ("constructed-castsequence", "/castsequence reset=combat/10 A, B", None),
        ("constructed-division", "/run x=GetTime()/60/60", None),
        ("constructed-slash-command", "/cast Holy/Shock and /tar Bob-Realm/Other", None),
    ],
)
def test_constructed_paths_are_rewritten(label: str, text: str, expected: str | None) -> None:
    got = _clean(text)
    assert got == (text if expected is None else expected)
    assert not holds_path(got)


@pytest.mark.parametrize(
    ("label", "text"),
    [
        # H1, the four probe rows: the login survives no spelling of a home.
        (
            "constructed-extended-prefix",
            "failed to read \\\\?\\C:\\Users\\Alice Smith\\Documents\\x.txt: denied",
        ),
        ("constructed-repr", "error: 'C:\\\\Users\\\\Alice Smith\\\\Desktop\\\\x' denied"),
        ("constructed-posix-form", "see C:/Users/Alice Smith/x"),
        ("constructed-other-profile", "see C:\\Users\\Bob Jones\\AppData\\x"),
        ("constructed-lower-case", "see c:\\users\\alice smith\\x"),
        ("constructed-short-name", "see C:\\Users\\ALICES~1\\AppData\\x"),
        ("constructed-elsewhere", "copied from D:\\Backup\\Alice Smith\\wow today"),
        ("constructed-old-profile", "kept in E:\\Old Users\\Bob Jones\\WTF\\Account\\ACCT1\\x"),
        ("constructed-file-uri", "file:///C:/Users/Alice%20Smith/x"),
    ],
)
def test_constructed_windows_home_with_a_space_leaves_no_name(label: str, text: str) -> None:
    home = "C:\\Users\\Alice Smith"
    replace = redact.Redactor(accounts=["ACCT1"], users=["asmith"], homes=[home])
    clean = PathSanitizer(
        "C:\\Program Files (x86)\\World of Warcraft",
        flavor_folders=["_retail_"],
        others=[home + "\\AppData\\Local\\battlehoned", home],
        replace=replace,
    )
    got = clean(replace(text))
    for name in ("alice", "smith", "asmith", "bob", "jones", "alices", "acct1"):
        assert name not in got.casefold(), got
    assert "<path>" in got and not holds_path(got)


def test_constructed_windows_install_is_made_relative() -> None:
    clean = PathSanitizer("C:\\Games\\World of Warcraft", flavor_folders=["_forever_"])
    assert clean("C:\\Games\\World of Warcraft\\_forever_\\WTF\\Config.wtf") == "WTF/Config.wtf"
    assert clean("c:\\games\\world of warcraft") == "<install>"


def test_constructed_install_under_the_home_is_known_after_the_redactor() -> None:
    # The redactor runs first; the install is still found as `<HOME>/...`.
    assert _clean(f"{INSTALL_ROOT}/_forever_/WTF/x") == "WTF/x"
    assert _clean(INSTALL_ROOT) == "<install>"


@pytest.mark.parametrize(
    "line",
    [
        "/run x=GetTime()/60/60",
        '/run print("a" .. "/x/y")',
        "/script a=(b)/c/d",
        "/cast [@target,harm]/cast X",
    ],
)
def test_constructed_macro_text_survives(line: str, player: Player) -> None:
    # L3: macro bodies are the player's Lua; only known roots are rewritten.
    body = fixture("macros list")
    _first_macro(body)["body_lines"] = [line]
    item = make_report_item("macros list", ME, body, install_root=player.root)
    assert _first_macro(item.body)["body_lines"] == [line]


def _first_macro(body: dict[str, Any]) -> dict[str, Any]:
    def walk(node: Any) -> dict[str, Any] | None:
        if isinstance(node, dict):
            if "body_lines" in node:
                return node
            for child in node.values():
                found = walk(child)
                if found is not None:
                    return found
        if isinstance(node, list):
            for child in node:
                found = walk(child)
                if found is not None:
                    return found
        return None

    found = walk(body)
    assert found is not None
    return found


def test_constructed_known_root_in_macro_text_is_still_rewritten(player: Player) -> None:
    body = fixture("macros list")
    _first_macro(body)["body_lines"] = [f"/run print('{player.data}/x')"]
    item = make_report_item("macros list", ME, body, install_root=player.root)
    assert _first_macro(item.body)["body_lines"] == ["/run print('<path>')"]


def test_constructed_paths_in_keys_and_values_are_rewritten(player: Player) -> None:
    body = fixture("binds coach")
    body["costs"]["user_file"] = f"{player.data}/binds_coach_costs.toml"
    body["costs"]["table"]["keys"][f"{player.root}/_forever_/WTF/k"] = 1
    with pytest.raises(ValidationError, match="absolute path"):
        validate("binds coach", body)
    item = make_report_item("binds coach", ME, body, install_root=player.root)
    assert item.body["costs"]["user_file"] == "<path>"
    assert f"{player.root.name}" not in json.dumps(item.body["costs"]["table"]["keys"])


@pytest.mark.parametrize(
    "text",
    [
        "/opt/constructed/x",
        "~/constructed/x",
        "C:\\constructed\\x",
        "\\\\constructedhost\\share\\x",
        "//constructedhost/share/x",
        "file:///opt/x",
        "%2Fopt%2Fconstructed%2Fx",
        "Foo:/opt/constructed/x",
        "<HOME>/constructed",
        "<path> Support/battlehoned/x",
    ],
)
def test_constructed_unrewritten_path_is_refused_without_quoting_it(text: str) -> None:
    body = fixture("snap list")
    body["snapshots"][0]["label"] = f"constructed {text}"
    with pytest.raises(ValidationError, match="absolute path") as error:
        validate("snap list", body)
    assert text not in str(error.value)


def test_char_twink_config_file_is_no_path(player: Player) -> None:
    # The committed fixture: where the player's own upgrades.toml goes is a
    # path under the user config folder, so it is `<path>`, in the field and
    # in the note that names it.
    body = fixture("char twink")
    assert body["twink"]["config_file"] == "<path>"
    assert any("<path> (create the folder" in note for note in body["twink"]["notes"])
    body["twink"]["config_file"] = f"{player.data}/upgrades.toml"
    with pytest.raises(ValidationError, match="absolute path"):
        validate("char twink", body)
    item = make_report_item("char twink", ME, body, install_root=player.root)
    assert item.body["twink"]["config_file"] == "<path>"


def test_char_show_of_a_real_record_with_crafted_gear_syncs_without_its_guid(
    player: Player,
) -> None:
    """M26-24: the real `macos-71139` record's gear links carry a crafter
    GUID; redaction makes it `<GUID>` and the report is still a `char show`."""
    import shutil

    from typer.testing import CliRunner

    fixtures = Path(__file__).resolve().parent / "fixtures"
    shutil.copy2(fixtures / "macos-70888" / ".build.info", _mkroot(player) / ".build.info")
    shutil.copytree(fixtures / "macos-71139" / "forever", player.root / "_forever_")
    done = CliRunner().invoke(
        cli.app, ["char", "show", "--root", str(player.root), "--flavor", "_forever_", "--json"]
    )
    assert done.exit_code == 0, done.output
    assert "Player-9999" in done.stdout  # the record does hold crafted gear
    item = make_report_item("char show", ME, json.loads(done.stdout), install_root=player.root)
    text = item.model_dump_json()
    assert "Player-" not in text and "<GUID>" in text


def _mkroot(player: Player) -> Path:
    player.root.mkdir(parents=True)
    return player.root

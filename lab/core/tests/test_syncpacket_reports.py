"""Tests for the `reports` scope of `wowlab_core.syncpacket` (M26-11).

The allowlist (every kind is a read command of the CLI whose help names the
model, no `crew` command is allowed, and no allowlisted model reaches a crew
book model), the redaction of account-level identifiers (ADR-0032 as amended
2026-11-23), the body's checks, and the packet rules for the scope.

The report bodies are `web/fixtures/reports/*.json`, the outputs of the
commands on the captured install `fixtures/macos-70888/`
(`scripts/gen_report_fixtures.py`, provenance row in `fixtures/README.md`).
What a test adds to one (an address, a GUID, a home folder, a padding
string) is constructed, and its test id says so.
"""

from __future__ import annotations

import json
import types
import typing
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import typer
from pydantic import BaseModel, ValidationError

from wowlab_core import cli, redact, syncpacket
from wowlab_core.syncpacket import (
    MAX_REPORT_BYTES,
    REPORT_KINDS,
    REPORT_MODELS,
    CharacterRef,
    PathSanitizer,
    ReportItem,
    SyncPacket,
    make_report_item,
    report_model,
    report_schema_version,
)

ROOT = Path(__file__).resolve().parents[3]
REPORTS = ROOT / "web" / "fixtures" / "reports"
ME = CharacterRef(name="Constructedtwink", realm="Constructed Realm", region="us")
WHEN = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
CREW_MODULES = ("crewbook", "crewdb", "crewedit", "crewchat", "crewcount", "_cmd_crew")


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
    """`sv list --orphans` -> `sv list`."""
    return kind.split(" --", 1)[0]


# --- the allowlist ---


def test_kinds_and_models_are_the_same_list() -> None:
    assert list(REPORT_MODELS) == list(REPORT_KINDS)
    assert len(set(REPORT_KINDS)) == len(REPORT_KINDS) == 24
    for kind, where in REPORT_MODELS.items():
        model = report_model(kind)
        assert f"{model.__module__}:{model.__qualname__}" == where


@pytest.mark.parametrize("kind", REPORT_KINDS)
def test_each_kind_is_a_command_whose_help_names_its_model(kind: str) -> None:
    command = _leaves()[_command(kind)]
    assert _help_model(command) == report_model(kind).__name__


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
def test_constructed_kind_outside_the_list_is_refused(kind: str) -> None:
    with pytest.raises(ValidationError):
        make_report_item(kind, ME, {}, replace=str, paths=str, synced_at=WHEN)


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
def test_each_committed_fixture_is_a_valid_report(kind: str) -> None:
    item = make_report_item(kind, ME, fixture(kind), replace=str, paths=str, synced_at=WHEN)
    assert item.body == fixture(kind)
    dumped = item.model_dump(mode="json")
    assert ReportItem.model_validate(dumped) == item
    assert dumped["synced_at"] == "2026-12-14T12:00:00Z"


def test_constructed_body_off_its_model_is_refused() -> None:
    body = fixture("snap list") | {"constructed_extra": 1}
    with pytest.raises(ValidationError):
        make_report_item("snap list", ME, body, replace=str, paths=str, synced_at=WHEN)
    with pytest.raises(ValidationError):
        make_report_item("doctor", ME, fixture("snap list"), replace=str, paths=str, synced_at=WHEN)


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


def test_constructed_body_over_the_cap_is_refused() -> None:
    body = fixture("snap list")
    body["snapshots"][0]["label"] = "x" * MAX_REPORT_BYTES
    with pytest.raises(ValidationError, match="bytes, over"):
        make_report_item("snap list", ME, body, replace=str, paths=str, synced_at=WHEN)
    body["snapshots"][0]["label"] = "x" * (MAX_REPORT_BYTES - syncpacket.body_bytes(body) - 16)
    assert syncpacket.body_bytes(body) <= MAX_REPORT_BYTES
    make_report_item("snap list", ME, body, replace=str, paths=str, synced_at=WHEN)


def test_body_bytes_is_the_jsonb_text_size() -> None:
    # Postgres writes jsonb with ", " and ": " (and keys sorted by length,
    # which does not change the size); non-ASCII stays as UTF-8.
    assert syncpacket.body_bytes({"a": [1, 2], "é": "x"}) == len('{"a": [1, 2], "é": "x"}'.encode())


# --- redaction (ADR-0032 as amended 2026-11-23) ---

ACCOUNT = "CONSTRUCTEDACCT"
HOME = "/Users/constructedlogin"


def _hostile_snap_list() -> dict[str, Any]:
    """The `snap list` fixture with constructed identifiers in its text."""
    body = fixture("snap list")
    row = body["snapshots"][0]
    row["install_root"] = f"{HOME}/World of Warcraft"
    row["label"] = (
        f"constructed: {ACCOUNT} wrote constructed.player@example.invalid as "
        "Constructed#12345, Player-1234-0ABCDEF0 and BNetAccount-1-00AB"
    )
    row["flavor_folder"] = f"WTF/Account/{ACCOUNT}"
    return body


def _paths() -> PathSanitizer:
    """As the sender builds it: the install, and the home among the others."""
    return PathSanitizer(f"{HOME}/World of Warcraft", flavor_folders=["_forever_"], others=[HOME])


def _redactor() -> redact.Redactor:
    """As `advice.redactor` builds it: account folders, the login, the home."""
    return redact.Redactor(accounts=[ACCOUNT], users=["constructedlogin"], homes=[HOME])


def test_constructed_identifiers_are_redacted() -> None:
    item = make_report_item(
        "snap list", ME, _hostile_snap_list(), replace=_redactor(), paths=_paths()
    )
    text = json.dumps(item.body)
    for leak in (
        ACCOUNT,
        "constructedlogin",
        "example.invalid",
        "#12345",
        "Player-",
        "BNetAccount",
    ):
        assert leak not in text
    row = item.body["snapshots"][0]
    assert row["install_root"] == "<install>"
    assert row["flavor_folder"] == "WTF/Account/<ACCOUNT>"
    for placeholder in ("<ACCOUNT>", "<EMAIL>", "<BATTLETAG>", "<GUID>"):
        assert placeholder in row["label"]
    # Character and realm names stay (ADR-0032 as amended).
    assert item.character == ME


def test_constructed_unredacted_identifiers_are_refused() -> None:
    # No redactor at all: the pattern-shaped identifiers are still caught.
    with pytest.raises(ValidationError, match="account-level identifier"):
        make_report_item("snap list", ME, _hostile_snap_list(), replace=str, paths=_paths())
    for label in (
        "constructed.player@example.invalid",
        "Constructed#12345",
        "Player-1234-0ABCDEF0",
        "<HOME>x Player-1-00AB",
    ):
        body = fixture("snap list")
        body["snapshots"][0]["label"] = label
        with pytest.raises(ValidationError, match="account-level identifier"):
            make_report_item("snap list", ME, body, replace=str, paths=str)
        # The message does not quote the identifier (it is checked before the
        # model, whose errors would show the input).
        body["snapshots"][0]["constructed_extra"] = 1
        with pytest.raises(ValidationError) as error:
            make_report_item("snap list", ME, body, replace=str, paths=str)
        assert label not in str(error.value) and "input_value" not in str(error.value)


def test_constructed_identifier_in_a_key_is_redacted() -> None:
    body = fixture("binds coach")
    body["costs"]["table"]["keys"]["constructed.player@example.invalid"] = 1
    with pytest.raises(ValidationError, match="account-level identifier"):
        make_report_item("binds coach", ME, body, replace=str, paths=str)
    item = make_report_item("binds coach", ME, body, replace=_redactor(), paths=_paths())
    assert "<EMAIL>" in item.body["costs"]["table"]["keys"]


def test_redaction_does_not_change_the_callers_body() -> None:
    body = _hostile_snap_list()
    before = json.dumps(body)
    make_report_item("snap list", ME, body, replace=_redactor(), paths=_paths())
    assert json.dumps(body) == before


# --- the packet ---


def _item(kind: str = "snap list") -> ReportItem:
    return make_report_item(kind, ME, fixture(kind), replace=str, paths=str, synced_at=WHEN)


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
    make_report_item(kind, ME, body, replace=str, paths=str, synced_at=WHEN)
    for other in ("sv list", "sv list --orphans", "sv list --unreadable"):
        if other != kind:
            with pytest.raises(ValidationError, match="flags"):
                make_report_item(other, ME, body, replace=str, paths=str, synced_at=WHEN)


# --- paths (ADR-0050 decision 6) ---

INSTALL_ROOT = "/Users/constructedlogin/Games/World of Warcraft"
DATA = "/Users/constructedlogin/Library/Application Support/wowlab"


def _sanitizer() -> PathSanitizer:
    return PathSanitizer(INSTALL_ROOT, flavor_folders=["_forever_"], others=[DATA, HOME])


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
            f"run `wowlab char list --root '{INSTALL_ROOT}'` now",
            "run `wowlab char list --root '<install>'` now",
        ),
        (
            "constructed-inside-in-text",
            f"see {INSTALL_ROOT}/_forever_/Interface/AddOns/X, then",
            "see Interface/AddOns/X, then",
        ),
        ("constructed-data-in-text", f"kept in {DATA}/store today", "kept in <path> today"),
        ("constructed-generic-in-text", "see /etc/constructed/x.conf too", "see <path> too"),
        ("constructed-tilde", "~/wow/constructed.txt", "<path>"),
        ("constructed-tilde-user", "in ~constructed/wow ok", "in <path> ok"),
        ("constructed-drive", "C:\\Games\\World of Warcraft\\x", "<path>"),
        ("constructed-drive-in-text", "at D:/wow/x.lua now", "at <path> now"),
        ("constructed-unc", "\\\\constructedhost\\share\\wow", "<path>"),
        ("constructed-unc-slash", "//constructedhost/share/wow", "<path>"),
        ("constructed-macro", "/cast [@mouseover,harm] Fear\n/reload", None),
        ("constructed-url", "https://github.com/Questie/Questie/releases", None),
        ("constructed-relative", "WTF/Account/<ACCOUNT>/macros-cache.txt", None),
        ("constructed-date", "2026/12/14 and 1/2", None),
        ("constructed-castsequence", "/castsequence reset=combat/10 A, B", None),
    ],
)
def test_constructed_paths_are_rewritten(label: str, text: str, expected: str | None) -> None:
    got = _sanitizer()(text)
    assert got == (text if expected is None else expected)
    assert not syncpacket.ABSOLUTE_PATH_RE.search(got)


def test_constructed_windows_install_is_made_relative() -> None:
    clean = PathSanitizer("C:\\Games\\World of Warcraft", flavor_folders=["_forever_"])
    assert clean("C:\\Games\\World of Warcraft\\_forever_\\WTF\\Config.wtf") == "WTF/Config.wtf"
    assert clean("c:\\games\\world of warcraft") == "<install>"


def test_constructed_paths_in_keys_and_values_are_rewritten() -> None:
    body = fixture("binds coach")
    body["costs"]["user_file"] = f"{DATA}/binds_coach_costs.toml"
    body["costs"]["table"]["keys"][f"{INSTALL_ROOT}/_forever_/WTF/k"] = 1
    with pytest.raises(ValidationError, match="absolute path"):
        make_report_item("binds coach", ME, body, replace=str, paths=str)
    item = make_report_item("binds coach", ME, body, replace=str, paths=_sanitizer())
    assert item.body["costs"]["user_file"] == "<path>"
    assert "WTF/k" in item.body["costs"]["table"]["keys"]


@pytest.mark.parametrize(
    "path",
    [
        "/opt/constructed/x",
        "~/constructed/x",
        "C:\\constructed\\x",
        "\\\\constructedhost\\share\\x",
        "//constructedhost/share/x",
    ],
)
def test_constructed_unrewritten_path_is_refused_without_quoting_it(path: str) -> None:
    body = fixture("snap list")
    body["snapshots"][0]["label"] = f"constructed {path}"
    with pytest.raises(ValidationError, match="absolute path") as error:
        make_report_item("snap list", ME, body, replace=str, paths=str)
    assert path not in str(error.value)


def test_paths_run_before_the_redactor() -> None:
    # The install root holds the home folder; were the redactor first, the
    # root would be `<HOME>/...` and no longer recognised as the install.
    body = fixture("snap list")
    body["snapshots"][0]["install_root"] = INSTALL_ROOT
    item = make_report_item("snap list", ME, body, replace=_redactor(), paths=_sanitizer())
    assert item.body["snapshots"][0]["install_root"] == "<install>"

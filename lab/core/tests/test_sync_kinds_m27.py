"""The report kinds M27-03 adds: what each may hold, and the reads behind them.

The synced bodies start from `web/fixtures/reports/*.json` (provenance row in
`web/fixtures/README.md`); what a test adds to one is constructed, and its
name says so. The `live recap --character-only` and `log practice
--character` runs use `test_crewdb.py`'s synthetic install, constructed log
lines (`parser/_world_lines.py`) and, for practice, the captured combat log
with the captured record of `macos-71139`, which hold the same game id. The
user data directory is redirected under `tmp_path`; no test reads a real
install or opens a socket.
"""

# ruff: noqa: F811 - `make` is test_crewdb's fixture, imported and requested by name

from __future__ import annotations

import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from _user_dirs import redirect_user_dirs
from typer.testing import CliRunner

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from _crew_build import FLAVOR as CREW_FLAVOR
from _crew_build import KEY_C, MAP, MAP_ID, book, match, player
from _world_lines import FOE_A, OWNER_GUID, log, you_die, you_hit, you_kill, zone
from test_bnet import no_network  # noqa: F401  (autouse: every socket refused)
from test_crewdb import make  # noqa: F401 - the fixture

from battlehoned import (
    addonupdates,
    cli,
    combatlog,
    looks,
    lookstore,
    practice,
    syncpacket,
    talents,
    talentstore,
)

ROOT = Path(__file__).resolve().parents[3]
REPORTS = ROOT / "web" / "fixtures" / "reports"
FIXTURES = Path(__file__).resolve().parent / "fixtures"
LOG_NAME = "WoWCombatLog-040126_021630.txt"
CHAR = "1/Sandgraal-Rizzen"
SV = "SavedVariables/WowLab.lua"
RECORD_GUID = b"Player-9999-00000001"  # `macos-71139`'s record and the captured log
ME = syncpacket.CharacterRef(name="Constructedkinds", realm="Constructed Realm", region="us")
VERSION = "1.60.1.70888"  # the capture's client version

runner = CliRunner()


def body_of(kind: str) -> dict[str, Any]:
    name = kind.replace(" --", "--").replace(" ", "-") + ".json"
    stored: dict[str, Any] = json.loads((REPORTS / name).read_text(encoding="utf-8"))
    body: dict[str, Any] = stored["body"]
    return body


def validate(kind: str, body: dict[str, Any]) -> syncpacket.ReportItem:
    return syncpacket.ReportItem.model_validate(
        {
            "kind": kind,
            "character": ME,
            "schema_version": syncpacket.report_schema_version(kind),
            "synced_at": datetime(2026, 12, 15, tzinfo=UTC),
            "body": body,
        }
    )


@pytest.fixture
def home(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    path = tmp_path / "home"
    path.mkdir()
    redirect_user_dirs(monkeypatch, path)
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
    monkeypatch.delenv("BATTLEHONED_FLAVOR", raising=False)
    return path


def item(home: Path, kind: str, body: dict[str, Any]) -> syncpacket.ReportItem:
    root = home / "Games" / "World of Warcraft"
    return syncpacket.make_report_item(kind, ME, body, install_root=root)


# ─── what a kind may not hold ────────────────────────────────────────────────


def _with_args(body: dict[str, Any]) -> dict[str, Any]:
    body["calls"][0]["arguments"] = {"name": "Constructedfoe-Realm"}
    return body


def _with_unknown_tool(body: dict[str, Any]) -> dict[str, Any]:
    body["calls"][0]["tool"] = "Constructedfoe"
    return body


def _with_build_info(body: dict[str, Any]) -> dict[str, Any]:
    body["raw_build_info"] = "Q29uc3RydWN0ZWQ="
    return body


def _with_book(body: dict[str, Any]) -> dict[str, Any]:
    body["crew_book"] = "off"
    return body


def _with_match_of_crew(body: dict[str, Any]) -> dict[str, Any]:
    body["session"]["matches"] = [{"at": 1, "map_name": "Constructed", "won": True}]
    return body


def _of_nobody(body: dict[str, Any]) -> dict[str, Any]:
    body["of_character"] = None
    return body


@pytest.mark.parametrize(
    ("kind", "spoil"),
    [
        ("mcp log", _with_args),
        ("mcp log", _with_unknown_tool),
        ("install show", _with_build_info),
        ("live recap", _with_book),
        ("live recap", _with_match_of_crew),
        ("log practice", _of_nobody),
    ],
    ids=["arguments", "tool-name", "build-info", "crew-book", "crew-matches", "any-character"],
)
def test_an_item_holding_more_than_its_kind_may_is_refused_constructed(
    kind: str, spoil: Any
) -> None:
    validate(kind, body_of(kind))
    with pytest.raises(ValueError, match=r"may not hold|is not a"):
        validate(kind, spoil(body_of(kind)))


def test_make_report_item_takes_it_out_constructed(home: Path) -> None:
    calls = item(home, "mcp log", _with_unknown_tool(_with_args(body_of("mcp log")))).body
    assert [c["arguments"] for c in calls["calls"]] == [{}, {}]
    assert calls["calls"][0]["tool"] == syncpacket.UNKNOWN_TOOL
    assert "Constructedfoe" not in json.dumps(calls)
    shown = item(home, "install show", _with_build_info(body_of("install show"))).body
    assert shown["raw_build_info"] == ""


def test_a_long_practice_log_is_cut_under_the_cap_and_says_so_constructed(home: Path) -> None:
    body = body_of("log practice")
    one = body["segments"][0]
    targets = [f"Constructed Training Dummy {n}" for n in range(5)]
    body["segments"] = [
        {**one, "index": n, "targets": targets} for n in range(1, practice.MAX_SEGMENTS + 1)
    ]
    assert syncpacket.body_bytes(body) > syncpacket.MAX_REPORT_BYTES
    sent = item(home, "log practice", body).body
    assert syncpacket.body_bytes(sent) <= syncpacket.MAX_REPORT_BYTES
    kept = [s["index"] for s in sent["segments"]]
    assert sent["segments_cut"] > 0
    assert sent["segments_cut"] + len(kept) == practice.MAX_SEGMENTS
    assert kept == list(range(sent["segments_cut"] + 1, practice.MAX_SEGMENTS + 1))  # newest
    assert str(sent["segments_cut"]) in sent["notes"][-1]
    short = item(home, "log practice", body_of("log practice")).body
    assert short["segments_cut"] == 0


@pytest.mark.parametrize(
    "kind", syncpacket.REPORT_KINDS[syncpacket.REPORT_KINDS.index("char kept") :]
)
def test_each_new_kind_goes_into_a_packet(home: Path, kind: str) -> None:
    packet = syncpacket.SyncPacket(
        client_version="0.0.0", scopes=["reports"], items=[item(home, kind, body_of(kind))]
    )
    assert packet.model_dump(mode="json")["items"][0]["kind"] == kind


def test_char_kept_holds_opted_in_characters_only_constructed(home: Path) -> None:
    body = body_of("char kept")
    (row,) = body["kept"]
    row["account"] = "CONSTRUCTEDACCT"
    other = {**row, "label": "Constructedother-Rizzen", "first_name": "Constructedother"}
    body["kept"] = [row, other]
    root = home / "Games" / "World of Warcraft"

    def sent(*opted: tuple[str, str, str]) -> dict[str, Any]:
        made = syncpacket.make_report_item(
            "char kept", ME, body, install_root=root, accounts=[row["account"]], opted_in=opted
        )
        return made.body

    mine = (row["flavor"], row["account"], f"{row['realm_folder']}/{row['label']}")
    held = sent(mine)
    assert [r["label"] for r in held["kept"]] == [row["label"]]
    assert "Constructedother" not in json.dumps(held)
    assert sent()["kept"] == []  # no opt-in given: nobody
    assert sent((mine[0], "ANOTHERACCT", mine[2]))["kept"] == []


# ─── live recap --character-only ─────────────────────────────────────────────


def _match_log() -> bytes:
    return log(
        zone(0, instance=MAP_ID, name=MAP),
        you_hit(FOE_A, 10),
        you_kill(FOE_A, 13),
        you_die(20),
        zone(100),
    )


def _live_env(make: Any, monkeypatch: pytest.MonkeyPatch, guid: str) -> Any:
    record = book(
        {KEY_C: player()},
        schema=2,
        matches=[match([], [KEY_C], at=0, won=True)],
    )
    env = make(record)
    lab = env.flavor / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
    lab.write_bytes(
        (FIXTURES / "macos-71139" / "forever" / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV)
        .read_bytes()
        .replace(RECORD_GUID, guid.encode())
    )
    logs = env.flavor / "Logs"
    logs.mkdir()
    (logs / LOG_NAME).write_bytes(_match_log())
    monkeypatch.setattr(cli, "_owner_guids", lambda lay, account: ({guid: None}, 0))
    return env


def _recap(env: Any) -> dict[str, Any]:
    result = env.run("live", "recap", "--character", CHAR, "--character-only", "--json")
    assert result.exit_code == 0, (result.stdout, result.stderr, result.exception)
    data: dict[str, Any] = json.loads(result.stdout)
    cli.LiveRecapReport.model_validate(data)
    return data


def test_character_only_puts_nothing_of_the_crew_book_in_constructed(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = _live_env(make, monkeypatch, OWNER_GUID)

    def refuse(*args: object) -> None:
        raise AssertionError("the crew data was joined")

    monkeypatch.setattr(cli, "_live_crew", refuse)
    data = _recap(env)
    assert data["crew_book"] == "left_out" and data["crew_words"] is None
    found = data["match"]
    assert found["opponents"] and all(o["crew"] is None for o in found["opponents"])
    assert (found["book_foes"], found["result_from"]) == ([], None)
    assert data["session"] is None or data["session"]["matches"] == []
    assert KEY_C not in json.dumps(data)  # the book's one player, in no log line
    syncpacket.make_report_item("live recap", ME, data, install_root=env.root)


def test_character_only_passes_over_another_characters_match_constructed(
    make: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = _live_env(make, monkeypatch, "Player-9999-0000BEEF")  # in no log line
    data = _recap(env)
    assert data["match"] is None and data["match_words"]


# ─── log practice --character ────────────────────────────────────────────────


@pytest.fixture
def practice_root(tmp_path: Path, home: Path) -> Path:
    capture = FIXTURES / "macos-71139"
    root = tmp_path / "World of Warcraft"
    folder = root / CREW_FLAVOR
    record = folder / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
    record.parent.mkdir(parents=True)
    shutil.copy2(capture / ".build.info", root / ".build.info")
    shutil.copy2(capture / "forever" / ".flavor.info", folder / ".flavor.info")
    shutil.copy2(capture / "forever" / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV, record)
    shutil.copytree(FIXTURES / "macos" / "forever" / "Logs", folder / "Logs")
    return root


def _practice(root: Path, *args: str) -> Any:
    return runner.invoke(cli.app, ["log", "practice", "--root", str(root), "--json", *args])


def test_log_practice_of_a_character_lists_its_segments_only(practice_root: Path) -> None:
    every = json.loads(_practice(practice_root).stdout)
    mine = json.loads(_practice(practice_root, "--character", CHAR).stdout)
    assert mine["of_character"] == CHAR
    # The capture's one segment is this record's character's: the same
    # segment, whole, the creature it hit kept among the targets.
    theirs = [s for s in every["segments"] if s["guid"] == RECORD_GUID.decode()]
    assert mine["segments"] == theirs
    (segment,) = mine["segments"]
    assert (segment["index"], segment["casts"], segment["damage"]) == (1, 6, 180)
    assert segment["targets"] == ["Vampiric Duskbat"]
    assert every["of_character"] is None


def test_log_practice_of_another_game_id_lists_no_segment_constructed(
    practice_root: Path,
) -> None:
    record = practice_root / CREW_FLAVOR / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
    record.write_bytes(record.read_bytes().replace(RECORD_GUID, b"Player-9999-0000BEEF"))
    done = json.loads(_practice(practice_root, "--character", CHAR).stdout)
    assert done["segments"] == [] and done["of_character"] == CHAR


def _two_characters_log() -> bytes:
    """Another character of yours and this one by turns, so this one's
    segments are numbers 2 and 4; its second has two hits."""

    def other(seconds: int) -> str:
        return you_hit(FOE_A, seconds).replace(OWNER_GUID, "Player-9999-0000BEEF")

    return log(
        other(0),
        you_hit(FOE_A, 20),
        other(40),
        you_hit(FOE_A, 60),
        you_hit(FOE_A, 62),
    )


def test_segment_and_with_pick_by_the_number_listed_constructed(practice_root: Path) -> None:
    logs = practice_root / CREW_FLAVOR / "Logs"
    (logs / LOG_NAME).write_bytes(_two_characters_log())
    earlier = "WoWCombatLog-010126_000000.txt"
    (logs / earlier).write_bytes(_two_characters_log())

    def run(*args: str) -> Any:
        return _practice(practice_root, "--file", LOG_NAME, "--character", CHAR, *args)

    def read(*args: str) -> Any:
        done = run(*args)
        assert done.exit_code == 0, (done.stdout, done.stderr, done.exception)
        return json.loads(done.stdout)

    listed = read()["segments"]
    assert [s["index"] for s in listed] == [2, 4]
    for number, row in zip((2, 4), listed, strict=True):
        assert read("--segment", str(number))["summary"]["segment"] == row
    for args in (("--with", "2"), ("--with", "2", "--with-file", earlier)):
        both = read("--segment", "4", *args)
        assert both["summary"]["segment"]["index"] == 4
        assert both["other"]["segment"]["index"] == 2
        assert both["other"]["segment"]["targets"] == []  # FOE_A is a player
    for args in (("--segment", "1"), ("--segment", "3"), ("--segment", "2", "--with", "1")):
        refused = run(*args)
        assert refused.exit_code == 2 and "segments there: 2, 4" in refused.stderr


def test_log_practice_of_a_record_with_no_game_id_is_refused_constructed(
    practice_root: Path,
) -> None:
    record = practice_root / CREW_FLAVOR / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
    record.write_bytes(
        (
            FIXTURES / "macos-70888" / "forever" / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
        ).read_bytes()
    )
    done = _practice(practice_root, "--character", CHAR)
    assert done.exit_code == 1
    assert "game id" in done.stderr


def test_player_targets_can_be_left_out_constructed(tmp_path: Path) -> None:
    path = tmp_path / LOG_NAME
    path.write_bytes(log(you_hit(FOE_A, 10), you_hit(FOE_A, 11)))
    (named,) = practice.find_segments(combatlog.read_log(path)).segments
    (left,) = practice.find_segments(combatlog.read_log(path), player_targets=False).segments
    assert named.targets and left.targets == ()
    assert left.damage == named.damage > 0


# ─── talents list and looks list ─────────────────────────────────────────────


def _plan() -> talentstore.SavedPlan:
    plan = talents.Plan(
        name="constructed",
        tree=1,
        build=VERSION,
        nodes=(talents.PlanNode(node=1, rank=1),),
    )
    return talentstore.SavedPlan(saved_build=VERSION, plan=plan)


def _look() -> lookstore.SavedLook:
    look = looks.Look(name="constructed", race_id=1, body_type=0, choices={1: 2})
    return lookstore.SavedLook(saved_build=VERSION, look=look)


def test_talents_list_and_looks_list_give_what_is_saved_constructed(home: Path) -> None:
    talentstore.PlanStore().save(_plan())
    lookstore.LookStore().save(_look())
    plans = runner.invoke(cli.app, ["talents", "list", "--json"])
    saved = runner.invoke(cli.app, ["looks", "list", "--json"])
    assert plans.exit_code == saved.exit_code == 0, (plans.stderr, saved.stderr)
    assert json.loads(plans.stdout)["plans"][0]["plan"]["nodes"][0]["rank"] == 1
    assert json.loads(saved.stdout)["looks"][0]["look"]["choices"] == {"1": 2}
    for command in (["talents", "list"], ["looks", "list"]):
        assert "constructed" in runner.invoke(cli.app, command).stdout


def test_a_damaged_file_is_named_and_exits_1_constructed(home: Path) -> None:
    for store in (talentstore.PlanStore(), lookstore.LookStore()):
        store.root.mkdir(parents=True)
        (store.root / "broken.json").write_text("{", encoding="utf-8")
    for command in (["talents", "list"], ["looks", "list"]):
        done = runner.invoke(cli.app, [*command, "--json"])
        assert done.exit_code == 1
        assert json.loads(done.stdout)["damaged"][0]["file"] == "broken.json"


# ─── the kept `addons updates` run ───────────────────────────────────────────


def test_the_kept_run_is_read_for_its_own_install_only_constructed(
    home: Path, tmp_path: Path
) -> None:
    root = tmp_path / "one"
    when = datetime(2026, 12, 1, tzinfo=UTC)
    addonupdates.keep_run("_constructed_", root, {"checks": []}, when)
    kept = addonupdates.read_run("_constructed_", root)
    assert kept is not None and (kept.at, kept.report) == (when, {"checks": []})
    assert addonupdates.read_run("_constructed_", tmp_path / "two") is None
    assert addonupdates.read_run("_other_", root) is None
    addonupdates.kept_path("_constructed_").write_text("{", encoding="utf-8")
    assert addonupdates.read_run("_constructed_", root) is None


def test_the_kept_run_is_never_written_inside_an_install_constructed(
    home: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    target = tmp_path / "install"
    (target / "addon-updates").mkdir(parents=True)
    (target / ".build.info").write_bytes(b"")
    monkeypatch.setattr(
        addonupdates, "kept_path", lambda flavor: target / "addon-updates" / f"{flavor}.json"
    )
    with pytest.raises(lookstore.LookLocationError):
        addonupdates.keep_run("_constructed_", tmp_path, {}, datetime(2026, 12, 1, tzinfo=UTC))
    assert list((target / "addon-updates").iterdir()) == []


@pytest.mark.parametrize("name", ["", ".", "..", "a/b", "a\\b"])
def test_a_flavor_that_is_not_one_file_name_is_refused_constructed(name: str) -> None:
    with pytest.raises(ValueError, match="cannot name a file"):
        addonupdates.kept_path(name)

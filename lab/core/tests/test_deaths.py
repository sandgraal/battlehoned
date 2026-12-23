"""`deaths`: your deaths and the fight before each (M28-14), graded on the
real open-world slice `macos-71139/.../WoWCombatLog-080227_122158.txt`, in
which a hostile rogue kills the owner twice with a Soulstone between
(LAB_FORMATS §8, amendment of 2026-11-30). Constructed inputs are labelled
in the test name."""

from __future__ import annotations

import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from _user_dirs import redirect_user_dirs
from typer.testing import CliRunner

from battlehoned import cli, combatlog, deaths, syncpacket

FIXTURES = Path(__file__).resolve().parent / "fixtures"
REPO = Path(__file__).resolve().parents[3]
SLICE = FIXTURES / "macos-71139" / "forever" / "Logs" / "WoWCombatLog-080227_122158.txt"
OWNER = "Player-9999-00000001"
ROGUE = "Labotheraz-Kidney-Roleplay PvP-US"  # pseudonymised in the capture
CHAR = "1/Sandgraal-Rizzen"
SV = "SavedVariables/WowLab.lua"
WEB_FIXTURE = REPO / "web" / "fixtures" / "practice" / "deaths" / "log-practice.json"

runner = CliRunner()


def scan(path: Path = SLICE, **kw: Any) -> deaths.DeathScan:
    return deaths.find_deaths(combatlog.read_log(path, events=deaths.DEATH_EVENTS), **kw)


def by_name(d: deaths.Death) -> dict[str, deaths.DeathSpell]:
    return {s.name: s for s in d.spells}


def test_the_owners_two_deaths_are_found_with_their_fights() -> None:
    found = scan()
    first, second = found.deaths
    assert found.deaths_left_out == 0
    assert (first.index, first.line, first.at) == (1, 115, "8/2/2027 13:15:18.926-6")
    assert (second.index, second.line, second.at) == (2, 195, "8/2/2027 13:15:38.615-6")
    assert first.guid == second.guid == OWNER
    # The first fight runs from the wand shots on the Snapjaw (no pause
    # longer than 10 s) to the death; the second from the first cast after
    # the Soulstone to the death.
    assert first.fight_start == "8/2/2027 13:14:56.129-6"
    assert second.fight_start == "8/2/2027 13:15:24.023-6"
    assert first.debuffs == ("Cheap Shot",)
    assert second.debuffs == ("Blind",)


def test_casts_and_failed_tries_carry_the_clients_reasons() -> None:
    first, second = scan().deaths
    spells = by_name(first)
    assert spells["Shoot"].casts == 3
    wotf = spells["Will of the Forsaken"]
    assert (wotf.casts, wotf.failed, wotf.reasons) == (0, 3, ("Can't do that while stunned",))
    cocoon = spells["Transformative Cocoon"]
    assert (cocoon.casts, cocoon.failed) == (1, 3)
    assert cocoon.reasons == ("Can't do that while stunned", "Item is not ready yet")
    # Most cast first.
    assert first.spells[0].name == "Shoot"
    later = by_name(second)
    assert later["Immolate"].casts == 0
    assert "Can't do that while moving" in later["Immolate"].reasons


def test_a_cast_tried_while_dead_starts_no_fight_and_is_not_counted() -> None:
    _, second = scan().deaths
    # Line 117: Bane of Agony "You are dead", 0.1 s after the first death.
    agony = by_name(second)["Bane of Agony"]
    assert "You are dead" not in agony.reasons
    assert (agony.casts, agony.failed) == (2, 3)


def test_the_killing_hit_is_the_rogues_last_swing() -> None:
    first, second = scan(player_names=False).deaths
    hit = first.killing_hit
    assert hit is not None
    assert (hit.source, hit.melee, hit.spell_name, hit.name) == ("player", True, None, None)
    assert hit.amount == 185
    assert hit.seconds_before == pytest.approx(0.001)
    assert second.killing_hit is not None and second.killing_hit.amount == 93


def test_a_players_name_is_kept_only_when_asked() -> None:
    hit = scan(player_names=True).deaths[0].killing_hit
    assert hit is not None and hit.name == ROGUE


def test_a_log_with_no_death_of_yours_has_none() -> None:
    # The beta log: you kill a Duskbat. The battleground pop: another player
    # dies to you.
    for path in (
        FIXTURES / "macos" / "forever" / "Logs" / "WoWCombatLog-040126_021630.txt",
        FIXTURES / "macos-71346" / "forever" / "Logs" / "WoWCombatLog-103127_090234.txt",
    ):
        assert scan(path).deaths == ()


def test_another_units_deaths_by_guid() -> None:
    # The Snapjaw the owner shot (line 31) is not a player; read by GUID.
    snapjaw = "Creature-0-14-0-15-2408-0000000009"
    (death,) = scan(guids=[snapjaw]).deaths
    assert death.line == 31
    assert death.spells == ()


def test_a_window_keeps_the_deaths_inside_it() -> None:
    from battlehoned import worldpvp

    second = worldpvp.seconds_of("8/2/2027 13:15:38.615-6")
    assert second is not None
    found = scan(since=second - 5)
    assert [d.line for d in found.deaths] == [195]
    assert scan(until=second - 5).deaths[0].line == 115


def test_the_oldest_deaths_go_past_the_bound_constructed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(deaths, "MAX_DEATHS", 1)
    found = scan()
    assert found.deaths_left_out == 1
    (kept,) = found.deaths
    assert (kept.index, kept.line) == (2, 195)


def test_an_environmental_hit_reads_its_kind_and_amount() -> None:
    path = FIXTURES / "macos-71037" / "forever" / "Logs" / "WoWCombatLog-010926_073444.txt"
    rec = next(
        e
        for e in combatlog.read_log(path)
        if isinstance(e, combatlog.Record) and e.event == "ENVIRONMENTAL_DAMAGE"
    )
    assert deaths._hit(rec) == (None, None, 102, "Falling")


# ─── log practice --character and the sync ───────────────────────────────────


@pytest.fixture
def root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / "home"
    home.mkdir()
    redirect_user_dirs(monkeypatch, home)
    monkeypatch.delenv("BATTLEHONED_WOW_ROOT", raising=False)
    monkeypatch.delenv("BATTLEHONED_FLAVOR", raising=False)
    capture = FIXTURES / "macos-71139"
    root = tmp_path / "World of Warcraft"
    folder = root / "_forever_"
    record = folder / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV
    record.parent.mkdir(parents=True)
    shutil.copy2(capture / ".build.info", root / ".build.info")
    shutil.copy2(capture / "forever" / ".flavor.info", folder / ".flavor.info")
    shutil.copy2(capture / "forever" / "WTF" / "Account" / "LABACCOUNTA" / CHAR / SV, record)
    (folder / "Logs").mkdir()
    shutil.copy2(SLICE, folder / "Logs" / SLICE.name)
    return root


def _practice(root: Path, *args: str) -> Any:
    done = runner.invoke(cli.app, ["log", "practice", "--root", str(root), *args])
    assert done.exit_code == 0, done.output
    return done


def test_log_practice_lists_the_characters_deaths_without_player_names(root: Path) -> None:
    body = json.loads(_practice(root, "--character", CHAR, "--json").stdout)
    assert [d["line"] for d in body["deaths"]] == [115, 195]
    assert all(d["killing_hit"]["name"] is None for d in body["deaths"])
    every = json.loads(_practice(root, "--json").stdout)
    assert every["deaths"][0]["killing_hit"]["name"] == ROGUE


def test_log_practice_says_the_deaths(root: Path) -> None:
    out = _practice(root, "--character", CHAR).stdout
    assert "Deaths: 2" in out
    assert "13:15:18, after a 23 s fight: last hit by a player (melee)" in out
    assert "Will of the Forsaken (Can't do that while stunned)" in out
    assert "on you: Cheap Shot" in out


def _item(root: Path, body: dict[str, Any]) -> syncpacket.ReportItem:
    ref = syncpacket.CharacterRef(name="Sandgraal", realm="Rizzen", region="us")
    return syncpacket.make_report_item(
        "log practice",
        ref,
        body,
        install_root=root,
        accounts=["LABACCOUNTA"],
        synced_at=datetime(2026, 12, 16, 12, tzinfo=UTC),
    )


def test_the_sync_sends_the_deaths_and_the_web_fixture_is_this_output(root: Path) -> None:
    body = json.loads(_practice(root, "--character", CHAR, "--json").stdout)
    sent = _item(root, body).model_dump(mode="json")
    assert len(sent["body"]["deaths"]) == 2
    assert sent["body"]["deaths"][0]["guid"] != OWNER  # redacted
    assert sent == json.loads(WEB_FIXTURE.read_text(encoding="utf-8"))


def test_a_players_name_in_a_killing_hit_is_refused_constructed(root: Path) -> None:
    body = json.loads(_practice(root, "--character", CHAR, "--json").stdout)
    body["deaths"][0]["killing_hit"]["name"] = "Constructedfoe"
    with pytest.raises(ValueError, match="killed you"):
        _item(root, body)
    # A creature's name may go.
    body["deaths"][0]["killing_hit"].update(source="npc", name="Gray Bear", npc_id=2351)
    assert _item(root, body).body["deaths"][0]["killing_hit"]["name"] == "Gray Bear"


def test_a_creature_name_with_no_id_is_refused_constructed(root: Path) -> None:
    body = json.loads(_practice(root, "--character", CHAR, "--json").stdout)
    body["deaths"][0]["killing_hit"].update(source="npc", name="Somebody", npc_id=None)
    with pytest.raises(ValueError, match="killed you"):
        _item(root, body)


def test_long_log_text_is_clipped_constructed() -> None:
    long = "x" * (deaths.MAX_TEXT + 50)
    assert len(deaths._clip(long)) == deaths.MAX_TEXT
    assert deaths._clip("Cheap Shot") == "Cheap Shot"


def test_an_oversized_body_drops_the_oldest_deaths_constructed(root: Path) -> None:
    body = json.loads(_practice(root, "--character", CHAR, "--json").stdout)
    one = body["deaths"][0]
    big = {**one, "debuffs": ["y" * 120] * 10}
    many = [{**big, "index": n} for n in range(1, 2001)]
    body = {**body, "segments": [], "deaths": many, "deaths_left_out": 0}
    sent = _item(root, body).body
    assert syncpacket.body_bytes(sent) <= syncpacket.MAX_REPORT_BYTES
    kept = sent["deaths"]
    assert kept and kept[-1]["index"] == 2000  # the newest stay
    assert sent["deaths_left_out"] + len(kept) == 2000


# ─── constructed logs (boundary cases, labelled) ─────────────────────────────

_ME = 'Player-9999-00000001,"Sandgraal-Rizzen-Roleplay PvP-US",0x511,0x80000000'
_FOE = 'Creature-0-14-0-15-2351-000000000B,"Gray Bear",0xa48,0x80000000'
_BLOCK = "0000000000000000,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,150,150,-1,1,0,0,0,nil,nil,nil"
_HEAD = (
    "8/2/2027 13:15:00.000-6  COMBAT_LOG_VERSION,22,ADVANCED_LOG_ENABLED,1,"
    "BUILD_VERSION,1.60.1,PROJECT_ID,18"
)


def _line(clock: str, body: str) -> str:
    return f"8/2/2027 13:15:{clock}-6  {body}"


def _hit(clock: str) -> str:
    return _line(clock, f"SWING_DAMAGE,{_FOE},{_ME},{_BLOCK}")


def _died(clock: str) -> str:
    return _line(clock, f"UNIT_DIED,0000000000000000,nil,0x80000000,0x80000000,{_ME},0")


def _failed(clock: str, spell: str, reason: str) -> str:
    return _line(
        clock,
        f"SPELL_CAST_FAILED,{_ME},0000000000000000,nil,0x80000000,0x80000000,"
        f'7744,"{spell}",0x1,"{reason}"',
    )


def _stun(clock: str) -> str:
    return _line(clock, f'SPELL_AURA_APPLIED,{_FOE},{_ME},5211,"Bash",0x1,DEBUFF')


def _write(tmp_path: Path, lines: list[str]) -> Path:
    log = tmp_path / "WoWCombatLog-constructed.txt"
    log.write_text("\n".join([_HEAD, *lines]) + "\n", encoding="utf-8")
    return log


def test_tries_after_a_resurrection_count_in_the_next_death_constructed(tmp_path: Path) -> None:
    log = _write(
        tmp_path,
        [
            _hit("01.000"),
            _died("01.100"),
            _failed("01.200", "Will of the Forsaken", "You are dead"),
            # Back on their feet (a resurrection is not logged) and stunned
            # at once: the tries while stunned count.
            _stun("05.000"),
            _failed("05.100", "Will of the Forsaken", "Can't do that while stunned"),
            _hit("05.500"),
            _died("06.000"),
        ],
    )
    first, second = scan(log, guids=[OWNER]).deaths
    assert first.spells == ()
    (wotf,) = second.spells
    assert (wotf.failed, wotf.reasons) == (1, ("Can't do that while stunned",))
    assert second.debuffs == ("Bash",)


def test_a_death_with_no_action_of_yours_is_printed_constructed(root: Path) -> None:
    logs = root / "_forever_" / "Logs"
    for old in logs.iterdir():
        old.unlink()
    _write(logs, [_hit("01.000"), _died("01.100")])
    out = _practice(root, "--character", CHAR).stdout
    assert "No casts or damage of yours" in out
    assert "Deaths: 1" in out
    assert "last hit by Gray Bear (melee)" in out

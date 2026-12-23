"""`recap` and `battlehoned recap` (M26-06): battleground matches cut from the
combat log, and the local recap.

Real fixtures: `macos-71139/forever/Logs/WoWCombatLog-060727_055330.txt`,
the one committed log that enters a battleground (Warsong Gulch, entered on
`ZONE_CHANGE,489,...`, written again as `ZONE_CHANGE,0,...` after the log
was switched back on, and left for Thunder Bluff; the log was off for the
match itself), and the two other `macos-71139` logs, which stay in the open
world. Everything else is CONSTRUCTED and labelled so: logs built from the
real beta log's lines (`parser/_world_lines.py`, the lines' units swapped
for invented players and their times set) for the provisional case, the
short blip, the scoreboard join and the figures; crew books built by
`parser/_crew_build.py`. Nothing reads a real install: the CLI tests run on
the `macos-70888/` capture copied into `tmp_path`, with the user data
directory redirected (`test_crewdb.make`).
"""

# ruff: noqa: F811 - `make` is test_crewdb's fixture, imported and requested by name

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from battlehoned import cli, crewbook, recap, syncpacket, worldpvp

sys.path.insert(0, str(Path(__file__).resolve().parent / "parser"))
sys.path.insert(0, str(Path(__file__).resolve().parent))

from _crew_build import KEY_A, KEY_D, MAP, MAP_ID, book, match, player
from _world_lines import (
    FOE_A,
    FOE_D,
    HOSTILE,
    NPC_FLAGS,
    NPC_GUID,
    NPC_NAME,
    OWNER_FLAGS,
    OWNER_GUID,
    OWNER_NAME,
    REAL,
    SPELL_DAMAGE_YOU_TO_NPC,
    hits_you,
    log,
    stamp,
    you_die,
    you_hit,
    you_kill,
    zone,
)
from test_crewdb import Env, make  # noqa: F401 - the fixture

FIXTURES = Path(__file__).resolve().parent / "fixtures"
LOGS_71139 = FIXTURES / "macos-71139" / "forever" / "Logs"
WSG_LOG = LOGS_71139 / "WoWCombatLog-060727_055330.txt"
BASE = worldpvp.seconds_of(stamp(0))
assert BASE is not None
OWNERS: dict[str, str | None] = {OWNER_GUID: None}
# Saved long after every log here: the record is from the session that wrote them.
ME = recap.Character(name="Labchard", realm="Labrealmb", level=29, saved_at=4_000_000_000)
POP_LOG = FIXTURES / "macos-71346" / "forever" / "Logs" / "WoWCombatLog-103127_090234.txt"
POP_OWNER = "Player-9999-00000001"


def _wsg(state: worldpvp.ZoneState) -> bool:
    return state.instance_id == MAP_ID


def _heal(n: int, seconds: int) -> str:
    """The real log's `SPELL_HEAL` line `n` (8: 10 healed, 10 of it over;
    61: 9 healed, none over), its time set. CONSTRUCTED: only the time."""
    line = REAL[n - 1]
    assert "SPELL_HEAL," in line
    return stamp(seconds) + line[line.index("  ") :]


def _spell_kills_you(foe: tuple[str, str], seconds: int) -> str:
    """`foe`'s Touch of the Grave on you, the killing hit: the real
    SPELL_DAMAGE with you and the NPC swapped for `foe` and you (the
    block, which describes the target, then describes you at 0 health).
    CONSTRUCTED."""
    line = (
        SPELL_DAMAGE_YOU_TO_NPC.replace(f'{OWNER_GUID},"{OWNER_NAME}",{OWNER_FLAGS}', "@FOE@")
        .replace(
            f'{NPC_GUID},"{NPC_NAME}",{NPC_FLAGS}', f'{OWNER_GUID},"{OWNER_NAME}",{OWNER_FLAGS}'
        )
        .replace(NPC_GUID, OWNER_GUID)
        .replace("@FOE@", f'{foe[0]},"{foe[1]}",{HOSTILE}')
    )
    head, rest = line.split(",", 1)
    fields = rest.split(",")
    assert fields[11] == OWNER_GUID
    fields[13] = "0"  # the block's current health: you are dead
    return stamp(seconds) + head[head.index("  ") :] + "," + ",".join(fields)


def _write(tmp_path: Path, name: str, data: bytes) -> Path:
    path = tmp_path / name
    path.write_bytes(data)
    return path


def _book_matches(*entries: dict[str, Any]) -> list[crewbook.CrewMatch]:
    return list(crewbook.parse_book(book({}, schema=2, matches=list(entries))).matches)


def _match_lines(exit_at: int | None = 400) -> list[str]:
    lines = [
        zone(100, instance=MAP_ID, name=MAP),
        you_hit(FOE_A, 110),
        you_hit(FOE_D, 120),
        _heal(8, 125),
        _heal(61, 126),
        you_kill(FOE_D, 130),
        hits_you(FOE_A, 200),
        _spell_kills_you(FOE_A, 201),
        you_die(201),
        hits_you(FOE_D, 300, overkill=0),
        you_die(300),
    ]
    if exit_at is not None:
        lines.append(zone(exit_at))
    return lines


# ─── real fixtures ───────────────────────────────────────────────────────────


def test_the_real_warsong_gulch_log_is_one_final_match() -> None:
    (seg,) = recap.cut(WSG_LOG, is_pvp=_wsg)
    assert (seg.zone, seg.map_ids, seg.left) == ("Warsong Gulch", [489, 0], True)
    (m,) = recap.matches([WSG_LOG], OWNERS, is_pvp=_wsg)
    # Entered at 05:56:59.676, left for Thunder Bluff at 06:07:07.208.
    assert (m.status, m.ended_by, m.duration_seconds) == ("final", "left", 608)
    assert (m.kind, m.result, m.scoreboard) == ("battleground", "unknown", False)
    # The log was off for the match: only the auras after the header.
    assert m.logged == 82
    assert m.player == syncpacket.PlayerFigures(damage=0, healing=0, killing_blows=0, deaths=0)
    assert m.killers == [] and m.opponents == [] and m.classes == []
    assert m.summary is None and m.summary_words is not None


def test_the_real_warsong_gulch_log_gives_a_match_summary() -> None:
    (m,) = recap.matches([WSG_LOG], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    s = m.summary
    assert s is not None and m.summary_words is None
    assert (s.map_name, s.map_id, s.kind, s.level, s.status) == (
        "Warsong Gulch",
        489,
        "battleground",
        29,
        "final",
    )
    assert s.started_at == datetime.fromtimestamp(m.started_at, tz=UTC)
    assert s.match_id == syncpacket.make_match_id(s.character, "Warsong Gulch", s.started_at)
    syncpacket.SyncPacket(client_version="0.7.0", scopes=["matches"], items=[s])


def test_the_real_scoreboard_joins_the_match_by_map_and_time() -> None:
    (seg,) = recap.cut(WSG_LOG, is_pvp=_wsg)
    inside = {"at": seg.start + 300, "map": "Warsong Gulch", "map_id": 489, "kind": "bg"}
    after = {**inside, "at": seg.start + 3600}
    found = _book_matches({**inside, "won": True, "team": [], "foes": []}, {**after, "won": False})
    (m,) = recap.matches([WSG_LOG], OWNERS, is_pvp=_wsg, book=found)
    assert (m.scoreboard, m.scoreboard_at, m.result) == (True, seg.start + 300, "win")


@pytest.mark.parametrize(
    "name", ["WoWCombatLog-080227_122158.txt", "WoWCombatLog-081527_132845.txt"]
)
def test_the_real_open_world_logs_show_no_match(name: str) -> None:
    assert recap.matches([LOGS_71139 / name], OWNERS, is_pvp=_wsg) == []


def test_a_match_counts_only_by_its_map_without_a_rule_for_it() -> None:
    """The book's map name alone makes the run a match."""
    assert recap.cut(WSG_LOG, is_pvp=lambda s: False) == []
    assert len(recap.cut(WSG_LOG, is_pvp=lambda s: False, book_maps=["warsong gulch"])) == 1


# ─── constructed ─────────────────────────────────────────────────────────────


def test_constructed_the_figures_killers_and_opponents(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    scoreboard = _book_matches(match([], [KEY_A, KEY_D], at=BASE + 350, won=False))
    players = {
        KEY_A: crewbook.CrewPlayer(key=KEY_A, class_token="ROGUE"),
        KEY_D: crewbook.CrewPlayer(key=KEY_D, class_token="MAGE"),
    }
    (m,) = recap.matches(
        [path],
        OWNERS,
        is_pvp=_wsg,
        book=scoreboard,
        players=players,
        characters={OWNER_GUID: ME},
        region="us",
    )
    assert (m.status, m.ended_by, m.duration_seconds, m.result) == ("final", "left", 300, "loss")
    assert m.foes == [KEY_A, KEY_D] and m.team == []
    # Two spell hits of 10; heals of 10 (all over) and 9 (none over).
    assert m.player == syncpacket.PlayerFigures(damage=20, healing=9, killing_blows=1, deaths=2)
    by = {k.name: k for k in m.killers}
    assert set(by) == {KEY_A, KEY_D}
    assert (by[KEY_A].spell, by[KEY_A].spell_id, by[KEY_A].at_seconds) == (
        "Touch of the Grave",
        1260198,
        101.0,
    )
    assert (by[KEY_D].spell, by[KEY_D].spell_id, by[KEY_D].at_seconds) == (None, None, 200.0)
    ops = {o.name: o for o in m.opponents}
    assert (ops[KEY_D].fights, ops[KEY_D].wins, ops[KEY_D].losses) == (2, 1, 1)
    assert (ops[KEY_A].fights, ops[KEY_A].wins, ops[KEY_A].losses) == (1, 0, 1)
    assert [(c.class_name, c.opponents, c.wins, c.losses) for c in m.classes] == [
        ("MAGE", 1, 1, 1),
        ("ROGUE", 1, 0, 1),
    ]
    assert m.summary is not None and m.summary.result == "loss"
    assert m.summary.opponents == m.opponents and m.summary.killers == m.killers


def test_constructed_a_match_with_no_exit_is_provisional_then_final(tmp_path: Path) -> None:
    open_ = log(*_match_lines(exit_at=None))
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", open_)
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert (m.status, m.ended_by, m.duration_seconds) == ("provisional", None, 200)
    assert m.summary is not None and m.summary.status == "provisional"
    first_id = m.summary.match_id
    # The exit lands: the same match, now final, under the same id.
    path.write_bytes(log(*_match_lines(exit_at=450)))
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert (m.status, m.ended_by, m.duration_seconds) == ("final", "left", 350)
    assert m.summary is not None and m.summary.match_id == first_id


def test_constructed_a_newer_log_makes_a_match_final(tmp_path: Path) -> None:
    older = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines(exit_at=None)))
    newer = _write(tmp_path, "WoWCombatLog-040126_031630.txt", log())
    (m,) = recap.matches([older, newer], OWNERS, is_pvp=_wsg)
    assert (m.status, m.ended_by, m.log) == ("final", "new_log", older.name)


def test_constructed_a_short_blip_is_left_out(tmp_path: Path) -> None:
    lines = [zone(50, instance=MAP_ID, name=MAP), zone(53), *_match_lines()]
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    assert len(recap.cut(path, is_pvp=_wsg)) == 2, "the blip is cut, then left out"
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert m.started_at == BASE + 100 and m.number == 1


def test_constructed_a_provisional_match_under_a_minute_is_not_listed_yet(
    tmp_path: Path,
) -> None:
    lines = [zone(100, instance=MAP_ID, name=MAP), you_hit(FOE_A, 130)]
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    assert recap.matches([path], OWNERS, is_pvp=_wsg) == []


def test_constructed_a_match_with_no_scoreboard_save(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    elsewhere = _book_matches(
        match([], [KEY_A], at=BASE + 350, map_id=30, map="Invented Other Valley"),
        match([], [KEY_A], at=BASE + 5000),  # the same map, after the match
    )
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, book=elsewhere)
    assert (m.scoreboard, m.result, m.foes) == (False, "unknown", [])
    assert {o.name for o in m.opponents} == {KEY_A, KEY_D}, "the log's own opponents stay"
    assert all(o.class_name is None for o in m.opponents) and m.classes == []


def test_constructed_matches_are_newest_first_and_numbered(tmp_path: Path) -> None:
    second = [line.replace(MAP, "Invented Second Valley") for line in _match_lines()]
    lines = [*_match_lines(), *(_shift(line, 1000) for line in second)]
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    got = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert [(m.number, m.map_name) for m in got] == [(1, "Invented Second Valley"), (2, MAP)]


def _shift(line: str, seconds: int) -> str:
    when = worldpvp.seconds_of(line.split("  ", 1)[0])
    assert when is not None
    return stamp(when - BASE + seconds) + line[line.index("  ") :]


def test_constructed_no_summary_without_a_region_or_a_level(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME})
    assert m.summary is None and m.summary_words is not None and "region" in m.summary_words
    no_level = {OWNER_GUID: ME.model_copy(update={"level": None})}
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters=no_level, region="us")
    assert m.summary is None and m.summary_words is not None and "level" in m.summary_words
    # The realm from the log's unit name stands in when the record has none.
    no_realm = {OWNER_GUID: ME.model_copy(update={"realm": None})}
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters=no_realm, region="us")
    assert m.summary is not None and m.summary.character.realm == "LabrealmbPartbPartcPartd"


def test_constructed_a_log_past_the_budget_is_named(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    notes: list[str] = []
    assert recap.matches([path], OWNERS, is_pvp=_wsg, max_bytes=10, notes=notes) == []
    assert notes and path.name in notes[0]


# ─── the command ─────────────────────────────────────────────────────────────


@pytest.fixture
def owner(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(cli, "_owner_guids", lambda lay, account: ({OWNER_GUID: None}, 0))


def _env(make: Any, *, exit_at: int | None = 400) -> Env:
    env: Env = make(
        book(
            {KEY_A: player(**{"class": "ROGUE"}), KEY_D: player()},
            schema=2,
            matches=[match([], [KEY_A, KEY_D], at=BASE + 350, won=True)],
        )
    )
    logs = env.flavor / "Logs"
    logs.mkdir()
    (logs / "WoWCombatLog-040126_021630.txt").write_bytes(log(*_match_lines(exit_at=exit_at)))
    return env


def _json(env: Env, *args: str) -> dict[str, Any]:
    result = env.run("recap", "--json", *args)
    assert result.exit_code == 0, (result.stdout, result.stderr, result.exception)
    data: dict[str, Any] = json.loads(result.stdout)
    cli.RecapReport.model_validate(data)
    return data


def test_constructed_the_command_lists_and_shows_a_match(make: Any, owner: Any) -> None:
    env = _env(make)
    data = _json(env)
    assert (data["total"], data["shown"], data["characters"], data["logs"]) == (1, None, 1, 1)
    (m,) = data["matches"]
    assert (m["status"], m["result"], m["foes"]) == ("final", "win", [KEY_A, KEY_D])
    assert {c["class_name"] for c in m["classes"]} == {"ROGUE", "MAGE"}
    last = _json(env, "--last")
    assert last["shown"] == 1 and last["matches"] == data["matches"]
    assert _json(env, "--match", "1")["matches"] == data["matches"]
    text = env.run("recap", "--last")
    assert text.exit_code == 0, text.output
    for line in last["lines"]:
        assert line in text.stdout
    assert "Status: final (left the battleground)" in text.stdout
    assert f"Killed by {KEY_A} with Touch of the Grave at 1m41s" in text.stdout
    assert "notes: --notes shows them" in text.stdout


def test_constructed_the_command_says_provisional(
    make: Any, owner: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(cli, "_client_running", lambda inst, chosen: True)
    env = _env(make, exit_at=None)
    (m,) = _json(env)["matches"]
    assert m["status"] == "provisional"
    text = env.run("recap")
    assert text.exit_code == 0, text.output
    assert ", provisional: " in text.stdout


def test_constructed_the_command_refuses_a_bad_choice(make: Any, owner: Any) -> None:
    env = _env(make)
    assert env.run("recap", "--last", "--match", "1").exit_code == 2
    assert env.run("recap", "--match", "0").exit_code == 2
    gone = env.run("recap", "--match", "2")
    assert gone.exit_code == 1 and "no match 2: the combat logs show 1 match" in gone.stderr


def test_constructed_the_command_without_your_game_id_says_so(make: Any) -> None:
    env = _env(make)
    data = _json(env)
    assert data["matches"] == [] and "which characters are yours" in data["words"]
    last = _json(env, "--last")
    assert last["matches"] == [] and last["shown"] == 1 and last["words"] == data["words"]


def test_constructed_the_command_is_player_copy(make: Any, owner: Any) -> None:
    from test_cli_player_copy import Install as PlayerCopyInstall
    from test_cli_player_copy import hits

    env = _env(make)
    says = PlayerCopyInstall.of(env.root)
    problems: list[str] = []
    for args in (("recap",), ("recap", "--last", "--notes"), ("recap", "--help")):
        got = env.run(*args)
        assert got.exit_code == 0, got.output
        problems += [f"{' '.join(args)}: {h}" for h in hits(got.stdout + got.stderr, says)]
    assert problems == []


def test_constructed_the_command_with_the_game_closed_says_final(make: Any, owner: Any) -> None:
    """The sandbox's process list holds no client: nothing more will be written."""
    env = _env(make, exit_at=None)
    (m,) = _json(env)["matches"]
    assert (m["status"], m["ended_by"]) == ("final", "client_closed")


# ─── review round 1 ──────────────────────────────────────────────────────────


def test_the_real_queue_pop_is_one_match_and_no_city_match() -> None:
    """The owner's 12-13 log: `489,"Orgrimmar"` then `489,"Warsong Gulch"`."""
    (seg,) = recap.cut(POP_LOG, is_pvp=_wsg)
    assert (seg.zone, seg.map_ids, seg.bg_ids, seg.left) == ("Warsong Gulch", [489], [489], True)
    (m,) = recap.matches(
        [POP_LOG], {POP_OWNER: None}, is_pvp=_wsg, second_names=True, client_running=True
    )
    # From the city-named line (11:47:45.819) to the exit (11:57:50.420).
    assert (m.map_name, m.duration_seconds, m.status, m.ended_by) == (
        "Warsong Gulch",
        605,
        "final",
        "left",
    )
    assert m.started_at == worldpvp.seconds_of("10/31/2027 11:47:45.819-6")
    assert (m.player.killing_blows, m.player.deaths) == (2, 0)
    assert sorted((o.name, o.wins, o.losses, o.fights) for o in m.opponents) == [
        ("Labotheraz-Velmora", 1, 0, 1),
        ("Labotherhd-Storage", 1, 0, 1),
    ]
    assert m.player.damage > 0 and m.owner_guid == POP_OWNER


def test_the_real_queue_pop_names_the_character_by_its_ruleset() -> None:
    who = {POP_OWNER: recap.Character(name="Sandgraal-Rizzen", level=29, saved_at=4_000_000_000)}
    (m,) = recap.matches(
        [POP_LOG],
        {POP_OWNER: None},
        is_pvp=_wsg,
        second_names=True,
        characters=who,
        book_region="US",
    )
    s = m.summary
    assert s is not None
    assert (s.character.name, s.character.realm, s.character.region) == (
        "Sandgraal-Rizzen",
        "Roleplay PvP",
        "us",
    )
    assert s.map_id == 489


def test_constructed_a_pet_and_a_guardian_count_as_your_damage(tmp_path: Path) -> None:
    from _world_lines import pet_hits, pet_spell

    lines = [
        zone(100, instance=MAP_ID, name=MAP),
        you_hit(FOE_A, 110),  # 10
        pet_hits(FOE_A, 111),  # a swing of 14, its block naming you
        pet_spell(FOE_A, 112),  # 10, flags mine and pet
        pet_spell(FOE_A, 113).replace("0x1111", "0x2111"),  # 10, a guardian
        zone(400),
    ]
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg)
    assert m.player.damage == 44


def test_constructed_a_match_running_into_the_next_log_is_one(tmp_path: Path) -> None:
    older = _write(
        tmp_path,
        "WoWCombatLog-040126_021630.txt",
        log(zone(100, instance=MAP_ID, name=MAP), you_hit(FOE_A, 110), you_kill(FOE_A, 120)),
    )
    newer = _write(
        tmp_path,
        "WoWCombatLog-040126_022130.txt",
        b"\r\n".join(
            line.encode("utf-8")
            for line in [
                _shift_header(300),
                zone(300, instance=MAP_ID, name=MAP),
                you_hit(FOE_D, 310),
                you_kill(FOE_D, 320),
                zone(500),
            ]
        )
        + b"\r\n",
    )
    (m,) = recap.matches([older, newer], OWNERS, is_pvp=_wsg)
    assert (m.started_at, m.duration_seconds, m.log) == (BASE + 100, 400, newer.name)
    assert m.player.killing_blows == 2 and m.player.damage == 20


def _shift_header(seconds: int) -> str:
    from _world_lines import HEADER

    return stamp(seconds) + HEADER[HEADER.index("  ") :]


def test_constructed_a_match_in_an_older_log_is_sent_with_its_level_unknown(
    tmp_path: Path,
) -> None:
    """M26-42 (was: no summary, "another session"): the level at the time is
    not known, so the summary carries none; it is never taken from the record."""
    older = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    newer = _write(tmp_path, "WoWCombatLog-040126_031630.txt", log())
    (m,) = recap.matches(
        [older, newer], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us"
    )
    assert m.summary is not None and m.summary_words is None
    assert m.summary.level is None and m.summary.bracket is None
    assert m.summary.level_as_of_last_save is False
    assert m.player.damage > 0


def test_constructed_a_current_session_match_keeps_its_known_level(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    (m,) = recap.matches([path], OWNERS, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert m.summary is not None and m.summary.level == 29


def test_constructed_a_provisional_match_syncs_with_the_last_saves_level(
    tmp_path: Path,
) -> None:
    """The client is running and its last save came before the match: the
    level is the save's, and the summary says so; the save at logout makes
    it the level then, under the same id."""
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines(exit_at=None)))
    early = {OWNER_GUID: ME.model_copy(update={"saved_at": BASE + 50})}
    (m,) = recap.matches(
        [path], OWNERS, is_pvp=_wsg, characters=early, region="us", client_running=True
    )
    assert m.status == "provisional" and m.summary is not None
    assert (m.summary.level, m.summary.level_as_of_last_save) == (29, True)
    first = m.summary.match_id
    path.write_bytes(log(*_match_lines(exit_at=450)))
    late = {OWNER_GUID: ME.model_copy(update={"saved_at": BASE + 500})}
    (m,) = recap.matches(
        [path], OWNERS, is_pvp=_wsg, characters=late, region="us", client_running=False
    )
    assert m.status == "final" and m.summary is not None
    assert (m.summary.level_as_of_last_save, m.summary.match_id) == (False, first)


def test_constructed_the_match_id_takes_the_realm_from_the_log() -> None:
    """A record that later gains a realm does not change the id."""
    log_named = syncpacket.character_ref(
        name="Sandgraal-Rizzen",
        unit_name="Sandgraal-Rizzen-Roleplay PvP-US",
        second_names=True,
        region="us",
    )
    with_realm = syncpacket.character_ref(
        name="Sandgraal-Rizzen",
        realm="Some Later Realm",
        unit_name="Sandgraal-Rizzen-Roleplay PvP-US",
        second_names=True,
        region="us",
    )
    assert log_named == with_realm
    assert isinstance(log_named, syncpacket.CharacterRef) and log_named.realm == "Roleplay PvP"


def test_constructed_no_owning_character_says_so(tmp_path: Path) -> None:
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*_match_lines()))
    two = {"Player-9999-0000000E": None, "Player-9999-0000000F": None}
    (m,) = recap.matches([path], two, is_pvp=_wsg)
    assert m.owner_guid is None
    assert m.summary_words == "the log does not show which of your characters played it"


def test_constructed_character_ref() -> None:
    ref = syncpacket.character_ref(
        name=None,
        unit_name="Sandgraal-Rizzen-Roleplay PvP-US",
        second_names=True,
        book_region="US",
    )
    assert isinstance(ref, syncpacket.CharacterRef)
    assert (ref.name, ref.realm, ref.region) == ("Sandgraal-Rizzen", "Roleplay PvP", "us")
    held = syncpacket.character_ref(name="Sandgraal-Rizzen", realm="Rizzen Realm", region="eu")
    assert isinstance(held, syncpacket.CharacterRef) and held.realm == "Rizzen Realm"
    assert "region" in str(syncpacket.character_ref(name="A", realm="B"))
    assert "realm" in str(syncpacket.character_ref(name="A", region="us"))


def test_constructed_the_logging_character_seen_only_as_a_target_keeps_its_owner(
    tmp_path: Path,
) -> None:
    """Two saved characters; the one writing the log appears only as the
    target of a foe's swings (flags mine and player), never as a source."""
    lines = [
        zone(100, instance=MAP_ID, name=MAP),
        hits_you(FOE_A, 110),
        hits_you(FOE_A, 200),
        zone(400),
    ]
    path = _write(tmp_path, "WoWCombatLog-040126_021630.txt", log(*lines))
    two: dict[str, str | None] = {OWNER_GUID: None, "Player-9999-0000000F": None}
    (m,) = recap.matches([path], two, is_pvp=_wsg, characters={OWNER_GUID: ME}, region="us")
    assert m.owner_guid == OWNER_GUID
    assert m.summary_words != "the log does not show which of your characters played it"

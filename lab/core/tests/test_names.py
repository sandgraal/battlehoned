"""The project's names, now and before the rename (M30-14).

A player's saved data written before 2026-12-22 is `WowLab.lua` with `WowLab*`
variables, and real captures hold it, so every reader takes both names; and
whatever refuses, warns or leaves out by name takes both too, since a name it
does not know passes unseen. CONSTRUCTED INPUT throughout: the captures grade
the readers in their own tests, and these grade only which name is taken.
"""

from __future__ import annotations

from pathlib import Path

import platformdirs
import pytest

from battlehoned import (
    addoninstall,
    crewbook,
    crewcount,
    crewedit,
    desiredstate,
    desktable,
    labaddon,
    luadata,
    names,
    profiles,
    svmerge,
    syncpacket,
    twink,
)

ADDONS = ["Battlehoned", "WowLab"]
MATE = "Constructedmate-Rizzen"


def _book(addon: str, key: str = MATE, on: str = "true") -> bytes:
    return (
        f'\n{addon}CrewDB = {{\n["schema"] = 1,\n["on"] = {on},\n["started"] = 1794950000,\n'
        f'["players"] = {{\n["{key}"] = {{\n["first"] = 1794950000,\n["last"] = 1794950000,\n'
        '["count"] = 1,\n["note"] = "x",\n},\n},\n}\n'
    ).encode()


def test_the_names_are_these() -> None:
    """Spelled out, so that a change of either name is seen here."""
    assert [n.addon for n in names.ADDONS] == ADDONS
    assert names.LAB.variables == (
        "BattlehonedDB",
        "BattlehonedCharDB",
        "BattlehonedCrewDB",
        "BattlehonedDeskDB",
    )
    assert set(names.CREW_VARIABLES) == {
        "BattlehonedCrewDB",
        "BattlehonedDeskDB",
        "WowLabCrewDB",
        "WowLabDeskDB",
    }
    assert (names.USER_FOLDER, names.OLD_USER_FOLDER) == ("battlehoned", "wowlab")


def test_the_addon_battlehoned_installs_has_the_new_name_only() -> None:
    assert addoninstall.ADDON_NAME == labaddon.ADDON_NAME == "Battlehoned"


@pytest.mark.parametrize("addon", ADDONS)
def test_a_characters_record_is_read_under_either_name(addon: str) -> None:
    data = f'{addon}CharDB = {{\n["schema"] = 99,\n}}\n'.encode()
    # Schema 99 is refused by number: the table was found and read.
    with pytest.raises(labaddon.LabAddonError, match="99"):
        labaddon.parse_char(data)
    with pytest.raises(labaddon.LabAddonError, match="99"):
        labaddon.parse_account(data.replace(b"CharDB", b"DB"))


def test_the_new_file_is_chosen_over_the_old_one() -> None:
    at = "WTF/Account/A/1/C/SavedVariables/"
    both = [at + "WowLab.lua", at + "Battlehoned.lua"]
    assert labaddon.choose_lab_file(both) == at + "Battlehoned.lua"
    assert labaddon.choose_lab_file(both[:1]) == at + "WowLab.lua"
    assert labaddon.choose_lab_file([at + "wowlab.lua"]) == at + "wowlab.lua"
    assert labaddon.choose_lab_file([at + "WowLab.lua", at + "battlehoned.lua"]) == (
        at + "battlehoned.lua"
    )
    assert labaddon.choose_lab_file([at + "Questie.lua", at + "WowLab.lua.bak"]) is None


def test_a_record_of_the_game_folder_is_searched_by_both_names() -> None:
    new = "_x_/WTF/Account/A/SavedVariables/Battlehoned.lua"
    old = "_x_/WTF/Account/A/SavedVariables/WowLab.lua"
    assert names.saved_paths(new) == (new, old) == names.saved_paths(old)
    assert names.saved_paths("_x_/WTF/Questie.lua") == ("_x_/WTF/Questie.lua",)


@pytest.mark.parametrize("addon", ADDONS)
def test_the_crew_book_is_read_and_edited_under_the_files_own_name(addon: str) -> None:
    data = _book(addon)
    assert [p.key for p in crewbook.parse_book(data).players] == [MATE]
    assert crewedit.keys_held(data) == [MATE]
    assert crewedit.names_left(data, [MATE])
    left = crewedit.forget(data, [MATE])
    assert MATE.encode() not in left
    assert list(luadata.parse(left).to_python()) == [f"{addon}CrewDB"]


@pytest.mark.parametrize("addon", ADDONS)
def test_the_tooltip_table_is_written_under_the_files_own_name(addon: str) -> None:
    out = desktable.with_table(_book(addon), [], "2026-12-22")
    assert list(luadata.parse(out).to_python()) == [f"{addon}CrewDB", f"{addon}DeskDB"]
    assert desktable.read_table(out) is not None
    assert desktable.keys_held(out) == []


@pytest.mark.parametrize("addon", ADDONS)
def test_a_carried_crew_book_is_counted_under_either_name(addon: str) -> None:
    data = _book(addon)
    assert crewcount.names_the_book(data)
    found = crewcount.carried([("a.lua", data)])
    assert found is not None and (found.on, found.players) == (True, 1)
    damaged = crewcount.carried([("a.lua", f"{addon}CrewDB = {{ oops".encode())])
    assert damaged is not None and damaged.unreadable == 1


def test_a_broken_book_under_one_name_does_not_hide_the_other() -> None:
    for first, second in (ADDONS, ADDONS[::-1]):
        found = crewcount.carried([("a.lua", f"{first}CrewDB = {{}}\n".encode() + _book(second))])
        assert found is not None and found.unreadable == 1  # said, never passed over
    both = _book("Battlehoned") + _book("WowLab", key="Constructedfoe-Rizzen", on="false")
    found = crewcount.carried([("a.lua", both)])
    assert found is not None and (found.on, found.players) == (True, 2)


@pytest.mark.parametrize("addon", ADDONS)
def test_a_merge_keeps_the_addons_own_login_count(addon: str) -> None:
    ours = luadata.parse(f'{addon}CharDB = {{["probe"] = {{["loads"] = 3}}}}\n'.encode())
    theirs = luadata.parse(f'{addon}CharDB = {{["probe"] = {{["loads"] = 9}}}}\n'.encode())
    assert svmerge.read_probe(ours).loads == 3
    merged, kept = svmerge.keep_probe(ours, svmerge.merge(ours, theirs, take="theirs"))
    assert kept and svmerge.read_probe(merged.document).loads == 3


def test_the_addon_profile_carries_both_names() -> None:
    text = Path(str(profiles.__file__)).with_name("profile_presets.toml").read_text("utf-8")
    for addon in ADDONS:
        assert text.count(f'SavedVariables/{addon}.lua"') == 2
        assert f'Interface/AddOns/{addon}"' in text


def test_a_desired_state_file_of_before_the_rename_is_read() -> None:
    words = 'version = 1\nflavor = "_x_"\naccount = "A"\ncharacter = "1/C"\n'
    new = desiredstate.from_toml('format = "battlehoned-desired-state"\n' + words)
    old = desiredstate.from_toml('format = "wowlab-desired-state"\n' + words)
    assert old == new
    assert 'format = "battlehoned-desired-state"' in desiredstate.to_toml(old)
    with pytest.raises(desiredstate.StateFileError):
        desiredstate.from_toml('format = "other-desired-state"\n' + words)


def test_the_players_own_upgrades_file_of_before_the_rename_is_read(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(platformdirs, "user_config_path", lambda app: tmp_path / app)
    folder = tmp_path / "battlehoned"
    folder.mkdir()
    assert twink.user_config_path() == folder / "upgrades.toml"
    (folder / "twink.toml").write_text("[brackets]\ncaps = [39]\n", encoding="utf-8")
    assert list(twink.load_config().config.brackets) == [39]
    (folder / "upgrades.toml").write_text("[brackets]\ncaps = [49]\n", encoding="utf-8")
    assert twink.user_config_path() == folder / "upgrades.toml"
    assert list(twink.load_config().config.brackets) == [49]


def test_the_stored_kind_keeps_its_name_and_the_command_has_its_own() -> None:
    assert "char twink" in syncpacket.REPORT_KINDS
    assert syncpacket.report_command("char twink") == "char upgrades"
    others = [k for k in syncpacket.REPORT_KINDS if k != "char twink"]
    assert [syncpacket.report_command(k) for k in others] == others

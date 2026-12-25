# ruff: noqa: F811
"""`battlehoned setup` (M30-02): the whole setup in one command, on the capture-based
install and the constructed site of `test_cli_sync`. The game-open check, the
tray libraries, the login entry and the companion's start are replaced; the
addon goes into a copy of the fixture install through the real write gate."""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import psutil
import pytest
from test_cli_sync import (  # noqa: F401  (autouse fixtures)
    CODE,
    FOREVER,
    KEY,
    URL,
    Site,
    constructed_match,
    ingests,
    matches,
    reports,
    root,
    site,
    user_data,
)
from test_cli_sync import runner as runner
from test_cli_sync_setup_line import make
from test_loginitem import RUN, FakeRegistry

from battlehoned import cli, companionlock, install, keptroot, loginitem, sync, tray
from battlehoned.cli import _cmd_companion, _cmd_setup, _cmd_sync

_ORIGINAL_START = _cmd_setup._start_companion
_REAL_LOGIN = (loginitem.current, loginitem.command, loginitem.turn_on)
LINE = make(URL, KEY, CODE)
# addon yes, connect yes, opt in yes, send yes,
# start at login yes, start now yes
ALL_YES = "y\ny\ny\ny\ny\ny\n"


class Companion:
    """What the companion step did, instead of doing it."""

    def __init__(self) -> None:
        self.login_on = False
        self.started: list[list[str]] = []


def run(*args: str, stdin: str | None = None) -> Any:
    return runner.invoke(cli.app, ["setup", *args], input=stdin)


@pytest.fixture(autouse=True)
def quiet(monkeypatch: pytest.MonkeyPatch) -> Companion:
    seen = Companion()
    # The owner may be playing: the write gate must not see the real game.
    monkeypatch.setattr(psutil, "process_iter", lambda *a, **k: iter(()))
    monkeypatch.setattr(_cmd_sync, "_setup_missing", lambda *a, **k: {})
    monkeypatch.setattr(_cmd_setup, "_client_running", lambda *a, **k: False)
    monkeypatch.setattr(tray, "_platform", lambda: "darwin")
    monkeypatch.setattr(tray, "load", lambda: object())
    monkeypatch.setattr(_cmd_setup.loginitem, "current", lambda: "on" if seen.login_on else None)
    monkeypatch.setattr(_cmd_setup.loginitem, "command", lambda: ["/x/battlehoned", "companion"])

    def turn_on() -> list[str]:
        seen.login_on = True
        return ["/x/battlehoned"]

    monkeypatch.setattr(_cmd_companion.loginitem, "turn_on", turn_on)
    monkeypatch.setattr(_cmd_setup, "_start_companion", lambda c, g: seen.started.append(c))
    return seen


def addon_dir(root: Path) -> Path:
    return root / FOREVER / "Interface" / "AddOns" / "Battlehoned"


def test_a_first_run_does_every_step_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin=ALL_YES)
    print(done.output)
    assert done.exit_code == 0, done.output
    assert addon_dir(root).is_dir() and (addon_dir(root) / "Battlehoned.toc").is_file()
    assert len(ingests(site)) == 1
    assert sync.read_state().shown is True
    assert quiet.login_on and quiet.started == [["/x/battlehoned", "companion"]]
    assert CODE not in done.output and LINE not in done.output and KEY not in done.output
    for step in ("Step 1 of 4", "Step 2 of 4", "Step 3 of 4", "Step 4 of 4"):
        assert step in done.output
    # In order, once each, and the last number is the number of steps.
    # What a newcomer reads says the Battlehoned addon, never the lab-addon or a packet, and the
    # first send is asked once: the short list is shown, not offered (M30-20).
    said = " ".join(done.output.split())
    assert "lab-addon" not in said and "packet" not in said.lower()
    assert "Show a short list" not in said and said.count("Send this to") == 1
    assert said.index("The short list of everything:") < said.index("Send this to")
    # In order, once each, and the last number is the number of steps.
    heads = [ln for ln in done.output.splitlines() if ln.startswith("Step ")]
    assert [h.split(":")[0] for h in heads] == [f"Step {n} of 4" for n in (1, 2, 3, 4)]


def test_the_official_site_a_newcomer_presses_enter_and_is_asked_once_to_send_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """M30-20. The constructed site stands in for the official one. Enter is yes at
    the addon, the connection, the characters and both companion questions;
    the only answer typed is the one to the send, whose default is no."""
    monkeypatch.setattr(sync, "OFFICIAL_HOST", URL.removeprefix("https://"))
    done = run(LINE, stdin="\n\n\ny\n\n\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "Connect this computer to battlehoned.com? (y or n; Enter for yes)" in said
    assert "Install the Battlehoned addon? (y or n; Enter for yes)" in said
    assert "Send this to " in said and "(y or n; Enter for no)" in said
    assert said.count("Send this to") == 1 and len(ingests(site)) == 1
    assert quiet.login_on and quiet.started
    print(done.output)


def test_with_no_character_at_all_setup_says_there_is_nothing_to_send_yet_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """M30-20: nobody was asked about sending, so the end must not say "You did not say yes"."""
    monkeypatch.setattr(_cmd_sync, "_setup_characters", lambda *a, **k: [])
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "No character was found yet. That is normal right after the Battlehoned addon" in said
    tail = said.split("Step 4 of 4")[-1]
    assert (
        "There is no character to send yet. Play one for a few minutes, log out, close the game, "
        "and run `battlehoned setup` again: it goes on from here." in tail
    )
    assert "You did not say yes" not in said
    assert not quiet.login_on and quiet.started == [] and ingests(site) == []


def test_a_second_run_goes_on_from_there_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    assert run(LINE, stdin=ALL_YES).exit_code == 0
    done = run(stdin="")
    assert done.exit_code == 0, done.output
    assert "already installed and up to date" in done.output
    assert "already logged in" in done.output
    assert "No new character to add" in done.output
    assert "already starts when you log in" in done.output
    assert len(ingests(site)) == 1


def test_the_game_open_stops_before_the_line_is_used_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(_cmd_setup, "_client_running", lambda *a, **k: True)
    done = run(LINE, stdin="y\ny\n")
    assert done.exit_code == 1
    assert "Close the game" in done.output
    assert not addon_dir(root).exists()
    assert site.requests == [] and not sync.site_path().exists()


def test_game_not_found_asks_for_the_folder_and_says_it_is_not_kept_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin=f"{root}\n" + ALL_YES)
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "could not find your World of Warcraft folder" in said
    assert "keeps its folder" in said
    assert "only in the usual places" not in said
    assert keptroot.read() == root
    assert len(ingests(site)) == 1


def test_game_not_found_and_no_answer_stops_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin="")
    assert done.exit_code != 0
    assert "battlehoned setup --root" in done.output
    assert site.requests == []


def test_a_wrong_folder_stops_constructed(
    site: Site, root: Path, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin=f"{tmp_path}\n")
    assert done.exit_code != 0
    assert "does not hold the game" in done.output
    assert site.requests == []


def test_a_character_with_no_record_yet_says_so_and_still_succeeds_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    (root / FOREVER / "WTF" / "Account" / "LABACCOUNTA" / "1" / "Newcomer").mkdir()
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "Newcomer: not played with the Battlehoned addon yet" in said
    assert "play each new character for a few minutes" in said
    rows = {r.character for r in sync.read_state().characters}
    assert "1/Newcomer" in rows and "1/Sandgraal-Rizzen" in rows


def test_a_refused_host_changes_nothing_but_the_addon_constructed(
    site: Site, root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin="y\nn\n")
    assert done.exit_code == 1, done.output
    assert "Nothing was saved and nothing was sent" in done.output
    assert site.requests == []
    assert not sync.site_path().exists() and not sync.device_path().exists()
    assert not quiet.login_on and quiet.started == []


def test_no_tray_extra_says_the_one_command_and_succeeds_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def missing() -> object:
        raise tray.TrayUnavailableError("no")

    monkeypatch.setattr(tray, "load", missing)
    done = run(LINE, stdin="y\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert 'uv tool install --python 3.12 "battlehoned[tray]"' in " ".join(done.output.split())
    assert not quiet.login_on and quiet.started == []
    assert len(ingests(site)) == 1


def test_declining_the_addon_goes_on_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin="n\ny\ny\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert not addon_dir(root).exists()
    assert "battlehoned addon install lab" in done.output
    assert len(ingests(site)) == 1


def test_sync_setup_still_leaves_a_character_with_no_record_for_later_constructed(
    site: Site, reports: dict[str, Any], root: Path
) -> None:
    (root / FOREVER / "WTF" / "Account" / "LABACCOUNTA" / "1" / "Newcomer").mkdir()
    done = runner.invoke(cli.app, ["sync", "setup", LINE], input="y\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert {r.character for r in sync.read_state().characters} == {"1/Sandgraal-Rizzen"}


# ─── Windows (simulated: paths, shell, registry and process flags) ───────────


def test_a_game_under_program_files_x86_with_spaces_is_found_constructed(
    site: Site, reports: dict[str, Any], root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    spaced = tmp_path / "Program Files (x86)" / "World of Warcraft"
    spaced.parent.mkdir()
    shutil.copytree(root, spaced)
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [spaced])
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert (addon_dir(spaced) / "Battlehoned.toc").is_file()
    assert "only in the usual places" not in " ".join(done.output.split())


def test_the_windows_default_places_hold_program_files_x86_constructed() -> None:
    got = install.default_roots("win32", drives=["C:\\"], environ={})
    assert any("Program Files (x86)" in str(p) for p in got)


def test_a_typed_windows_folder_in_quotes_with_crlf_is_taken_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    monkeypatch.setattr(_cmd_setup, "_shell", lambda: "powershell")
    done = run(LINE, stdin=f'"{root}"\r\n' + ALL_YES)
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    # PowerShell quoting for the path with a space in it
    assert f"battlehoned setup --root '{root}'" in said


def test_windows_login_writes_the_run_value_and_starts_the_exe_detached_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    tmp_path: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    registry = FakeRegistry()
    tool = tmp_path / "tool bin"
    tool.mkdir()
    for name in ("python", "battlehoned.exe"):
        (tool / name).write_text("", encoding="utf-8")
    monkeypatch.setattr(sys, "executable", str(tool / "python"))
    monkeypatch.setattr(tray, "_platform", lambda: "win32")
    monkeypatch.setattr(loginitem, "_platform", lambda: "win32")
    monkeypatch.setattr(loginitem, "_winreg", lambda: registry)
    monkeypatch.setattr(_cmd_setup.loginitem, "current", _REAL_LOGIN[0])
    monkeypatch.setattr(_cmd_setup.loginitem, "command", _REAL_LOGIN[1])
    monkeypatch.setattr(_cmd_companion.loginitem, "turn_on", _REAL_LOGIN[2])
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    line = f'"{tool / "battlehoned.exe"}" companion --tray'
    assert registry.keys[RUN][loginitem.VALUE] == (line, 1)
    assert quiet.started == [[str(tool / "battlehoned.exe"), "companion", "--tray"]]


def test_windows_starts_the_companion_detached_with_no_console_constructed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    seen: dict[str, Any] = {}

    def popen(command: list[str], **kwargs: Any) -> SimpleNamespace:
        seen.update(kwargs, command=command)
        return SimpleNamespace()

    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(subprocess, "Popen", popen)
    _ORIGINAL_START(["C:\\tool bin\\battlehoned.exe", "companion", "--tray"], tmp_path)
    # CREATE_NO_WINDOW and CREATE_NEW_PROCESS_GROUP; never CREATE_NEW_CONSOLE
    # (0x10), a window whose closing stopped the companion (M30-11).
    assert seen["creationflags"] == 0x08000000 | 0x200
    assert "start_new_session" not in seen and seen["shell"] is False
    assert seen["env"][install.ENV_ROOT] == str(tmp_path)


def test_no_tray_on_another_system_says_so_and_succeeds_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(tray, "_platform", lambda: "linux")
    done = run(LINE, stdin="y\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "macOS and Windows" in " ".join(done.output.split())


# ─── M30-02 review: a first run with nothing to send, flavors, listing ───────


def _no_records(root: Path) -> None:
    for f in (root / FOREVER / "WTF").rglob("WowLab.lua"):
        if f.parent.parent.name != "LABACCOUNTA":  # the character records only
            f.unlink()


def test_a_first_run_with_no_record_asks_once_and_sets_up_the_companion_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    _no_records(root)
    # addon yes, connect yes, opt in yes, example no, allow yes, login yes, now yes
    done = run(LINE, stdin="y\ny\ny\nn\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "not read (" not in said and "Nothing new to send" not in said
    assert "Nothing is ready to send yet" in said
    assert "Look at an example of what would be sent first?" in said
    assert "normal right after the Battlehoned addon was installed" in said
    state = sync.read_state()
    # setup's yes is its own record, tied to this login; `shown` is `battlehoned sync`'s
    assert state.shown is False and state.consent is not None and ingests(site) == []
    assert [(r.character, r.scopes) for r in state.consent.rows] == [
        ("1/Sandgraal-Rizzen", ["matches", "gear_talents", "reports"])
    ]
    assert quiet.login_on and quiet.started
    tail = said.split("Step 4 of 4")[-1]
    assert "play each new character for a few minutes" in tail
    assert "sends everything you chose by itself once the game is closed" in tail


def test_the_example_packet_is_labelled_made_up_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    _no_records(root)
    done = run(LINE, stdin="y\ny\ny\ny\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "An example with made-up values" in done.output and "Yourcharacter" in done.output


def test_a_no_to_the_consent_changes_nothing_and_says_what_to_do_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    _no_records(root)
    done = run(LINE, stdin="y\ny\ny\nn\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "Run battlehoned setup again after you have played" in said
    assert sync.read_state().shown is False and not quiet.login_on and quiet.started == []


def sent_realm_of_last(site: Site) -> str:
    return str(ingests(site)[-1]["body"]["packet"]["items"][0]["character"]["realm"])


def test_the_realm_comes_from_the_combat_log_when_the_record_has_none_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    """The real Forever record has no realm of its own (`realm_absent`): the
    realm is the one a combat log line gives the character."""
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    (sent,) = ingests(site)
    character = sent["body"]["packet"]["items"][0]["character"]
    assert character["realm"] == "Roleplay PvP"
    # The log is gone, but the realm it gave was kept: a second run still knows it.
    shutil.rmtree(root / FOREVER / "Logs")
    sync.update_state(lambda s: s.without_sent(sync.read_device().url))  # type: ignore[union-attr]
    again = run(stdin="n\ny\ny\ny\n")
    assert "realm is not known" not in " ".join(again.output.split())
    assert sent_realm_of_last(site) == "Roleplay PvP"


def test_several_game_versions_are_asked_about_and_the_line_never_printed_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    shutil.copytree(root / FOREVER, root / "_retail_")
    done = run(LINE, stdin="_forever_\n" + ALL_YES)
    assert done.exit_code == 0, done.output
    assert "More than one game version" in done.output
    assert LINE not in "".join(done.output.split()) and CODE not in done.output
    assert addon_dir(root).is_dir() and not (root / "_retail_" / "Interface").exists()


def test_the_sync_setup_line_is_not_rebuilt_into_the_flavor_error_constructed(
    site: Site, root: Path
) -> None:
    shutil.copytree(root / FOREVER, root / "_retail_")
    done = runner.invoke(cli.app, ["sync", "setup", LINE, "--flavor", "nope"], input="n\n")
    assert LINE not in "".join(done.output.split()) and CODE not in done.output
    from battlehoned.cli import _common

    shown = _common._with_flavor_lines(install.discover())
    assert "wls1." not in shown and CODE not in shown


def test_the_addon_step_lists_the_files_as_addon_install_does_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin=ALL_YES)
    assert "Install the Battlehoned addon into" in done.output
    assert "create   " in done.output and "Battlehoned.toc" in done.output
    assert "  from " in done.output


def test_a_character_the_player_said_no_to_is_not_waiting_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    (root / FOREVER / "WTF" / "Account" / "LABACCOUNTA" / "1" / "Newcomer").mkdir()
    # addon yes, connect yes, opt in NO
    done = run(LINE, stdin="y\ny\nn\n")
    assert done.exit_code == 0, done.output
    assert "play each new character" not in " ".join(done.output.split())


def test_a_crew_book_from_an_old_login_waits_and_the_companion_goes_on_constructed(
    site: Site, reports: dict[str, Any], matches: list[Any], root: Path, quiet: Companion
) -> None:
    """The owner's third first-run bug: an old login had `crew` on; the new
    login (through setup) reset `crew_shown`. Setup says the crew book waits,
    sends the rest, and the companion's pass sends a match and does not stop."""
    flavor = install.discover().flavors[0].folder
    old = sync.CharacterScopes(
        flavor=flavor,
        account="LABACCOUNTA",
        character="1/Sandgraal-Rizzen",
        scopes=["matches", "gear_talents", "crew"],
        set_at="2026-12-01T00:00:00+00:00",
    )
    sync.update_state(
        lambda s: s.with_scopes(old).model_copy(update={"crew_shown": [(flavor, "LABACCOUNTA")]})
    )
    # addon yes, connect yes (no new character to ask about), send yes
    done = run(LINE, stdin="y\ny\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "its crew book is switched on from before" in said
    assert "battlehoned sync --show" in said and "--off crew" in said
    assert sync.read_state().crew_shown == [] and sync.read_state().shown is True
    matches.append(constructed_match("final"))
    from battlehoned.cli import _cmd_companion

    result = _cmd_companion._one_pass(None, None)
    assert result.sent and not result.stop
    for call in ingests(site):
        assert "crew" not in call["body"]["packet"].get("scopes", [])


def test_the_companion_names_what_is_missing_when_nothing_was_agreed_constructed(
    site: Site, root: Path
) -> None:
    from battlehoned.cli import _cmd_companion

    result = _cmd_companion._one_pass(None, None)
    assert result.idle and not result.stop and "Finish the setup" in (result.message or "")
    assert "first packet" not in (result.message or "")


def test_an_unreachable_site_says_what_to_do_next_constructed(
    site: Site, root: Path, quiet: Companion
) -> None:
    site.down = True
    sync.save_site("https://constructedsite.supabase.co", "sb_publishable_" + "constructed" * 2)
    done = run(stdin="y\n")  # not logged in: it asks for a line, gets none
    assert done.exit_code != 0
    from battlehoned.cli import _cmd_companion

    assert "internet connection" in _cmd_companion._UNREACHABLE
    assert "My account" in _cmd_companion._UNREACHABLE


def test_a_login_that_cannot_reach_the_site_says_what_to_do_constructed(
    site: Site, root: Path, quiet: Companion
) -> None:
    site.down = True
    done = run(LINE, stdin="y\ny\n")
    assert done.exit_code != 0
    said = " ".join(done.output.split())
    assert "internet connection" in said and "battlehoned setup again" in said


# ─── M30-09: the kept folder, one companion, a declined send ─────────────────


def test_a_folder_outside_the_usual_places_is_kept_and_said_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "keeps its folder" in said and "nothing is written in the game" in said
    assert keptroot.read() == root
    assert root not in keptroot.kept_path().parents  # never in the install
    assert '"flavor' not in keptroot.kept_path().read_text()
    # next time, with nothing named, the kept folder is found
    monkeypatch.delenv(install.ENV_ROOT)
    again = runner.invoke(cli.app, ["install", "show"])
    assert "found by the folder battlehoned kept" in again.output


def test_a_usual_place_is_not_kept_constructed(
    site: Site, reports: dict[str, Any], root: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [root])
    done = run(LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert keptroot.read() is None and "keeps its folder" not in done.output


def test_setup_root_changes_the_kept_folder_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [])
    other = tmp_path / "Other Games" / "World of Warcraft"
    shutil.copytree(root, other)
    keptroot.save(other)
    monkeypatch.delenv(install.ENV_ROOT)
    done = run("--root", str(root), LINE, stdin=ALL_YES)
    assert done.exit_code == 0, done.output
    assert "It replaces" in " ".join(done.output.split())
    assert keptroot.read() == root


def test_a_kept_folder_that_is_gone_is_said_and_the_usual_places_are_tried_constructed(
    root: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    keptroot.save(tmp_path / "gone" / "World of Warcraft")
    monkeypatch.delenv(install.ENV_ROOT)
    monkeypatch.setattr(install, "default_roots", lambda *a, **k: [root])
    done = runner.invoke(cli.app, ["install", "show"])
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "is not there any more" in said and "found by a default location" in said


def test_an_already_running_companion_is_said_and_not_started_again_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(companionlock, "running", lambda: True)
    done = run(LINE, stdin="y\ny\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "The companion is already running." in done.output
    assert "Start the companion now?" not in done.output
    assert quiet.started == []


def test_a_companion_still_quitting_is_said_as_such_and_not_started_constructed(
    site: Site,
    reports: dict[str, Any],
    root: Path,
    quiet: Companion,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(companionlock, "running", lambda: True)
    monkeypatch.setattr(companionlock, "quitting", lambda: True)
    done = run(LINE, stdin="y\ny\ny\ny\ny\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "The companion is still quitting" in said and "already running" not in said
    assert quiet.started == []


def test_a_no_to_the_send_says_nothing_was_sent_and_a_rerun_goes_on_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    done = run(LINE, stdin="y\ny\ny\nn\n")
    assert done.exit_code == 0, done.output
    said = " ".join(done.output.split())
    assert "Nothing was sent. Run battlehoned setup again and it goes on from here" in said
    assert ingests(site) == [] and not quiet.login_on and quiet.started == []
    assert "Step 4 of 4" not in done.output
    # the second run: addon current, already logged in, this time yes
    second = run(stdin="y\ny\ny\n")
    assert second.exit_code == 0, second.output
    assert "already installed" in second.output and len(ingests(site)) == 1
    assert quiet.login_on


def test_a_no_to_the_send_still_offers_the_companion_when_a_packet_was_shown_before_constructed(
    site: Site, reports: dict[str, Any], root: Path, quiet: Companion
) -> None:
    assert run(LINE, stdin="y\ny\ny\nn\n").exit_code == 0
    sync.update_state(lambda s: s.model_copy(update={"shown": True}))
    done = run(stdin="n\ny\ny\n")
    assert done.exit_code == 0, done.output
    assert "Nothing was sent" in done.output and "Step 4 of 4" in done.output
    assert quiet.login_on


def test_the_same_no_in_sync_setup_still_ends_the_command_constructed(
    site: Site, reports: dict[str, Any], root: Path
) -> None:
    done = runner.invoke(cli.app, ["sync", "setup", LINE], input="y\ny\nn\n")
    assert ingests(site) == []
    assert "Step 5" not in done.output

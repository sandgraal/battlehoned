"""The README's first screen says what M13-10 requires, and nothing in it is stale.

The first screen is everything above the marker comment the README carries
(`FIRST_SCREEN_END`). These tests pin, against the repository as it is:

- the one wheel install line is byte for byte the v0.7.0 line `test_release.py`
  pins as `INSTALL_V070`, the line `scripts/release_check.py` prints for
  v0.7.0 with the published wheel's hash, as the release notes carry it
  (2026-12-01, as M18-09 did for v0.3.0; the v0.1.0, v0.2.1, v0.3.0,
  v0.4.0, v0.5.0 and v0.6.0 lines, `INSTALL_V010`, `INSTALL_V021`,
  `INSTALL_V030`, `INSTALL_V040`, `INSTALL_V050` and `INSTALL_V060`, are history);
  beside it are the
  PyPI lines, `uvx` to try and `uv tool install battlehoned` to install, added
  after the first PyPI upload (v0.2.1, 2026-11-14), and the upgrade note;
- every `battlehoned ...` invocation anywhere in the README names a command, and
  options, that exist in the Click tree (the wiki checker's own walk), and the
  three first commands are leaves of it;
- the platform claims match the CI workflows, read from the runners of the
  jobs that run pytest (Linux in `ci.yml`, macOS in `macos.yml` since
  M18-15, Windows in `windows.yml`, called "Paused" while that workflow starts only by hand,
  M22-27), and macOS is called "Supported" only while its recorded
  first run on a real install (`MACOS_RECORD`) exists and is linked;
- the statements ADR-0029's and ADR-0031's owner rulings ask for are there.
- the first screen leads with what a player gets, names no ticket or ADR,
  and the roadmap is a link to the wiki's Roadmap page (M16-33).

Reads README.md and the workflow files; writes only a copy of the README
into `tmp_path` for the wiki checker.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import yaml

# The modules those test files already loaded: loading them again would replace
# them in sys.modules and break identity checks elsewhere.
from test_check_wiki import cw, gen
from test_release import INSTALL_V070, WHEEL_V070_SHA256, rc

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / "README.md"
WORKFLOWS = ROOT / ".github" / "workflows"
FIRST_SCREEN_END = "<!-- The first screen ends here"
WIKI = "https://github.com/sandgraal/battlehoned/wiki"
FIRST_COMMANDS = ("battlehoned doctor", "battlehoned char list", "battlehoned snap create")
# ADR-0031's human half for macOS: the owner's recorded first run on a real install.
MACOS_RECORD = ROOT / "docs" / "handoffs" / "M13-10-macos.md"


def _readme() -> str:
    return README.read_text(encoding="utf-8")


def _first_screen() -> str:
    text = _readme()
    assert text.count(FIRST_SCREEN_END) == 1, "the README marks where its first screen ends, once"
    return text.split(FIRST_SCREEN_END, 1)[0]


def _install_lines(text: str) -> list[str]:
    return [
        line.strip() for line in text.splitlines() if line.strip().startswith("uv tool install")
    ]


# M16-32: the PyPI lines, added once `battlehoned` 0.2.1 was on PyPI (2026-11-14).
TRY_PYPI = "uvx --python 3.12 battlehoned doctor"
INSTALL_PYPI = "uv tool install --python 3.12 battlehoned"


def test_one_wheel_install_line_and_it_is_the_v070_line() -> None:
    release = rc.parse_version("0.7.0")
    assert rc.install_line("sandgraal/wowlab", release, WHEEL_V070_SHA256) == (
        # The wheel of v0.7.0 has the project's name of then (M30-14).
        INSTALL_V070.replace("/wowlab-0.7.0-", "/battlehoned-0.7.0-")
    )
    assert _install_lines(_readme()) == [INSTALL_PYPI, INSTALL_V070], (
        "two install lines: PyPI's, then the v0.7.0 wheel's"
    )
    wheels = [line for line in _install_lines(_readme()) if ".whl" in line]
    assert wheels == [INSTALL_V070], "exactly one wheel install line, the v0.7.0 one"
    assert INSTALL_V070 + "\n" in _first_screen(), "on the first screen, on a line of its own"


def test_the_pypi_lines_come_first() -> None:
    screen = _first_screen()
    readme = _readme()
    assert readme.count(TRY_PYPI) == 1
    assert [line.strip() for line in readme.splitlines() if "uvx" in line and "`" not in line] == [
        TRY_PYPI
    ], "one uvx line, the PyPI one"
    for line in (TRY_PYPI, INSTALL_PYPI):
        assert f"\n{line}\n" in screen, f"{line} on the first screen, on a line of its own"
    assert screen.index(TRY_PYPI) < screen.index(INSTALL_PYPI) < screen.index(INSTALL_V070)
    assert "uv tool uninstall" not in readme, "no upgrade notes: nobody has an older install"
    # The distribution is `battlehoned` since M30-14: no `--from wowlab-core` workaround is left.
    assert "--from wowlab-core" not in readme


def test_every_battlehoned_invocation_exists_in_the_click_tree(tmp_path: Path) -> None:
    (tmp_path / "README.md").write_text(_readme(), encoding="utf-8")
    checker = cw.Checker(root_dir=tmp_path)
    checker.load()
    checker.check_commands(gen.root_command())
    assert [str(f) for f in checker.failures] == []
    for command in FIRST_COMMANDS:
        assert command in checker.covered_leaves, f"{command} is a leaf the README reaches"


def test_the_first_screen_names_the_three_first_commands_and_the_wiki() -> None:
    screen = _first_screen()
    for command in FIRST_COMMANDS:
        assert re.search(rf"^{re.escape(command)}(\s|$)", screen, re.MULTILINE), command
    assert f"]({WIKI})" in screen


def test_the_first_screen_states_the_trust_model() -> None:
    screen = _first_screen()
    for phrase in (
        "**Reads never write.**",
        "asks first",
        "takes a backup before it writes",
        "`battlehoned undo` reverses",
        "**Nothing is uploaded unless you opt in.**",
        "Only `battlehoned sync` uploads, and only what you opted into",
        "wago.tools",
    ):
        assert phrase in screen, phrase


# ADR-0019's and ADR-0031's amendments of 2026-10-19 (M15-02): a link the
# player clicks (the Character tab's dressing-room link) is their browser's
# traffic, not battlehoned's; each trust-model sentence says so.
# The clause says what the click carries. Since the amendments of 2026-11-23
# (M21-01) that may be names as well as game ids. It promises nothing about
# what the site does with them.
LINK_CLAUSE = (
    "and a link you click opens in your own browser, carrying a character's name, "
    "realm, region and guild, and game ids to that site"
)
SECURITY = ROOT / "SECURITY.md"


# Since M16-07 the README says what leaves the machine once, in the generated
# block (`battlehoned.disclosure`, `lab/core/tests/test_disclosure.py` is its
# drift test); its link row carries the same payload LINK_CLAUSE names. The
# README's copy of the block follows the latest release (M21-01), so here it
# is checked for its place on the first screen, not for its words.
LINK_PAYLOAD = "a character's name, realm, region and guild, and game ids"


def test_the_trust_model_sentences_name_the_clicked_link() -> None:
    from battlehoned import disclosure

    screen = _first_screen()
    assert disclosure.BEGIN in screen and disclosure.END in screen, (
        "the network block is on the first screen"
    )
    (link,) = [row for row in disclosure.ROWS if "dressing room" in row]
    assert "opens in your own browser, and only when you click it" in link
    assert LINK_PAYLOAD in link and LINK_PAYLOAD in LINK_CLAUSE
    row = next(
        line
        for line in _readme().splitlines()
        if "**Nothing is uploaded unless you opt in.**" in line
    )
    assert '"What leaves your machine"' in row, "the promise row points at the block"
    assert "wago.tools" not in row, "and does not say it a second time"
    security = " ".join(SECURITY.read_text(encoding="utf-8").split())
    # M22-11 (ADR-0040 (2)): the Blizzard profile fetch is the second kind of
    # traffic and the second exception, named where the rule is.
    assert (
        "**What leaves the machine, and only that.** The network traffic is downloading "
        "public game tables, the Blizzard profile fetch (`battlehoned blizzard fetch`; "
        "ADR-0040 (2)), the GitHub addon requests, opt-in sync with the companion, "
        + LINK_CLAUSE + "."
        in security
    )
    # ADR-0055: the SteamGridDB art fetch and `battlehoned ui` are gone.
    assert "SteamGridDB" not in security and "steamgriddb" not in security
    assert "battlehoned ui" not in security and "battlehoned art" not in security
    assert (
        "Anything that transmits data read from an install is a vulnerability, with these "
        "exceptions, each held to its limits:" in security
    )
    assert (
        "when a report is built, account folder names are removed from it and every path "
        "in it is cut to its place in the game folder or a placeholder, and at send time a "
        "report that still holds an email address, a BattleTag, a GUID or a home folder's "
        "path is refused." in security
    )
    assert (
        "the sync device token in battlehoned's data folder, readable only by the player"
        in security
    )


def _jobs(name: str) -> dict[str, Any]:
    data = yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))
    jobs = data["jobs"]
    assert isinstance(jobs, dict)
    return jobs


def _runs_the_lab_suite(job: dict[str, Any]) -> bool:
    """A step runs pytest over the Lab suite: no path (the whole suite) or lab/core/tests."""
    for step in job.get("steps", []):
        run = str(step.get("run", ""))
        if re.search(r"\bpytest\b", run) and "tests/harness" not in run:
            return True
    return False


def _suite_runners(name: str) -> set[str]:
    """The runners of the jobs in workflow `name` that run the Lab suite, not of every job."""
    found: set[str] = set()
    for job in _jobs(name).values():
        if not _runs_the_lab_suite(job):
            continue
        runs_on = job.get("runs-on", "")
        if "matrix.os" in str(runs_on):
            found |= {row["os"] for row in job["strategy"]["matrix"]["include"]}
        else:
            found.add(str(runs_on))
    return found


def test_the_platform_claims_match_ci() -> None:
    screen = _first_screen()
    assert "| macOS | **Supported.** CI runs the test suite on macOS" in screen
    assert "| Linux | **Untested.** CI runs the test suite on Linux" in screen
    assert _suite_runners("ci.yml") == {"ubuntu-latest"}
    assert _suite_runners("macos.yml") == {"macos-latest"}
    # M30-11: the Windows suite runs nightly again (it was paused from
    # M22-24, ADR-0031 amendment of 2026-11-24), and the README says that
    # nobody has yet run battlehoned on a real Windows PC. The apps stay withdrawn
    # (ADR-0031 amendment of 2026-11-30).
    assert _suite_runners("windows.yml") == {"windows-latest"}
    assert set(_windows_triggers()) == {"schedule", "workflow_dispatch"}
    assert (
        "| Windows | **Supported, not yet run by a person on a real PC.** CI runs the test "
        "suite on Windows every night."
    ) in screen
    assert "Paused" not in screen and "not supported for now" not in _readme()
    for gone in ("macos-arm64", "windows-x64", "the-mac-app", "Mac app", "Windows app"):
        assert gone not in _readme()
    assert (
        "uv tool upgrade battlehoned" in screen
        and "pipx install --python python3.12 battlehoned" in screen
    )


def _windows_triggers() -> dict[str, Any]:
    data = yaml.safe_load((WORKFLOWS / "windows.yml").read_text(encoding="utf-8"))
    # PyYAML reads the bare key `on` as the boolean True.
    on = data.get("on", data.get(True))
    assert isinstance(on, dict)
    return on


def test_macos_is_supported_only_with_a_recorded_first_run() -> None:
    """ADR-0031: supported needs CI and a recorded human first run on a real install."""
    screen = _first_screen()
    if "| macOS | **Supported.**" in screen:
        assert MACOS_RECORD.is_file(), "macOS is called supported with no recorded first run"
        assert f"]({MACOS_RECORD.relative_to(ROOT).as_posix()})" in screen


def test_the_readme_names_no_removed_command() -> None:
    """ADR-0055: `battlehoned ui` and the `battlehoned art` commands are gone, block included."""
    readme = _readme()
    assert "battlehoned ui" not in readme and "battlehoned art" not in readme
    assert "SteamGridDB" not in readme
    assert "Not in a release yet" not in readme, "the release ships the companion"


def test_the_first_steps_say_what_the_game_writes_and_when() -> None:
    screen = " ".join(_first_screen().split())
    # SavedVariables: written at logout or /reload, so battlehoned shows the previous session.
    assert "written by the game only at logout or `/reload`" in screen
    assert "the game overwrites any edit made to those files while it runs" in screen
    # The combat log exists only while the game is told to write it.
    assert "only while `/combatlog` is on, or while an addon" in screen
    # Server-side settings sync can replace a restored file.
    assert "`synchronizeConfig`, `synchronizeBindings`, `synchronizeMacros`" in screen
    assert "a backup cannot restore them" in screen
    # Network and path claims stay as exact as the code: paths are cut, not withheld.
    assert "absolute paths" in screen and "your home folder's path" in screen
    assert "works without the site, and makes a network request only when you ask" in screen
    assert "unofficial tool: not affiliated with or endorsed by Blizzard" in screen
    assert "bronze-final" not in _readme()


# M16-08 (owner Q11): what the captures behind the parsers cover, said plainly.
TESTED_ON = (
    "battlehoned is built and tested on Forever on macOS; retail and Windows SavedVariables "
    "are untested."
)


def test_the_first_screen_says_what_it_was_tested_on() -> None:
    assert TESTED_ON in _first_screen()


# The first screen leads with what a player gets (the toolkit, the companion, the
# site), and the roadmap lives on the wiki (M16-33).
ROADMAP = WIKI + "/Roadmap"
LEADS = (
    "A toolkit for your game folder.",
    "A companion.",
    "The site.",
)
LEAD_COMMANDS = (
    "battlehoned char history",
    "battlehoned addons check",
    "battlehoned binds coach",
    "battlehoned recap",
)
AFFILIATION = (
    "It is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft "
    "and Blizzard Entertainment are trademarks or registered trademarks of Blizzard "
    "Entertainment, Inc.; all other names and marks belong to their owners."
)


def test_the_first_screen_leads_with_what_a_player_gets() -> None:
    screen = _first_screen()
    install = screen.index("## Install")
    for phrase in LEADS:
        assert phrase in screen, phrase
        assert screen.index(phrase) < install, f"{phrase} comes before the install lines"
    for command in LEAD_COMMANDS:
        assert re.search(rf"^{re.escape(command)}(\s|$)", _readme(), re.MULTILINE), command
    # ADR-0055: every character in one place is a command now, not a page.
    assert "`battlehoned char list --summary` lists every character" in screen
    assert "`battlehoned addon install lab`, then log out or `/reload` once" in screen
    # What a snapshot cannot hold is said where the promise is made.
    assert "Action bars and talents are kept on Blizzard's servers" in screen
    # The companion and the site: setup, the tray extra and the opt-in start at login.
    # Shown inline, not as a fenced block: they need a site login, so the doc-example
    # sandbox cannot run them (the click-tree test still checks each exists).
    for command in (
        "battlehoned sync setup",
        "battlehoned sync --show",
        "battlehoned companion",
        "battlehoned companion login on",
    ):
        assert f"- `{command}` " in _readme(), command
    assert "battlehoned[tray]" in _readme()
    assert AFFILIATION in " ".join(_readme().split())


def test_the_roadmap_lives_on_the_wiki() -> None:
    """The waves, the plans and the full vision moved to the wiki's Roadmap page."""
    readme = _readme()
    assert f"]({ROADMAP})" in readme or f'href="{ROADMAP}"' in readme
    for gone in ("The full vision", "What's planned next", "Where it is now", "Wave 6"):
        assert gone not in readme, gone


def test_the_player_part_names_no_ticket_or_decision() -> None:
    """Player copy names no ticket, ADR or invariant id (.claude/rules/player-copy.md).

    A link's target may be a document path; what a player reads may not."""
    screen = _first_screen()
    shown = re.sub(r"\]\([^)]*\)", "]", re.sub(r"<!--.*?-->", "", screen, flags=re.DOTALL))
    for pattern in (r"\bM\d{2}-\d+", r"\bADR-\d{4}", r"\bL[1-8]\b"):
        assert not re.search(pattern, shown), pattern


def test_redacted_output_is_not_promised_for_later() -> None:
    for name in ("SECURITY.md", "CONTRIBUTING.md"):
        text = " ".join((ROOT / name).read_text(encoding="utf-8").split())
        assert "`battlehoned doctor --redact`" in text, name
        assert "once it ships" not in text, name

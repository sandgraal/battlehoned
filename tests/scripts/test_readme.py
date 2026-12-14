"""The README's first screen says what a player needs first, and nothing in it is stale.

The README was written from scratch for the release that ships M25 (M25-51,
owner decision of 2026-12-01). The first screen is everything above the
marker comment the README carries (`FIRST_SCREEN_END`). These tests pin,
against the repository as it is:

- the install is PyPI's: `uvx` to try and `uv tool install wowlab` to
  install, with the upgrade note, and no wheel line (a wheel line carries
  the published wheel's hash, which a README written before its release
  cannot know; the release page and `docs/INSTALL.md` carry it);
- every `wowlab ...` invocation anywhere in the README names a command, and
  options, that exist in the Click tree (the wiki checker's own walk), and the
  three first commands are leaves of it;
- the platform claims match the CI workflows, read from the runners of the
  jobs that run pytest (Linux in `ci.yml`, macOS in `macos.yml` since
  M18-15, Windows in `windows.yml`, called "Paused" while that workflow starts only by hand,
  M22-27), and macOS is called "Supported" only while its recorded
  first run on a real install (`MACOS_RECORD`) exists and is linked;
- the statements ADR-0029's and ADR-0031's owner rulings ask for are there,
  and no app is named (ADR-0031 amendment of 2026-11-30);
- the first screen says what wowlab is, names no ticket or ADR, and the
  roadmap is a link to the wiki's Roadmap page (M16-33);
- what you can do is grouped by task, under the headings the ticket names.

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

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / "README.md"
WORKFLOWS = ROOT / ".github" / "workflows"
FIRST_SCREEN_END = "<!-- The first screen ends here"
WIKI = "https://github.com/sandgraal/wowlab/wiki"
ROADMAP = WIKI + "/Roadmap"
FIRST_COMMANDS = ("wowlab doctor", "wowlab ui", "wowlab snap create")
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


# M16-32: the PyPI lines, added once `wowlab` 0.2.1 was on PyPI (2026-11-14).
TRY_PYPI = "uvx --python 3.12 wowlab ui"
# The ticket's `uvx wowlab doctor`, shown alongside (conductor, 2026-11-14).
CHECK_PYPI = "(or `uvx --python 3.12 wowlab doctor` for a quick check in the terminal)"
INSTALL_PYPI = "uv tool install --python 3.12 wowlab"
UPGRADE_NOTE = "Installed v0.1.0 (`wowlab-core`)? Run `uv tool uninstall wowlab-core` first."


RELEASES = "https://github.com/sandgraal/wowlab/releases/latest"


def test_the_install_is_pypi_and_names_no_wheel() -> None:
    assert _install_lines(_readme()) == [INSTALL_PYPI], "one install line, PyPI's"
    assert ".whl" not in _readme(), "no wheel line: its hash is the release's to give"
    screen = _first_screen()
    assert f"]({RELEASES})" in screen, "the release page, for the files and their sums"
    assert "](docs/INSTALL.md)" in screen, "the install guide, for checking a download"


def test_the_pypi_lines_come_first_with_the_upgrade_note() -> None:
    screen = _first_screen()
    readme = _readme()
    assert readme.count(TRY_PYPI) == 1
    assert [line.strip() for line in readme.splitlines() if "uvx" in line and "`" not in line] == [
        TRY_PYPI
    ], "one uvx line, the PyPI one"
    for line in (TRY_PYPI, INSTALL_PYPI):
        assert f"\n{line}\n" in screen, f"{line} on the first screen, on a line of its own"
    assert screen.index(TRY_PYPI) < screen.index(INSTALL_PYPI)
    assert CHECK_PYPI in screen
    assert screen.index(CHECK_PYPI) < screen.index(INSTALL_PYPI)
    assert UPGRADE_NOTE in screen
    # The distribution is `wowlab` since M16-32: no `--from wowlab-core` workaround is left.
    assert "--from wowlab-core" not in readme


def test_every_wowlab_invocation_exists_in_the_click_tree(tmp_path: Path) -> None:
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
        "Read-only by default",
        "asks first",
        "snapshot before it writes",
        "`wowlab undo` reverses",
        "Nothing is uploaded",
        "wago.tools",
    ):
        assert phrase in screen, phrase


# ADR-0019's and ADR-0031's amendments of 2026-10-19 (M15-02): a link the
# player clicks (the Character tab's dressing-room link) is their browser's
# traffic, not wowlab's; each trust-model sentence says so.
# The clause says what the click carries. Since the amendments of 2026-11-23
# (M21-01) that may be names as well as game ids. It promises nothing about
# what the site does with them.
LINK_CLAUSE = (
    "and a link you click opens in your own browser, carrying a character's name, "
    "realm, region and guild, and game ids to that site"
)
SECURITY = ROOT / "SECURITY.md"


# Since M16-07 the README says what leaves the machine once, in the generated
# block (`wowlab_core.disclosure`, `lab/core/tests/test_disclosure.py` is its
# drift test); its link row carries the same payload LINK_CLAUSE names. The
# README's copy of the block follows the latest release (M21-01), so here it
# is checked for its place on the first screen, not for its words.
LINK_PAYLOAD = "a character's name, realm, region and guild, and game ids"


def test_the_trust_model_sentences_name_the_clicked_link() -> None:
    from wowlab_core import disclosure

    screen = _first_screen()
    assert disclosure.BEGIN in screen and disclosure.END in screen, (
        "the network block is on the first screen"
    )
    assert screen.count(disclosure.BEGIN) == 1, "the block is in the README once"
    (link,) = [row for row in disclosure.ROWS if "dressing room" in row]
    assert "opens in your own browser, and only when you click it" in link
    assert LINK_PAYLOAD in link and LINK_PAYLOAD in LINK_CLAUSE
    # One fact in one place (.claude/rules/player-copy.md): the promise points
    # at the block and does not list the sites a second time.
    row = next(line for line in screen.splitlines() if "**Nothing is uploaded.**" in line)
    assert "in this list" in row, "the promise points at the block"
    for site in ("wago.tools", "SteamGridDB", "GitHub", "Blizzard"):
        assert site not in row, f"and does not name {site} a second time"
    assert screen.index(row) < screen.index(disclosure.BEGIN), "the block follows it"
    security = " ".join(SECURITY.read_text(encoding="utf-8").split())
    # M22-11 (ADR-0040 (2)): the Blizzard profile fetch is the second kind of
    # traffic and the second exception, named where the rule is.
    assert (
        "**Nothing leaves the machine.** The network traffic is downloading public game "
        "tables, the Blizzard profile fetch (`wowlab blizzard fetch` or the UI's Fetch "
        "button; ADR-0040 (2)), the SteamGridDB art fetch (`wowlab art fill` or the "
        "Character tab's fill for the character shown, and `wowlab art fill --choices` "
        "once per click on Choose art or its More, up to 20 thumbnails a click, and one "
        "`art fill` for the character shown when a SteamGridDB thumbnail is pinned to a "
        "large slot, only at "
        "art level `full` with the "
        "player's own key kept by `wowlab art key set`; ADR-0041), " + LINK_CLAUSE + "." in security
    )
    # ADR-0041 (2), (3): SteamGridDB sends nothing read from an install, so it
    # is named as traffic but not as an exception; its hosts are named.
    assert (
        "The SteamGridDB art fetch (ADR-0041 (2), (3)) sends nothing read from an "
        "install, so it is not an exception" in security
    )
    assert "`www.steamgriddb.com`" in security and "`cdn2.steamgriddb.com`" in security
    # M22-32: the art client follows no redirect, so the cap counts requests;
    # no key, no request.
    for said in (
        # M23-17: and at most 20 a Choose art click, with the list's page.
        "at most 12 requests a fill and at most 20 a Choose art click (`art fill --choices`, "
        "its list requests included), one a second, over https to `www.steamgriddb.com`",
        "following no redirect from either host, not even to the same host.",
        "any other host it reaches, a redirect followed, the key sent to the image host",
        "with the game's name or id, the kind of picture, the list's `page=` number and "
        "fixed filters: still pictures "
        "only, PNG, JPEG or WebP, no adult, joke or flashing pictures)",
        "or a request made when no key is kept or at another art level, is a vulnerability.",
    ):
        assert said in security, said
    assert (
        "Anything that transmits data read from an install is a vulnerability, with two "
        "exceptions: that link and the Blizzard profile fetch." in security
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
    # M22-27: the Windows suite is paused (M22-24, ADR-0031 amendment of
    # 2026-11-24); M22-31: the apps are withdrawn (ADR-0031 amendment of
    # 2026-11-30). `windows.yml` still holds the suite job, but
    # it starts only by hand, and the README says so instead of claiming CI
    # runs it. When the trigger comes back, the row has to change with it.
    assert _suite_runners("windows.yml") == {"windows-latest"}
    assert set(_windows_triggers()) == {"workflow_dispatch"}
    assert (
        "| Windows | **Paused.** CI no longer runs the test suite on Windows on its own" in screen
    )
    # M22-31 withdrew both apps (ADR-0031 amendment of 2026-11-30), and the
    # owner's rule for M25-51 is that the README never mentions one.
    for app in ("Mac app", "Windows app", "macOS app", ".app", "app bundle"):
        assert app not in _readme(), app
    assert (
        "(`uv tool upgrade wowlab` updates it later; with [pipx](https://pipx.pypa.io/) "
        "instead of uv, `pipx install --python python3.12 wowlab`):"
    ) in screen
    for gone in ("macos-arm64", "windows-x64", "the-mac-app"):
        assert gone not in _readme()
    assert "CI runs the test suite on Windows" not in _readme()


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


def test_the_ui_statements_the_owner_rulings_require() -> None:
    screen = _first_screen()
    assert "`wowlab ui` changes game files only when you confirm a plan it showed you." in screen
    assert "only this computer can reach" in screen
    assert "made for a single-user machine" in screen
    # ADR-0029, owner ruling of 2026-10-16: the token URL on shared Linux.
    assert "On a shared Linux machine" in screen or "on a shared Linux machine" in screen
    assert (
        "in their process listing for a while "
        "(a newly started browser can keep it in its command line)" in screen
    )


# M16-08 (owner Q11): what the captures behind the parsers cover, said plainly.
TESTED_ON = (
    "wowlab is built and tested on Forever on macOS; retail and Windows SavedVariables "
    "are untested."
)


def test_the_first_screen_says_what_it_was_tested_on() -> None:
    assert TESTED_ON in _first_screen()


# M25-51: the first screen says what wowlab is before how to install it, how
# the characters get there, and what a snapshot cannot hold.
WHAT_IT_IS = "wowlab is a local toolchain for World of Warcraft that runs on your own computer"


def test_the_first_screen_says_what_wowlab_is() -> None:
    screen = _first_screen()
    install = screen.index(INSTALL_PYPI)
    assert screen.index(WHAT_IT_IS) < install
    for said in ("explains what every file in it is", "snapshots it", "can be undone"):
        assert said in screen, said
        assert screen.index(said) < install, f"{said} comes before the install line"
    assert "run `wowlab addon install lab` with the game closed" in screen
    assert "log out or `/reload` once" in screen
    # What a snapshot cannot hold is said where the promise is made.
    assert "Action bars and talents are kept on Blizzard's servers" in screen


# The groups the ticket's brief names, in order, after the first screen.
GROUPS = (
    "### Your characters",
    "### Battlegrounds and practice",
    "### Addons",
    "### Keybinds and macros",
    "### The crew book",
    "### Snapshots and undo",
)


def test_what_you_can_do_is_grouped_by_task() -> None:
    readme = _readme()
    rest = readme.split(FIRST_SCREEN_END, 1)[1]
    places = [rest.index(f"\n{group}\n") for group in GROUPS]
    assert places == sorted(places), "the groups, in order"
    assert "\n## What you can do\n" in rest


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
        assert "`wowlab doctor --redact`" in text, name
        assert "once it ships" not in text, name

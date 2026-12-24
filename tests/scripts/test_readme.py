"""The README says what is true, in a player's words (M30-04).

These tests hold the facts the README states, not its layout. Any section may
move, be reworded or be added, and they still pass. They pin, against the
repository as it is:

- every `battlehoned ...` command the README names exists in the Click tree
  (the wiki checker's own walk);
- every link and picture target exists, and a picture is small and has alt text;
- what it says about gear levels is what `upgrades.toml` and the site's
  generated lists hold, and the site's address is the site's;
- nothing in it is pinned to a release (that is `docs/INSTALL.md`'s), it holds
  no copy of the network list (that is `docs/NETWORK.md`, equal to the
  generator's output), and it says "twink" and the old name nowhere;
- the safety promise names each thing it promises;
- the platform claims match the CI workflows;
- it names no ticket, decision or invariant id.

Reads README.md, the docs and the workflow files; writes only a copy of the
README into `tmp_path` for the wiki checker.
"""

from __future__ import annotations

import json
import re
import tomllib
from pathlib import Path
from typing import Any

import yaml

# The modules those test files already loaded: loading them again would replace
# them in sys.modules and break identity checks elsewhere.
from test_check_wiki import cw, gen
from test_release import INSTALL_V082, WHEEL_V082_SHA256, rc

ROOT = Path(__file__).resolve().parents[2]
README = ROOT / "README.md"
INSTALL = ROOT / "docs" / "INSTALL.md"
NETWORK = ROOT / "docs" / "NETWORK.md"
WORKFLOWS = ROOT / ".github" / "workflows"
WIKI = "https://github.com/sandgraal/battlehoned/wiki"
MAX_PICTURE_BYTES = 400 * 1024


def _readme() -> str:
    return README.read_text(encoding="utf-8")


def _words(text: str) -> str:
    return " ".join(text.split())


def _shown(text: str) -> str:
    """What a player reads: no comments, and a link's text without its target."""
    text = re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)
    return re.sub(r"\]\([^)]*\)", "]", text)


# --- commands ------------------------------------------------------------------------

COMMANDS_NAMED = (
    "battlehoned doctor",
    "battlehoned setup",
    "battlehoned undo",
    "battlehoned recap",
    "battlehoned sync pause",
    "battlehoned sync log",
)


def test_every_battlehoned_command_exists_in_the_click_tree(tmp_path: Path) -> None:
    (tmp_path / "README.md").write_text(_readme(), encoding="utf-8")
    checker = cw.Checker(root_dir=tmp_path)
    checker.load()
    checker.check_commands(gen.root_command())
    assert [str(f) for f in checker.failures] == []
    for command in COMMANDS_NAMED:
        assert command in _readme(), command
        assert command in checker.covered_leaves, f"{command} is a leaf the README reaches"


# --- links and pictures --------------------------------------------------------------


def _targets(text: str) -> list[str]:
    markdown = re.findall(r"!?\[[^\]]*\]\(([^)\s]+)\)", text)
    html = re.findall(r'(?:href|src)="([^"]+)"', text)
    return markdown + html


def _headings(text: str) -> set[str]:
    slugs = set()
    for line in text.splitlines():
        if line.startswith("#"):
            title = line.lstrip("#").strip().lower()
            slugs.add(re.sub(r"[^a-z0-9 -]", "", title).replace(" ", "-"))
    return slugs


def test_every_link_target_exists() -> None:
    text = _readme()
    found = _targets(text)
    assert found, "the README links somewhere"
    for target in found:
        if target.startswith(("https://", "mailto:")):
            continue
        path, _, anchor = target.partition("#")
        if path:
            assert (ROOT / path).exists(), f"{target}: no such file"
        else:
            assert anchor in _headings(text), f"{target}: no such heading"
        if path.endswith(".md") and anchor:
            doc = (ROOT / path).read_text(encoding="utf-8")
            assert anchor in _headings(doc), f"{target}: no such heading"
    assert f"({WIKI})" in text or f'href="{WIKI}"' in text


def test_every_picture_is_small_and_has_alt_text() -> None:
    text = _readme()
    pictures = re.findall(r"<img\s[^>]*>", text)
    assert len(pictures) >= 3, "the emblem and at least two pictures of the site"
    sources = []
    for tag in pictures:
        alt = re.search(r'alt="([^"]*)"', tag)
        src = re.search(r'src="([^"]+)"', tag)
        assert alt and src, tag
        if src.group(1).startswith("https://"):
            continue  # a CI badge
        assert len(alt.group(1)) >= 20, f"{src.group(1)}: alt text that says what it shows"
        picture = ROOT / src.group(1)
        assert picture.is_file(), src.group(1)
        assert picture.stat().st_size < MAX_PICTURE_BYTES, f"{src.group(1)} is over 400 KB"
        sources.append(src.group(1))
    screenshots = [s for s in sources if s.startswith("docs/images/site-")]
    assert len(screenshots) in (2, 3), "two or three pictures of the site"
    assert "docs/images/emblem.png" in sources


def test_the_screenshots_say_they_show_demo_data() -> None:
    for tag in re.findall(r"<img\s[^>]*docs/images/site-[^>]*>", _readme()):
        assert "demo data" in tag.lower(), "a picture of the demo site says so"


# --- what it says about gear levels and the site -------------------------------------


def test_the_gear_levels_are_the_levels_of_the_lists() -> None:
    caps = tomllib.loads(
        (ROOT / "lab/core/src/battlehoned/upgrades.toml").read_text(encoding="utf-8")
    )["brackets"]["caps"]
    site = json.loads(
        (ROOT / "web/src/generated/twink-best/index.json").read_text(encoding="utf-8")
    )["brackets"]
    assert caps == site == [19, 29, 39, 49, 59]
    text = _words(_readme())
    assert "levels 19, 29, 39, 49 and 59 only" in text
    assert f"level {caps[-1] + 1} with {caps[-1]}" in text
    levels = {int(n) for n in re.findall(r"\blevels? (\d+)", text)}
    assert levels <= {*caps, caps[-1] + 1}, "the README names no other level"


def test_the_site_is_where_the_readme_says() -> None:
    site = (ROOT / "web/src/lib/site.ts").read_text(encoding="utf-8")
    host = re.search(r'SITE_HOST = "([^"]+)"', site)
    name = re.search(r'SITE_NAME = "([^"]+)"', site)
    assert host and name
    readme = _readme()
    assert f"](https://{host.group(1)})" in readme
    assert name.group(1) in readme


def test_the_quick_start_has_three_steps_and_says_what_step_one_gives() -> None:
    text = _readme()
    quick = text.split("## Quick start", 1)[1].split("\n## ", 1)[0]
    steps = re.findall(r"^(\d)\. \*\*([^*]+)\*\*", quick, re.MULTILINE)
    assert steps == [("1", "Sign in"), ("2", "Add the app."), ("3", "Play.")]
    one = quick.split("2. **", 1)[0]
    assert "Nothing is installed" in one, "what works after step 1 alone"
    two = quick.split("2. **", 1)[1].split("3. **", 1)[0]
    for word in (
        "Close the game",
        "**Set up your computer**",
        "**Make my setup line**",
        "PowerShell",
        "Terminal",
    ):
        assert word in two, word
    three = quick.split("3. **", 1)[1]
    assert "When you quit the game, the companion sends" in three
    assert "as long as it is running" in three
    assert "log out" not in three


def test_the_three_leads_come_in_the_owners_order() -> None:
    text = _readme()
    got = text.split("## What you get", 1)[1]
    order = [
        got.index(w)
        for w in (
            "**Gear for your level.**",
            "**Keys and macros.**",
            "**Backups you can restore.**",
        )
    ]
    assert order == sorted(order)
    for lead in ("**Match recaps**", "**The addon**", "**Crew notes**"):
        assert lead in got.split("There is more", 1)[1], lead


# --- nothing pinned to a release, no network copy ------------------------------------


def test_nothing_in_the_readme_is_pinned_to_a_release() -> None:
    text = _readme()
    assert not re.search(r"\bv?\d+\.\d+\.\d+\b", _shown(text)), "no version number"
    for pinned in (
        ".whl",
        "sha256",
        "SHA256",
        "uv tool install",
        "uvx ",
        "releases/tag",
        "releases/download",
    ):
        assert pinned not in text, pinned
    assert "img.shields.io/badge/release" not in text and "release-v" not in text


def test_the_install_guide_holds_the_release_line() -> None:
    release = rc.parse_version("0.8.2")
    assert rc.install_line("sandgraal/battlehoned", release, WHEEL_V082_SHA256) == INSTALL_V082
    lines = [
        line.strip()
        for line in INSTALL.read_text(encoding="utf-8").splitlines()
        if ".whl#sha256=" in line
    ]
    assert lines == [INSTALL_V082], "exactly one wheel line, the v0.8.2 one, in the install guide"


def test_no_placeholder_is_left() -> None:
    """M30-06: the release's hashes are filled in after it is published."""
    assert "<<FILL" not in INSTALL.read_text(encoding="utf-8")
    assert "<<FILL" not in INSTALL_V082 and "<<FILL" not in WHEEL_V082_SHA256


def test_the_network_list_is_its_own_page_and_equals_the_generators_output(
    capsys: Any,
) -> None:
    from battlehoned import disclosure

    page = NETWORK.read_text(encoding="utf-8")
    assert page.count(disclosure.BEGIN) == 1 and page.count(disclosure.END) == 1
    assert disclosure.render_markdown() in page
    assert disclosure.render_doc(page) == page
    assert disclosure.BEGIN not in INSTALL.read_text(encoding="utf-8")
    assert disclosure.BEGIN not in _readme() and disclosure.END not in _readme()
    assert "(docs/NETWORK.md)" in _readme(), "the safety part links to the full list"
    safety = _readme().split("## What it does and does not do", 1)[1].split("\n## ", 1)[0]
    assert "(docs/NETWORK.md)" in safety
    assert "(NETWORK.md)" in INSTALL.read_text(encoding="utf-8")
    assert gen_network().main(["--check"]) == 0
    assert "stale" not in capsys.readouterr().err


def gen_network() -> Any:
    import importlib.util

    spec = importlib.util.spec_from_file_location(
        "gen_network_block_readme", ROOT / "scripts" / "gen_network_block.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# --- words that must not be there -----------------------------------------------------


def test_the_readme_never_says_twink_and_has_no_old_name() -> None:
    text = _readme()
    assert not re.search(r"twink", text, re.IGNORECASE)
    assert not re.search(r"wowlab|wow-lab|wow lab", text, re.IGNORECASE)
    assert "SteamGridDB" not in text
    assert "battlehoned ui" not in text and "battlehoned art" not in text
    assert "bronze-final" not in text


def test_the_player_part_names_no_ticket_or_decision() -> None:
    """Player copy names no ticket, ADR or invariant id (.claude/rules/player-copy.md).

    A link's target may be a document path; what a player reads may not."""
    shown = _shown(_readme())
    for pattern in (r"\bM\d{2}-\d+", r"\bADR-\d{4}", r"\bL[1-8]\b"):
        assert not re.search(pattern, shown), pattern


def test_no_frozen_or_withdrawn_thing_is_offered() -> None:
    text = _readme()
    for gone in ("Mac app", "Windows app", "the-mac-app", "3D", "looks page", "economy", "market"):
        assert gone not in text, gone
    assert "Not in a release yet" not in text


# --- the safety promise -------------------------------------------------------------------

AFFILIATION = (
    "It is not affiliated with or endorsed by Blizzard Entertainment. World of Warcraft "
    "and Blizzard Entertainment are trademarks or registered trademarks of Blizzard "
    "Entertainment, Inc.; all other names and marks belong to their owners."
)
TESTED_ON = (
    "Battlehoned is built and tested on Forever, on a Mac. Other versions of the game are "
    "untested. Nobody has run it on a real Windows PC yet"
)


def test_the_safety_promise_names_each_thing_it_promises() -> None:
    text = _words(_readme().split("## What it does and does not do", 1)[1].split("\n## ", 1)[0])
    for phrase in (
        "It reads your game folder and does not play for you",
        "It never presses a key for you, never reads the game's memory",
        "never changes the game's program files or anything under `Data/`",
        "It changes your game folder only when you say so, and backs up first",
        "A command shows what it will change and asks. On the site, pressing a button such as "
        "Update, Restore or Apply on my PC is your yes: while the companion is running, the app "
        "does it the next time the game is closed, without asking again on your computer. "
        "A request that waits more than 24 hours expires.",
        "Either way it refuses while the game is running and takes a backup before it writes",
        "`battlehoned undo` puts things back",
        "a backup cannot restore them",
        "Nothing about you leaves your computer until you say yes",
        "You choose per character and per kind of data",
        "`battlehoned sync log` lists each send, when and how much, not its content",
        "`battlehoned sync pause` stops sending",
        "The companion also asks the site whether a request is waiting for it",
        "The game version goes to wago.tools, the addons you ask about go to GitHub, and a "
        "character's first and second name and region go to Blizzard. Nothing else from your game folder is sent.",
    ):
        assert phrase in text, phrase


def test_the_readme_says_what_it_was_tested_on_and_who_it_is_not() -> None:
    assert TESTED_ON in _words(_readme())
    assert "An unofficial tool: not affiliated with or endorsed by Blizzard" in _readme()
    assert AFFILIATION in _words(_readme())


def test_the_readme_links_the_licence_and_the_help_places() -> None:
    text = _readme()
    for target in (
        "(LICENSE)",
        "(CONTRIBUTING.md)",
        "(SECURITY.md)",
        "(docs/INSTALL.md)",
        "(docs/)",
    ):
        assert target in text, target
    assert "Apache-2.0" in text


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


# Since M30-04 what leaves the machine is said once, in the generated page
# docs/NETWORK.md (`battlehoned.disclosure`; `lab/core/tests/test_disclosure.py`
# is its drift test); its link row carries the same payload LINK_CLAUSE names.
LINK_PAYLOAD = "a character's name, realm, region and guild, and game ids"


def test_the_trust_model_sentences_name_the_clicked_link() -> None:
    from battlehoned import disclosure

    (link,) = [row for row in disclosure.ROWS if "dressing room" in row]
    assert "opens in your own browser, and only when you click it" in link
    assert LINK_PAYLOAD in link and LINK_PAYLOAD in LINK_CLAUSE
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


def _windows_triggers() -> dict[str, Any]:
    data = yaml.safe_load((WORKFLOWS / "windows.yml").read_text(encoding="utf-8"))
    # PyYAML reads the bare key `on` as the boolean True.
    on = data.get("on", data.get(True))
    assert isinstance(on, dict)
    return on


def test_the_platform_claims_match_ci() -> None:
    text = _words(_readme())
    assert "Windows PC or a Mac" in text
    assert "Linux" not in text, "no claim about a system nobody has run it on"
    assert _suite_runners("ci.yml") == {"ubuntu-latest"}
    assert _suite_runners("macos.yml") == {"macos-latest"}
    # The Windows suite runs nightly again (M30-11); the README says few people
    # have run it on a real PC. The apps stay withdrawn.
    assert _suite_runners("windows.yml") == {"windows-latest"}
    assert set(_windows_triggers()) == {"schedule", "workflow_dispatch"}
    assert text.count("Nobody has run it on a real Windows PC yet") == 1, "said once"
    assert "SavedVariables" not in text
    assert "Paused" not in text


def test_redacted_output_is_not_promised_for_later() -> None:
    for name in ("SECURITY.md", "CONTRIBUTING.md"):
        text = " ".join((ROOT / name).read_text(encoding="utf-8").split())
        assert "`battlehoned doctor --redact`" in text, name
        assert "once it ships" not in text, name


def test_the_backups_say_the_games_own_sync_can_replace_them() -> None:
    """The game's settings sync (`synchronizeConfig` and its two siblings) can put
    server-side copies back at login, so a restore is not the last word."""
    text = _words(_readme().split("## What you get", 1)[1])
    assert (
        "The game's own settings sync can still replace restored keys, macros or settings "
        "at your next login." in text
    )


def test_the_install_guide_tells_the_same_truth_about_asking() -> None:
    text = _words(INSTALL.read_text(encoding="utf-8"))
    assert (
        "On the site, pressing a button such as Update, Restore or Apply on my PC is your yes: "
        "while the companion is running, the app does it the next time the game is closed, "
        "without asking again on your computer. A request that waits more than 24 hours "
        "expires." in text
    )
    assert (
        "never changes a program file or anything under `Data/` (a few commands read there)" in text
    )


def test_the_help_part_says_where_to_type_and_how_to_update() -> None:
    help_part = _words(_readme().split("## Help", 1)[1].split("\n## ", 1)[0])
    assert (
        "In PowerShell (Windows) or Terminal (Mac), type `battlehoned doctor` and press Enter"
        in help_part
    )
    assert "`uv tool upgrade battlehoned`" in help_part and "(docs/INSTALL.md)" in _readme()


def test_each_picture_of_the_site_has_a_visible_demo_caption() -> None:
    text = _readme()
    pictures = re.findall(r"<img\s[^>]*docs/images/site-[^>]*>", text)
    assert len(pictures) == text.count("<sub>Demo data</sub>"), "a caption under each picture"

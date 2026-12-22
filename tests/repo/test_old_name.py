"""The project is Battlehoned (M30-14, ADR-0050): its first name, wowlab, comes
back nowhere by accident, and no text a player reads says "twink".

`ALLOWED` is the short list of where the old name stays, each with its reason.
Something new that needs the old name takes it from `battlehoned.names`; a new
row here is for what cannot.

The second half pins what must never change with the name: other people's
accounts and files hang on those exact bytes.
"""

from __future__ import annotations

import ast
import functools
import io
import re
import subprocess
import tokenize
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import typer

ROOT = Path(__file__).resolve().parents[2]
OLD = re.compile(r"wow[-_ ]?lab", re.IGNORECASE)

# Taken out of every line first: these are addresses, or somebody else's names.
ANYWHERE = {
    # Blizzard's own functions and enums, in the recorded API lists.
    "the game's own names": r"(?:C_|In|Is|Set|Select|Query|Get|Enum\.|Confirmed)*Wo[Ww]Labs\w*",
}

# (paths, what of the old name they may hold, why). A path ends in `/` for a
# folder. The pattern is matched against the old name and what is around it, so
# it says the few words a file holds, never the bare name for a whole file: that
# would let `uv tool install wowlab` back in.
ANY = r".+"
END = r"(?![A-Za-z0-9_])"
SAVED = r"WowLab(?:(?:Char|Crew|Desk)?DB)?" + END
CLONE = r"(?:(?<= && )|(?<=^)|(?<=\"))cd wowlab(?=$|\")"
WHEEL = r"wowlab-0\.7\.0-py3"
UNREAD_BY_CI = "each document that ci.yml's `doc_tests` leaves out"
TEMP = r"\.wowlab-|\\\.wowlab-|wowlab-\*"
ALLOWED: tuple[tuple[tuple[str, ...], str, str], ...] = (
    (
        ("lab/core/src/battlehoned/names.py",),
        ANY,
        "the one place that lists the old names, for what still reads them",
    ),
    (
        ("gse/", "docs/handoffs/"),
        ANY,
        "past records: they say what was true then",
    ),
    (
        ("lab/core/tests/fixtures/", "tests/scripts/fixtures/", "web/fixtures/"),
        ANY,
        "real captures, and what was made from them (L8)",
    ),
    (
        (UNREAD_BY_CI,),
        ANY,
        "the plans, the decisions and the past records, which say what was true then: a change "
        "to one of them alone runs no tests, so reading them here would turn main red after a "
        "merge that ran nothing",
    ),
    (("web/supabase/migrations/",), ANY, "an applied migration is never edited"),
    (
        ("lab/core/tests/", "tests/scripts/", "tests/web/", "web/tests/"),
        SAVED,
        "tests that read the captures, or grade that both names are taken",
    ),
    (
        ("docs/LAB_FORMATS.md",),
        SAVED,
        "reference text about files the addon saved under its old name",
    ),
    (
        ("lab/core/src/battlehoned/filemap.toml", "docs/LAB_FILE_MAP.md"),
        r"(?<=SavedVariables/)WowLab\.lua|(?<=Interface/AddOns/)WowLab(?=/)"
        r"|(?<=under its first name, )WowLab" + END + r"|`WowLab(?:Crew|Desk)DB`",
        "the rows for what the addon saved under its first name, which stays on disk",
    ),
    (
        ("lab/core/src/battlehoned/profile_presets.toml",),
        r'"Interface/AddOns/WowLab"|"SavedVariables/WowLab\.lua(?:\.bak)?"'
        r"|`WowLab` was its name before the rename",
        "the addon's own files are in no profile, under either name",
    ),
    (
        ("scripts/lab_capture.py",),
        r'The addon was `WowLab` before|\(b"Battlehoned", b"WowLab"\)',
        "the capture tool takes the addon's file under either name; it imports nothing of ours",
    ),
    (
        ("scripts/perf_budget.py",),
        r"(?<=/SavedVariables/)WowLab\.lua(?=\"$)",
        "a real capture, measured",
    ),
    (
        (".github/ISSUE_TEMPLATE/bug.yml",),
        r"`WowLab\.lua(?:\.bak)?`",
        "the warning not to attach the crew book, whichever name its file has",
    ),
    (
        (
            "lab/core/src/battlehoned/guard.py",
            "lab/core/src/battlehoned/filemap.py",
            "lab/core/src/battlehoned/filemap.toml",
            "docs/LAB_PLAN.md",
            "docs/LAB_FILE_MAP.md",
            "lab/core/tests/",
        ),
        TEMP,
        "the write gate's temp files keep their pattern: a leftover of any release is known by it",
    ),
    (
        ("web/src/lib/bnetauth.ts", "web/src/lib/playerstore.ts", "web/tests/unit/"),
        r"wowlab-bnet:|wowlab_bnet",
        "part of each player's account; pinned below",
    ),
    (
        ("web/src/lib/command.ts", "web/src/lib/addons.ts"),
        r'\["battlehoned", "wowlab"\]|the command was `wowlab`',
        "the site reads a command and an addon's name as release 0.7.0 gave them",
    ),
    (
        ("web/src/components/sync/views.ts",),
        r"`wowlab`: a report from a release before|(?<=b\.battlehoned \?\? b\.)wowlab" + END,
        "the site reads a report release 0.7.0 sent",
    ),
    (
        ("web/tests/unit/",),
        r'The project was `wowlab` up to|\["battlehoned", "wowlab"\]|"WowLab", "wowlab"',
        "tests that the site reads both",
    ),
    (
        ("README.md", "docs/INSTALL.md"),
        r"Up to v0\.7\.0 this project was called wowlab, and so was its command\."
        r"|type `wowlab` where this page says `battlehoned`|`uv tool uninstall wowlab`",
        "what a player does until the first release under the new name is out",
    ),
    (
        ("README.md", "docs/INSTALL.md", "lab/core/tests/test_doc_examples.py"),
        CLONE + r"|(?<=v0\.7\.0/)" + WHEEL + r"|(?<=pypi\.org/pypi/)wowlab(?=/0\.7\.0/json)",
        "the clone's folder and release 0.7.0's own files, by the names they have",
    ),
    (
        ("docs/LAB_PLAN.md",),
        r"the distribution became `wowlab`, renamed from `wowlab-core` so that `uvx wowlab doctor`"
        r"|they were `wowlab`, `wowlab_core` and `wowlab`|\(`v0\.1\.0` for `wowlab-core` 0\.1\.0"
        r"|`install-wowlab-app\.sh`",
        "dated amendments that say what was published, and the owner's own script",
    ),
    (
        ("lab/core/tests/", "tests/scripts/"),
        r"wowlab-core" + END + r"|wowlab_core-0\.1\.0-|wowlab-0\.[2-7]\.[01]-",
        "tests about published wheels, and about a tool installed under the name before that",
    ),
    (
        ("tests/scripts/test_release.py",),
        r"It was `wowlab` from 2026-11-13",
        "a comment on which wheel has which name",
    ),
    (
        ("tests/scripts/test_check_wiki.py",),
        r"(?<=\(\?<!\[\\w/\.-\]\))wowlab\(\?= \)\|\(\?<=-\)wowlab\(\?=-keeps\)",
        "the check that the wiki says the old command nowhere",
    ),
    (
        (
            "lab/core/tests/test_desiredstate.py",
            "lab/core/tests/test_desiredstate_long_key_constructed.py",
            "lab/core/tests/test_names.py",
        ),
        r'"wowlab-desired-state"',
        "a state file of before the rename is still read",
    ),
    (
        ("lab/core/tests/test_doctor_interrupted.py",),
        r"(?<=/)wowlab-0123456789abcdef",
        "a file with no dot in front is not one of the write gate's temp files",
    ),
    (
        ("lab/core/tests/review/",),
        r"m10/14-wowlab-cli",
        "the branch a review looked at, in the head of its probe",
    ),
    (
        ("lab/README.md",),
        r"`wowlab-core`, then `wowlab`, until 2026-12-22",
        "what the package was published as",
    ),
    (
        ("scripts/release_check.py", "lab/core/src/battlehoned/cli/_cmd_doctor.py"),
        r"# (?:distribution was )?`wowlab-core` until 2026-11-13 \(M16-32\)(?: and `wowlab` until)?",
        "a comment on what was published",
    ),
    (
        (".github/workflows/release.yml", ".github/workflows/latest-release.yml"),
        r"it was `wowlab`$|both were `wowlab` up to$|(?<=battlehoned\|)wowlab(?=\) ;;)",
        "the check of the latest release still meets v0.7.0, whose command is the old one",
    ),
    (
        ("lab/core/tests/",),
        r"(?i:wowlab(?=\.(?:lua|toc)))|WowLabExtra|WowLab_Vanilla",
        "tests that a file's name is known in any case, and a longer one is not",
    ),
    (
        ("docs/LAB_FORMATS.md", "lab/core/tests/"),
        r"(?:aa|zz) wowlab (?:one|two)",
        "two macros in a real capture",
    ),
    (
        ("tests/addon/", "tests/web/test_requests_migration.py"),
        r"/wowlab skip|wowlab_core\.syncrequest",
        "words of a past record and of an applied migration, compared",
    ),
    (("docs/assets/",), ANY, "the old art, replaced with the site's (M30-15)"),
    (
        ("conftest.py", "lab/core/tests/test_names.py"),
        r'\("battlehoned", "wowlab"\)',
        "the leak check watches the old user folder too: a player's may still hold a login",
    ),
    (
        (".claude/agents/pr-shepherd.md", "tests/harness/test_hooks.py"),
        r'(?:repo: |r=|name:")wowlab' + END,
        "the repository's name as GitHub's API takes it, until the owner renames it (M30-15)",
    ),
    (
        (
            "README.md",
            "docs/INSTALL.md",
            "lab/core/tests/test_doc_examples.py",
        ),
        r"sandgraal/wowlab(?=/releases/(?:download|tag)/(?:v0\.7\.0|\"$))",
        "a published release's own files, at the address it was made under; GitHub sends it on "
        "to the new name (M30-15)",
    ),
    (
        ("docs/INSTALL.md",),
        r"(?<=For v0\.7\.0 it names the repository `)sandgraal/wowlab(?=`)"
        r"|(?<=was still called `)sandgraal/wowlab(?=`)"
        r"|(?<=named `)wowlab-0\.7\.0-py3-none-any\.whl(?=`)",
        "what release 0.7.0 was signed under and is named, and what to try if its check refuses the new name",
    ),
    (
        (
            "tests/scripts/test_release.py",
            "tests/scripts/test_readme.py",
            "tests/scripts/test_check_wiki.py",
        ),
        r"sandgraal/wowlab(?:\.wiki)?",
        "a repository name handed to the release tool as data, and the address the wiki fixture was "
        "taken from: both are what was true then",
    ),
    (
        (
            ".claude/settings.json",
            "AGENTS.md",
            "scripts/wait_checks.py",
            "tests/harness/test_hooks.py",
        ),
        r"sandgraal/wowlab(?:\.wiki)?",
        "the harness and the constitution, which only the owner edits, and the check-waiting script "
        "(GitHub's API sends the old name on to the new one): all follow the rename (M30-15 report)",
    ),
    (
        (
            "web/src/lib/site.ts",
            "web/tests/unit/",
            "tests/repo/test_site_address.py",
            "lab/core/src/battlehoned/sync.py",
            "lab/core/tests/test_cli_sync_setup_line.py",
        ),
        r"(?i:wowlab-peach\.vercel\.app)|(?<=https://)x-wowlab-peach\.vercel\.app",
        "the old site address: it is kept to send page visitors on and to accept sign-in on it",
    ),
    (
        ("web/tests/unit/page-words.test.ts",),
        ANY,
        "the tests that look for the old names in what a page shows",
    ),
    (
        ("web/tests/unit/site.test.ts",),
        r"\|wowlab\|",
        "the same look, on the description",
    ),
    (("tests/repo/test_old_name.py",), ANY, "this file"),
)

FOLDERS_AND_FILES = (
    "lab/core/tests/fixtures/",
    "tests/scripts/fixtures/",
    "web/supabase/migrations/",
    "docs/assets/",
    "docs/handoffs/",
    "gse/",
)


# Where code may only talk about the old names: a string or a name in it takes
# them from `battlehoned.names`.
COMMENTS_ONLY = "lab/core/src/battlehoned/"


@functools.cache
def _ci() -> str:
    return (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")


def _covers(name: str, path: str) -> bool:
    """Whether a row's `name` is `path`, the folder it is in, or the one
    group of files with no name of its own."""
    if name == UNREAD_BY_CI:
        return path.startswith("docs/") and path.endswith(".md") and f"- '{path}'" not in _ci()
    return path == name or (name.endswith("/") and path.startswith(name))


def _without_comments(text: str) -> str:
    """Python code with the addon's old names taken out of its comments and
    docstrings only; the text as it is when it is not Python."""
    lines = text.splitlines()
    try:
        tree = ast.parse(text)
        tokens = list(tokenize.generate_tokens(io.StringIO(text).readline))
    except (SyntaxError, tokenize.TokenError):
        return text
    for token in tokens:
        if token.type == tokenize.COMMENT:
            row, column = token.start
            line = lines[row - 1]
            lines[row - 1] = line[:column] + re.sub(SAVED, "", line[column:])
    for node in ast.walk(tree):
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant):
            for row in range(node.lineno, (node.end_lineno or node.lineno) + 1):
                lines[row - 1] = re.sub(SAVED, "", lines[row - 1])
    return "\n".join(lines)


def _tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True)
    return [name for name in out.stdout.decode("utf-8").split("\0") if name]


def _allowed_for(path: str) -> list[re.Pattern[str]]:
    return [
        re.compile(pattern) for paths, pattern, _ in ALLOWED if any(_covers(p, path) for p in paths)
    ]


def _old_names(path: str, text: str) -> Iterator[str]:
    """Each line of `text` that says the old name where `path` may not."""
    allowed = _allowed_for(path)
    if any(p.pattern == ANY for p in allowed):
        return
    if path.startswith(COMMENTS_ONLY) and path.endswith(".py"):
        text = _without_comments(text)
    for number, line in enumerate(text.splitlines(), 1):
        rest = line
        for pattern in ANYWHERE.values():
            rest = re.sub(pattern, "", rest)
        for pattern_ in sorted(allowed, key=lambda p: -len(p.pattern)):
            rest = pattern_.sub("", rest)
        if OLD.search(rest):
            yield f"{path}:{number}: {line.strip()[:160]}"


def test_the_old_name_is_nowhere_but_where_it_has_a_reason() -> None:
    found: list[str] = []
    for path in _tracked():
        file = ROOT / path
        if file.is_symlink() or not file.is_file():
            continue
        try:
            text = file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # a picture or a font
        if OLD.search(text):
            found += _old_names(path, text)
    assert not found, "the old name, with no reason in ALLOWED:\n" + "\n".join(found[:60])


def test_no_file_or_folder_has_the_old_name() -> None:
    found = [p for p in _tracked() if OLD.search(p) and not p.startswith(FOLDERS_AND_FILES)]
    assert not found, found


@pytest.mark.parametrize(
    ("path", "line"),
    [
        ("lab/core/src/battlehoned/snapshot.py", 'platformdirs.user_data_path("wowlab")'),
        ("lab/core/src/battlehoned/crewbook.py", 'os.environ["WOWLAB_WOW_ROOT"]'),
        ("lab/core/src/battlehoned/cli/_cmd_char.py", "run `wowlab char show`"),
        ("lab/core/tests/test_x.py", "from wowlab_core import cli"),
        ("web/src/app/page.tsx", "<p>wowlab reads your files</p>"),
        ("web/src/lib/x.ts", "see sandgraal/wowlab and WowLab"),
        ("lab/addon/Battlehoned/Core.lua", "WowLabDB = {}"),
        ("docs/INSTALL.md", "run `wowlab_core.cli` or WowLab"),
        # A bare old name in a file that may hold it in other words (round 1).
        ("docs/INSTALL.md", "uv tool install wowlab"),
        ("README.md", "uv tool install wowlab"),
        ("lab/core/src/battlehoned/cli/_cmd_doctor.py", 'hint="run `wowlab doctor --fix`"'),
        ("lab/core/src/battlehoned/cli/_cmd_doctor.py", "# run `wowlab doctor --fix`"),
        (".github/workflows/release.yml", "        run: uvx wowlab doctor"),
        (".github/workflows/latest-release.yml", "        run: uvx wowlab doctor"),
        ("scripts/release_check.py", 'PROJECT = "wowlab"'),
        ("lab/core/tests/test_x.py", 'run(["wowlab", "doctor"])'),
        ("tests/scripts/test_x.py", 'run(["wowlab", "doctor"])'),
        ("web/src/lib/command.ts", 'const RUN = "wowlab sync";'),
        # The old names in code, where they are only for comments (round 1).
        ("lab/core/src/battlehoned/crewdb.py", 'CREW = ("WowLabCrewDB",)'),
        ("lab/core/src/battlehoned/addoninstall.py", 'NOTE = "untick WowLab in the AddOns list"'),
        ("lab/core/src/battlehoned/crewdb.py", 'CREW = "WowLabCrewDB"  # was WowLabCrewDB'),
        ("lab/core/src/battlehoned/profile_presets.toml", 'what = "the WowLab addon"'),
    ],
)
def test_the_check_catches_the_old_name_constructed(path: str, line: str) -> None:
    assert list(_old_names(path, line))


@pytest.mark.parametrize(
    "text",
    [
        "x = 1  # the `WowLab.lua` of before the rename",
        'def f() -> None:\n    """Reads `WowLab.lua`,\n    with its `WowLabCrewDB`."""',
    ],
)
def test_a_comment_or_docstring_may_name_the_addons_old_file(text: str) -> None:
    assert not list(_old_names("lab/core/src/battlehoned/labaddon.py", text))


def test_every_allowed_row_is_still_needed() -> None:
    """A row nothing uses any more is removed, so the list only shrinks."""
    tracked = _tracked()
    for paths, pattern, reason in ALLOWED:
        held = OLD if pattern == ANY else re.compile(pattern, re.MULTILINE)
        for name in paths:
            files = [p for p in tracked if _covers(name, p)]
            assert any(
                held.search((ROOT / p).read_bytes().decode("utf-8", "replace")) for p in files
            ), f"{name} ({reason}) holds these words no more"


# ─── "twink" in what a player reads ──────────────────────────────────────────

TWINK = re.compile(r"twink", re.IGNORECASE)
# Somebody else's site, by its own name.
THEIR_SITE = re.compile(r"forevertwinking", re.IGNORECASE)
# Words of the code that a player is never shown: the kind as the site's
# database stores it, the field of `--json`, a link template's name, and the
# file name of before the rename, which is still read.
CODE_WORDS = frozenset({"char twink", "twink", "twink_planner", "twink.toml"})


def _says_twink(text: str) -> bool:
    return bool(TWINK.search(THEIR_SITE.sub("", text)))


def _commands(command: Any, path: str) -> Iterator[tuple[str, Any]]:
    yield path, command
    for name, sub in getattr(command, "commands", {}).items():
        yield from _commands(sub, f"{path} {name}")


def test_no_command_or_help_text_says_twink() -> None:
    from battlehoned import cli

    found = []
    for path, command in _commands(typer.main.get_command(cli.app), "battlehoned"):
        texts = [path, command.help or "", command.short_help or "", command.epilog or ""]
        for parameter in command.params:
            texts += [*parameter.opts, str(getattr(parameter, "help", "") or "")]
        found += [f"{path}: {t[:120]}" for t in texts if _says_twink(t.split("\f")[0])]
    assert not found, found


def _spoken(tree: ast.Module) -> Iterator[ast.Constant]:
    """Every string in the code but docstrings and bare strings."""
    silent = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr)}
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Constant)
            and isinstance(node.value, str)
            and id(node) not in silent
        ):
            yield node


def test_no_message_in_the_code_says_twink() -> None:
    found = []
    for file in sorted((ROOT / "lab/core/src/battlehoned").rglob("*.py")):
        if TWINK.search(text := file.read_text(encoding="utf-8")):
            for node in _spoken(ast.parse(text)):
                value = str(node.value)
                # A class's or a function's name, alone or by its module.
                name = re.fullmatch(r"(?:battlehoned[\w.]*[.:])?_?(?:Char)?[Tt]wink\w*", value)
                if value not in CODE_WORDS and not name and _says_twink(value):
                    found.append(f"{file.name}:{node.lineno}: {value[:120]!r}")
    assert not found, found


def test_the_settings_file_a_player_edits_does_not_say_twink() -> None:
    text = (ROOT / "lab/core/src/battlehoned/upgrades.toml").read_text(encoding="utf-8")
    assert not _says_twink(text.replace("`twink_planner`", ""))


def test_the_pages_for_players_do_not_say_twink() -> None:
    for name in ("README.md", "docs/INSTALL.md", ".github/release-notes.md"):
        lines = (ROOT / name).read_text(encoding="utf-8").splitlines()
        # A model's or field's name in the `--json` lists is code.
        told = [re.sub(r"`[A-Za-z_]*[Tt]wink[A-Za-z_]*`", "", line) for line in lines]
        assert not [line[:160] for line in told if _says_twink(line)], name


# ─── what never changes with the name ────────────────────────────────────────


def test_a_crew_book_keeps_its_file_mark() -> None:
    """ "WLCB". A crew database with another number is refused, so changing it
    would lock every player out of the crew book they have."""
    from battlehoned import crewdb

    assert crewdb.APPLICATION_ID == 0x574C4342 == int.from_bytes(b"WLCB", "big")
    assert crewdb._SQL_SET_APP_ID == "PRAGMA application_id = 1464615746"


def test_the_write_gates_temp_files_keep_their_pattern() -> None:
    """A leftover of an interrupted change, made by any release, is known and
    removed by this pattern alone."""
    from battlehoned import filemap, guard

    leftover = ".wowlab-" + "0123456789abcdef" * 2 + ".tmp"
    assert guard._TEMP_NAME.fullmatch(leftover) and filemap._TEMP_NAME.fullmatch(leftover)
    assert guard._TEMP_NAME.pattern == filemap._TEMP_NAME.pattern == r"\.wowlab-[0-9a-f]{32}\.tmp"


def test_the_sites_accounts_keep_their_marks() -> None:
    """`wowlab-bnet:` is in the hash that names each account, and `wowlab_bnet`
    is the mark sign-in looks for on it: with another, a player signs in to a
    new, empty account, or not at all. The hash itself is pinned by
    `web/tests/unit/names.test.ts`."""
    auth = (ROOT / "web/src/lib/bnetauth.ts").read_text(encoding="utf-8")
    store = (ROOT / "web/src/lib/playerstore.ts").read_text(encoding="utf-8")
    assert "update(`wowlab-bnet:${accountId}`)" in auth
    assert "app_metadata: { wowlab_bnet: true }" in store
    assert ".wowlab_bnet === true" in store

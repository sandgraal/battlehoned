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
import re
import subprocess
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import pytest
import typer

ROOT = Path(__file__).resolve().parents[2]
OLD = re.compile(r"wow[-_ ]?lab", re.IGNORECASE)

# Taken out of every line first: these are addresses, or somebody else's names.
ANYWHERE = {
    # The repository's address, until the owner renames it (M30-15).
    "the repository": r"sandgraal/wowlab(?:\.wiki)?",
    # The site's address, and Supabase and Vercel projects, until it moves (M30-15).
    "the site": r"wowlab-peach",
    # Blizzard's own functions and enums, in the recorded API lists.
    "the game's own names": r"(?:C_|In|Is|Set|Select|Query|Get|Enum\.|Confirmed)*Wo[Ww]Labs\w*",
}

# (paths, what of the old name they may hold, why). A path ends in `/` for a
# folder. The pattern is matched against the old name and what is around it.
ANY = r".+"
END = r"(?![A-Za-z0-9_])"
SAVED = r"WowLab(?:(?:Char|Crew|Desk)?DB)?" + END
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
    (("web/supabase/migrations/",), ANY, "an applied migration is never edited"),
    (
        ("lab/core/tests/", "tests/scripts/", "tests/web/", "web/tests/", "scripts/perf_budget.py"),
        SAVED,
        "tests that read the captures, or grade that both names are taken",
    ),
    (
        (
            "lab/core/src/battlehoned/",
            "scripts/lab_capture.py",
            "docs/LAB_FORMATS.md",
            "docs/LAB_FILE_MAP.md",
        ),
        SAVED,
        "comments and reference text about files the addon saved under its old name",
    ),
    (
        (".github/ISSUE_TEMPLATE/bug.yml",),
        SAVED,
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
        (
            "web/src/lib/command.ts",
            "web/src/lib/addons.ts",
            "web/src/components/sync/views.ts",
            "web/tests/unit/names.test.ts",
            "web/tests/unit/addons.test.ts",
        ),
        r"wowlab" + END,
        "the site reads what release 0.7.0 prints and sends, beside the new words",
    ),
    (
        (
            "README.md",
            "docs/INSTALL.md",
            "docs/LAB_PLAN.md",
            "lab/README.md",
            "scripts/",
            "lab/core/src/battlehoned/cli/_cmd_doctor.py",
            "lab/core/tests/",
            "tests/scripts/",
            ".github/workflows/release.yml",
            ".github/workflows/latest-release.yml",
        ),
        r"wowlab(?:-core|_core-[0-9]|_core`)?" + END + r"|wowlab_core-[0-9]",
        "what was published up to v0.7.0, by its name",
    ),
    (
        ("lab/core/tests/",),
        r"(?i:wowlab(?=\.(?:lua|toc)))|WowLabExtra",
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
        ("conftest.py",),
        r"wowlab" + END,
        "the leak check watches the old user folder too: a player's may still hold a login",
    ),
    (("tests/repo/test_old_name.py",), ANY, "this file"),
)

# Only the conductor edits these (a hook refuses anyone else), so their old
# paths are corrected in a commit of the conductor's (M30-14). Then this goes.
CONDUCTORS = (".claude/", "AGENTS.md", "CLAUDE.md", "tests/harness/")

FOLDERS_AND_FILES = (
    "lab/core/tests/fixtures/",
    "tests/scripts/fixtures/",
    "web/supabase/migrations/",
    "docs/assets/",
    "docs/handoffs/",
    "gse/",
)


def _unread_by_ci(path: str) -> bool:
    """A document whose change alone runs no tests (ci.yml, `doc_tests`): the
    plans, the decisions and the past records, which say what was true then.
    Reading them here would turn main red after a merge that ran nothing."""
    ci = (ROOT / ".github/workflows/ci.yml").read_text(encoding="utf-8")
    return path.startswith("docs/") and path.endswith(".md") and f"- '{path}'" not in ci


def _tracked() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True)
    return [name for name in out.stdout.decode("utf-8").split("\0") if name]


def _allowed_for(path: str) -> list[re.Pattern[str]]:
    return [
        re.compile(pattern)
        for paths, pattern, _ in ALLOWED
        if any(path == p or (p.endswith("/") and path.startswith(p)) for p in paths)
    ]


def _old_names(path: str, text: str) -> Iterator[str]:
    """Each line of `text` that says the old name where `path` may not."""
    allowed = _allowed_for(path)
    if any(p.pattern == ANY for p in allowed):
        return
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
        if path.startswith(CONDUCTORS) or _unread_by_ci(path):
            continue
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
    ],
)
def test_the_check_catches_the_old_name_constructed(path: str, line: str) -> None:
    assert list(_old_names(path, line))


def test_every_allowed_row_is_still_needed() -> None:
    """A row nothing uses any more is removed, so the list only shrinks."""
    tracked = _tracked()
    for paths, _, reason in ALLOWED:
        for name in paths:
            files = [p for p in tracked if p == name or (name.endswith("/") and p.startswith(name))]
            assert any(
                OLD.search((ROOT / p).read_bytes().decode("utf-8", "replace")) for p in files
            ), f"{name} ({reason}) holds the old name no more"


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

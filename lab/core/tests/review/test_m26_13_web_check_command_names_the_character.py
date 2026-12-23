# Probe from review of m26/13-web-keybinds; reproduces the Keybinds page's check command checking another character
"""The web Keybinds page (M26-13) shows `battlehoned char proposal --file F` to
check its downloaded proposal. Without `--character`, `char proposal` checks
the character whose WowLab.lua was written last, not the one the proposal
names, so for a player with two characters the shown check refuses a good
proposal ("character: the proposal is for ..."). The local Keybinds view
passes the character (page.js `kbReview`, `character.params`).

Constructed: the captured install with its one character copied to a second
folder whose WowLab.lua is newer. Nothing here reads a real install.
"""

from __future__ import annotations

import os
import re
import shutil
import time
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from typer.testing import CliRunner

from battlehoned import cli, install

REPO = Path(__file__).resolve().parents[4]
CAPTURE = REPO / "lab/core/tests/fixtures/macos-70888"
PROPOSAL_TS = REPO / "web/src/lib/proposal.ts"
FLAVOR = "_forever_"
PROPOSAL = 'character = "Sandgraal-Rizzen"\n\n[[change]]\nop = "unbind"\nkey = "F12"\n'

runner = CliRunner()


@pytest.fixture
def two_characters(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: tmp_path / "ud")
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: tmp_path / "uc")
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    shutil.copytree(CAPTURE / "forever", root / FLAVOR)
    realm = root / FLAVOR / "WTF/Account/LABACCOUNTA/1"
    shutil.copytree(realm / "Sandgraal-Rizzen", realm / "Other-Rizzen")
    later = time.time() + 100
    os.utime(realm / "Other-Rizzen/SavedVariables/WowLab.lua", (later, later))
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    path = tmp_path / "Sandgraal-Rizzen-keybinds.toml"
    path.write_text(PROPOSAL, encoding="utf-8")
    return path


def _check(*args: str) -> Any:
    return runner.invoke(cli.app, ["char", "proposal", *args], terminal_width=10_000)


def test_positive_control_the_check_needs_the_character(two_characters: Path) -> None:
    # Without --character the CLI checks Other-Rizzen and refuses; with it, passes.
    assert _check("--file", str(two_characters)).exit_code == 1
    assert _check("--file", str(two_characters), "--character", "1/Sandgraal-Rizzen").exit_code == 0


def _check_words() -> list[str]:
    """The check command's words, as `applyCommands` in proposal.ts lists them.

    Changed in M26-19: the page's commands are no longer one template literal
    (``check: `battlehoned char proposal ...` ``) but a word list that the shared
    quoting module (`web/src/lib/shellquote.ts`) turns into a POSIX and a
    PowerShell command, so both forms carry exactly these words. The probe
    reads that list and runs it through the CLI, testing what the page's
    check does rather than how its source is spelled.
    """
    text = PROPOSAL_TS.read_text(encoding="utf-8")
    m = re.search(r"const check = \[([^\]]*)\]", text)
    assert m is not None, "applyCommands no longer lists the check command's words"
    words = []
    for item in m.group(1).split(","):
        item = item.strip()
        literal = re.fullmatch(r'"([^"]*)"', item)
        words.append(literal.group(1) if literal else f"<{item}>")
    return words


def test_the_pages_check_command_names_the_character(two_characters: Path) -> None:
    words = _check_words()
    # M28-11: every copied command starts with the shared prefix `...BATTLEHONED`
    # (`uv run battlehoned`, web/src/lib/command.ts), where it had the bare word.
    assert words[:1] in (["battlehoned"], ["<...BATTLEHONED>"]), words
    assert words[1:3] == ["char", "proposal"], words
    assert "--character" in words, words
    assert words[words.index("--character") + 1] == "<characterSpec>", words
    # The page's command, with the file and the character filled in, passes
    # the check for the proposal's own character despite the newer one.
    filled = {"<fileName>": str(two_characters), "<characterSpec>": "1/Sandgraal-Rizzen"}
    args = [filled.get(w, w) for w in words[3:]]
    assert _check(*args).exit_code == 0, args

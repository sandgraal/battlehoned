# Probe from review of m26/13-web-keybinds; reproduces copyKeys offering action buttons the character's record does not list
"""`canCopyCommand` in `web/src/lib/proposal.ts` (M26-13 fix round) lets a
copy bind any ACTIONBUTTON1-12 or MULTIACTIONBAR1-4BUTTON1-12, calling them
"a game command every character's record lists". The lab-addon records only
commands that hold a key (`lab/addon/Battlehoned/Actions.lua`: `if #kept > 0`), and
`proposal.validate` refuses a bind to any command outside that list (rule
`command`). So copying a layout that uses a bar button this character has no
key for builds a proposal the local check refuses whole.

Real capture: macos-70888's Sandgraal-Rizzen (the web demo character) binds
MULTIACTIONBAR1BUTTON1-3 and MULTIACTIONBAR2BUTTON1-3 only.
"""

from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any

import platformdirs
import pytest
from typer.testing import CliRunner

from battlehoned import cli, install

REPO = Path(__file__).resolve().parents[4]
CAPTURE = REPO / "lab/core/tests/fixtures/macos-70888"
PROPOSAL_TS = REPO / "web/src/lib/proposal.ts"

runner = CliRunner()


def _bind(command: str) -> str:
    return f'character = "Sandgraal-Rizzen"\n\n[[change]]\nop = "bind"\nkey = "F9"\ncommand = "{command}"\n'


@pytest.fixture
def root(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: tmp_path / "ud")
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: tmp_path / "uc")
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    shutil.copytree(CAPTURE / "forever", root / "_forever_")
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    return root


def _check(text: str) -> Any:
    return runner.invoke(
        cli.app,
        ["char", "proposal", text, "--character", "1/Sandgraal-Rizzen", "--json"],
        terminal_width=10_000,
    )


def test_positive_control_a_listed_button_passes_an_unlisted_one_is_refused(root: Path) -> None:
    assert _check(_bind("MULTIACTIONBAR1BUTTON1")).exit_code == 0
    refused = _check(_bind("MULTIACTIONBAR4BUTTON12"))
    assert refused.exit_code == 1
    report = cli.ProposalCheckReport.model_validate_json(refused.stdout)
    assert [r.rule for r in report.reasons] == ["command"]


def test_copy_does_not_admit_a_bar_button_by_its_name_alone() -> None:
    text = PROPOSAL_TS.read_text(encoding="utf-8")
    assert not re.search(r"GAME_BUTTONS\.test\(command\)\)\s*return true", text)

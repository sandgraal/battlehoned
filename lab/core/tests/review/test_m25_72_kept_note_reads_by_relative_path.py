# Probe from review of m25/72-short-session-keeps-record; reproduces char binds' kept note depending on the working directory (record_file is relative to the flavor folder)
"""`_say_record` passes the report's `record_file` to `_kept_note_at`, which
reads `Path(record_file)`. `record_file` is `target.path`, relative to the
flavor folder, so the file is looked up from the working directory: run from
anywhere else, a kept section is never named.

The install is the captured tree copied into `tmp_path` as
`test_cli_char_binds.py` does; the `WowLab.lua` is CONSTRUCTED (a boundary
case, L8): a schema-5 record holding only a `gathered` entry that marks
`bindings` as kept. Nothing reads or writes a real install.
"""

from __future__ import annotations

import shutil
from pathlib import Path

import platformdirs
import pytest
from typer.testing import CliRunner

from battlehoned import cli, install

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures"
CAPTURE = FIXTURES / "macos"
FLAVOR = "_classic_beta_"  # the provenance row's flavor folder; tests may name it (L6)
CHARACTER = "Labcharb-Labrealmd"
RECORD = f"WTF/Account/90000001#6/1/{CHARACTER}/SavedVariables/WowLab.lua"
KEPT_RECORD = (
    "WowLabCharDB = {\n"
    '["schema"] = 5,\n'
    '["gathered"] = {\n'
    '{\n["section"] = "bindings",\n["at"] = 1797789600,\n["kept"] = true,\n},\n'
    "},\n"
    "}\n"
)


@pytest.fixture
def flavor(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    data = tmp_path / "userdata" / "battlehoned"
    config = tmp_path / "userconfig" / "battlehoned"
    monkeypatch.setattr(platformdirs, "user_data_path", lambda *a, **k: data)
    monkeypatch.setattr(platformdirs, "user_config_path", lambda *a, **k: config)
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(CAPTURE / ".build.info", root / ".build.info")
    shutil.copytree(CAPTURE / "forever", root / FLAVOR)
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    target = root / FLAVOR / RECORD
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(KEPT_RECORD, encoding="utf-8")
    return root / FLAVOR


def _binds() -> str:
    result = CliRunner().invoke(
        cli.app, ["char", "binds", "--character", CHARACTER], terminal_width=10_000
    )
    assert result.exit_code == 0, (result.stdout, result.stderr, result.exception)
    return str(result.stdout)


def test_positive_control_from_the_flavor_folder_the_note_is_said(
    flavor: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(flavor)
    assert "Kept from an earlier session" in _binds()


def test_from_elsewhere_the_kept_note_is_said_too(
    flavor: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.chdir(tmp_path)
    assert "Kept from an earlier session" in _binds()

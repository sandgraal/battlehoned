"""M26-45: building the sync reports writes no file; `char advise` and
`talents char` run by the player keep what they kept.

The install is the captured one (`macos-71139`'s record, `macos-70888`'s
`.build.info` and Config.wtf). The game tables are recorded ones
(`fixtures/wago/`), planted under the install's build (constructed where
they were recorded for another), so every report has what it needs to build
and so every cache a report could write has its chance to be written. The
reports run as real child processes, with the user data directory in
`tmp_path`. It holds what the reports read: a snapshot store and a crew
database (the latter from a constructed crew book, ADR-0036 term 3), and the
install a captured combat log."""

from __future__ import annotations

import hashlib
import json
import shutil
import sys
from pathlib import Path
from typing import Any, get_args

import platformdirs
import pytest
from _user_dirs import redirect_user_dirs
from typer.testing import CliRunner

from battlehoned import cli, install, sync, syncpacket, talents, twink

FIXTURES = Path(__file__).resolve().parent / "fixtures"
LAUNCH = FIXTURES / "macos-70888"
RECORD = FIXTURES / "macos-71139" / "forever"
WAGO = FIXTURES / "wago"
FLAVOR = "_forever_"  # the provenance row's flavor folder; tests may name it (L6)
ACCOUNT = "LABACCOUNTA"
CHARACTER = "1/Sandgraal-Rizzen"
BUILD = "1.60.1.70888"  # the captured install's build

runner = CliRunner()


def _crew_build() -> Any:
    """The constructed crew book's builder (`parser/_crew_build.py`)."""
    parser = str(Path(__file__).resolve().parent / "parser")
    if parser not in sys.path:
        sys.path.insert(0, parser)
    import _crew_build

    return _crew_build


def _build_number(path: Path) -> int:
    return int(path.name.split(".")[3])


def _plant(table: str, folder: Path) -> None:
    """The newest recording of `table` at or before the install's build."""
    found = [p for p in WAGO.glob(f"{table}.1.60.1.*.csv") if _build_number(p) <= 70888]
    assert found, table
    shutil.copy2(max(found, key=_build_number), folder / f"{table}.csv")


@pytest.fixture
def data_dir(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    home = tmp_path / "home"
    home.mkdir()
    redirect_user_dirs(monkeypatch, home, separate=False)
    root = tmp_path / "World of Warcraft"
    root.mkdir()
    shutil.copy2(LAUNCH / ".build.info", root / ".build.info")
    shutil.copytree(RECORD, root / FLAVOR)
    shutil.copy2(LAUNCH / "forever" / "WTF" / "Config.wtf", root / FLAVOR / "WTF" / "Config.wtf")
    shutil.copytree(
        FIXTURES / "macos" / "forever" / "Logs", root / FLAVOR / "Logs", dirs_exist_ok=True
    )
    book = _crew_build()
    sv = root / FLAVOR / "WTF" / "Account" / ACCOUNT / "SavedVariables" / "WowLab.lua"
    sv.write_bytes(book.account_file(book.book({book.KEY_A: book.player(note=book.NOTE)})))
    monkeypatch.setenv(install.ENV_ROOT, str(root))
    monkeypatch.delenv(install.ENV_FLAVOR, raising=False)
    monkeypatch.chdir(tmp_path)
    data = platformdirs.user_data_path("battlehoned")
    assert tmp_path.resolve() in data.resolve().parents
    tables = data / "gamedata" / "tables" / BUILD
    tables.mkdir(parents=True)
    names = {*talents.TABLES, talents.NAME_TABLE, *twink.TABLES}
    for name in names | {"ChrRaces", "ChrClasses", "ChrSpecialization"}:
        _plant(name, tables)
    for seed in (
        ["snap", "create", f"--flavor={FLAVOR}", "--json"],
        ["crew", "list", f"--flavor={FLAVOR}", f"--account={ACCOUNT}", "--json"],
    ):
        seeded = runner.invoke(cli.app, seed)
        assert seeded.exit_code == 0, seeded.output
    sync.save_state(
        sync.SyncState().with_scopes(
            sync.CharacterScopes(
                flavor=FLAVOR,
                account=ACCOUNT,
                character=CHARACTER,
                scopes=list(get_args(syncpacket.Scope)),
                set_at="2026-12-21T00:00:00Z",
            )
        )
    )
    return data


def _state(folder: Path) -> dict[str, str]:
    """Every path under `folder`: a file's size, time and SHA-256."""
    found = {}
    for path in sorted(folder.rglob("*")):
        key = path.relative_to(folder).as_posix()
        if path.is_file():
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            found[key] = f"{path.stat().st_size} {path.stat().st_mtime_ns} {digest}"
        else:
            found[key] = "dir"
    return found


def test_a_dry_run_leaves_the_user_data_directory_as_it_was(data_dir: Path) -> None:
    before = _state(data_dir)
    done = runner.invoke(cli.app, ["sync", "--dry-run", "--json"])
    assert done.exit_code == 0, done.output
    after = _state(data_dir)
    changed = [k for k in sorted(before.keys() | after.keys()) if before.get(k) != after.get(k)]
    assert changed == []
    report = json.loads(done.stdout)
    assert report["packets"], report["skipped"]
    bodies = {
        item["kind"]: item["body"]
        for packet in report["packets"]
        for item in packet["items"]
        if item["type"] == "report"
    }
    assert {"char advise", "talents char"} <= set(bodies), report["skipped"]
    # The talent tree is still in the report, read without the kept database.
    assert bodies["talents char"]["tree"] is not None, bodies["talents char"]["notes"]


def test_char_advise_run_by_the_player_still_saves_its_packet(data_dir: Path) -> None:
    done = runner.invoke(cli.app, ["char", "advise", f"--character={CHARACTER}", "--json"])
    assert done.exit_code == 0, done.output
    report = json.loads(done.stdout)
    assert Path(report["file"]).read_bytes() == report["text"].encode("utf-8")
    assert data_dir.resolve() in Path(report["file"]).resolve().parents


def test_talents_char_run_by_the_player_still_keeps_its_table_database(data_dir: Path) -> None:
    done = runner.invoke(cli.app, ["talents", "char", f"--character={CHARACTER}", "--json"])
    assert done.exit_code == 0, done.output
    assert list(data_dir.rglob(f"{BUILD}.sqlite"))

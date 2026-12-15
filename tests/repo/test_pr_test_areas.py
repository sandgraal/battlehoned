"""A pull request leaves out only the tests nothing it changes can affect
(ADR-0052 decisions 2 and 3, M26-34).

The map is `scripts/pr_test_areas.py`, loaded here by path. These checks pin
that its entries name real modules and test files, that the core is never left
out, that every unclear case runs everything, and that only a pull request's
parallel passes hand it a list. Reads the repository; writes only in tmp_path.
"""

from __future__ import annotations

import fnmatch
import importlib.util
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
SOURCE = "lab/core/src/wowlab_core/"
TESTS = "lab/core/tests/"


def _load(name: str, path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


AREAS = _load("pr_test_areas_pinned", ROOT / "scripts" / "pr_test_areas.py")
CONFTEST = _load("wowlab_root_conftest_areas", ROOT / "conftest.py")


def _graph() -> Any:
    """The import graph, built on first use rather than at collection."""
    return AREAS._repo(ROOT)


def _core() -> set[str]:
    repo = _graph()
    return {
        rel
        for rel in repo.tests
        if Path(rel).name.startswith("test_")
        and not rel.startswith(AREAS.REVIEW)
        and repo.area_of(rel) is None
    }


def test_every_area_names_real_modules_and_test_files() -> None:
    assert set(AREAS.AREAS) == {
        "viewer",
        "looks",
        "art",
        "market",
        "svmerge",
        "talents",
        "simc",
        "ui",
    }
    repo = _graph()
    names = [p.name for p in (ROOT / TESTS).glob("test_*.py")]
    for area, (modules, patterns) in AREAS.AREAS.items():
        for module in modules:
            assert module in repo.modules, (area, module)
        for pattern in patterns:
            assert fnmatch.filter(names, pattern), (area, pattern)
    for entry, module in AREAS.DATA_FILES.items():
        assert (ROOT / SOURCE / entry).exists(), entry
        assert module in repo.modules, module
    for module in (*AREAS.LOAD_BEARING, *AREAS.SHARED):
        assert module in repo.modules, module


def test_the_core_is_in_no_area() -> None:
    core = _core()
    for name in (
        "test_guard.py",
        "test_proposal.py",
        "test_write_sites.py",
        "test_l1_sweep_live.py",
        "test_sync.py",
        "test_syncpacket.py",
        "test_syncplan.py",
        "test_cli_sync.py",
        "test_crewdb.py",
        "test_recap.py",
    ):
        assert TESTS + name in core, name
    assert {r for r in _graph().tests if r.startswith(TESTS + "parser/test_")} <= core


def _skipped(*changed: str) -> set[str]:
    return AREAS.skipped(ROOT, list(changed))


def test_a_sync_change_leaves_out_the_frozen_areas_and_keeps_the_core() -> None:
    out = _skipped(SOURCE + "sync.py", SOURCE + "cli/_cmd_sync.py", TESTS + "test_sync.py")
    assert not out & _core()
    for name in ("test_ui_home.py", "test_art.py", "test_looks.py", "test_cli_market.py"):
        assert TESTS + name in out, name
    # A test that walks the command tree grades a command change.
    assert TESTS + "test_ui_parity.py" not in out


@pytest.mark.parametrize(
    ("changed", "runs", "left_out"),
    [
        (SOURCE + "art.py", "test_art.py", "test_looks.py"),
        (SOURCE + "art_picks.toml", "test_art.py", "test_looks.py"),
        (SOURCE + "ui/templates/page.js", "test_ui_home.py", "test_art.py"),
        (SOURCE + "gltf.py", "test_gltf.py", "test_cli_market.py"),
        (SOURCE + "simexport.py", "test_simexport.py", "test_art.py"),
        (TESTS + "test_art.py", "test_art.py", "test_looks.py"),
    ],
)
def test_a_change_to_an_area_runs_that_area(changed: str, runs: str, left_out: str) -> None:
    out = _skipped(changed)
    assert TESTS + runs not in out
    assert TESTS + left_out in out
    assert not out & _core()


@pytest.mark.parametrize(
    "path",
    [
        SOURCE + "guard.py",
        SOURCE + "luadata.py",
        SOURCE + "proposal.py",
        SOURCE + "svmerge.py",  # guard imports it
        SOURCE + "snapshot.py",
        SOURCE + "cli/__init__.py",
        SOURCE + "gear_slots.toml",
        SOURCE + "deleted_module.py",
        "conftest.py",
        "pyproject.toml",
        "uv.lock",
        "Makefile",
        "README.md",
        "a-new-root-file",
        ".github/workflows/ci.yml",
        ".github/narrow-tests.txt",
        "scripts/pr_test_areas.py",
        TESTS + "_browser.py",
        TESTS + "fixtures/README.md",
        TESTS + "test_deleted.py",
    ],
)
def test_an_unclear_change_runs_everything(path: str) -> None:
    # Positive control: the other path alone leaves tests out.
    assert _skipped(SOURCE + "sync.py")
    assert _skipped(SOURCE + "sync.py", path) == set()


def test_no_changed_files_runs_everything() -> None:
    assert _skipped() == set()


def test_a_read_path_runs_the_filtered_tests_that_name_it() -> None:
    alone = _skipped(SOURCE + "sync.py")
    for path, reader in (
        ("web/package.json", "review/test_m26_13_web_check_command_names_the_character.py"),
        ("docs/UI_PARITY.md", "test_ui_parity.py"),
    ):
        assert TESTS + reader not in _skipped(SOURCE + "sync.py", path)
    assert _skipped(SOURCE + "sync.py", "web/package.json") <= alone


def test_a_probe_that_imports_nothing_from_the_package_always_runs() -> None:
    repo = _graph()
    bare = {
        rel for rel in repo.tests if rel.startswith(AREAS.REVIEW) and not repo.reach(rel)[0] - {""}
    }
    assert bare
    assert not bare & _skipped(SOURCE + "sync.py")


def test_the_conftest_keeps_the_addon_probes_and_runs_everything_on_failure(
    tmp_path: Path,
) -> None:
    listing = tmp_path / "changed"
    listing.write_text(SOURCE + "sync.py\0", "utf-8")
    out = CONFTEST.areas_skipped(str(listing))
    assert TESTS + "test_ui_home.py" in out
    assert not out & CONFTEST.ADDON_MUTATION_FILES
    for listed, root in ((tmp_path / "missing", ROOT), (listing, tmp_path)):
        with pytest.warns(UserWarning, match="running everything"):
            assert CONFTEST.areas_skipped(str(listed), root=root) == set()


def test_only_a_pull_requests_parallel_passes_are_narrowed() -> None:
    workflows = ROOT / ".github" / "workflows"
    ci = yaml.safe_load((workflows / "ci.yml").read_text("utf-8"))
    steps = ci["jobs"]["quality"]["steps"]
    (lists,) = [s for s in steps if "WOWLAB_CHANGED_LIST=" in s.get("run", "")]
    assert lists["if"] == "github.event_name == 'pull_request'"
    assert "--no-renames" in lists["run"]
    narrowed = [s["name"] for s in steps if "--changed-files" in s.get("run", "")]
    assert narrowed == [
        "pytest (parallel)",
        "pytest (parallel, lab-addon mutation probes skipped)",
    ]
    for path in workflows.glob("*.yml"):
        if path.name != "ci.yml":
            assert "changed-files" not in path.read_text("utf-8"), path.name
    assert "changed-files" not in (ROOT / "Makefile").read_text("utf-8")

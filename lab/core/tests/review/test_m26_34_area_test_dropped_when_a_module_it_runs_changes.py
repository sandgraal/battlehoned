# Probe from review of m26/34-narrow-pr-areas; reproduces a frozen-area test left out of a pull request that changes a module the test runs
"""ADR-0052 decision 2: a frozen-area test runs on a pull request "only when a
path they grade changes". `scripts/pr_test_areas.py` grades an area test on
its area's modules plus the modules the test names in an import, not on what
those modules import. So a pull request that changes `gamedata.py`,
`hotfix.py` or `itemlink.py` leaves out `test_simexport.py`, which runs them
in process on every test (a profile of the file counted about 31,000 calls
into gamedata and 37,000 into itemlink), and a pull request that changes
`addoninstall.py` leaves out `test_ui_addons_install.py`, which drives an
addon install (a write into the install) through it.

Review probes already use the import closure (`Repo.closure`); area tests and
probes classed as `ui` do not.

Reads the repository only; writes nothing.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[4]
SOURCE = "lab/core/src/wowlab_core/"
TESTS = "lab/core/tests/"


def _areas() -> ModuleType:
    spec = importlib.util.spec_from_file_location(
        "pr_test_areas_m26_34_probe", ROOT / "scripts" / "pr_test_areas.py"
    )
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_a_change_to_a_module_an_area_test_runs_keeps_that_test() -> None:
    areas = _areas()
    repo = areas._repo(ROOT)
    # Positive control: the dependency is real, in the map's own import graph,
    # and the filter is active for these changes (it leaves something out).
    assert {"gamedata", "hotfix", "itemlink"} <= repo.closure({"simexport"})
    for module in ("gamedata", "hotfix", "itemlink", "addoninstall"):
        assert areas.skipped(ROOT, [SOURCE + module + ".py"]), module

    for module in ("gamedata", "hotfix", "itemlink"):
        out = areas.skipped(ROOT, [SOURCE + module + ".py"])
        assert TESTS + "test_simexport.py" not in out, module
    out = areas.skipped(ROOT, [SOURCE + "addoninstall.py"])
    assert TESTS + "test_ui_addons_install.py" not in out

# Probe from review of m26/33-narrow-ci; reproduces the narrow-set pin naming a helper module instead of the test that imports it
"""ADR-0052 decision 1 (M26-33): the narrow test set is every test that reads
`web/`, `.claude/`, AGENTS.md or CLAUDE.md, pinned by a test that fails when a
test outside the list starts reading those paths.

`tests/repo/test_narrow_ci.py` scans each `.py` file for the path strings. A
test that reads `web/` through a shared helper module (this suite already
imports siblings such as `_browser.py`) is not found; the helper is. The pin
then asks for the helper to be added to `.github/narrow-tests.txt`. pytest
collects no test from a `_helper.py` path, so the importing test is still
skipped on a narrow pull request, while the pin passes.

Positive control: a test file naming `"web"` itself is found.
Constructed: a tmp_path tree; nothing outside it is read.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import ModuleType

import pytest

REPO = Path(__file__).resolve().parents[4]
PIN = REPO / "tests" / "repo" / "test_narrow_ci.py"


def _pin(monkeypatch: pytest.MonkeyPatch, root: Path) -> ModuleType:
    monkeypatch.syspath_prepend(str(PIN.parent))
    spec = importlib.util.spec_from_file_location("m26_33_probe_pin", PIN)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "ROOT", root)
    monkeypatch.setattr(module, "SCANNED", ["tests"])
    return module


def _tree(root: Path) -> None:
    tests = root / "tests"
    tests.mkdir(parents=True)
    (tests / "_webpaths.py").write_text(
        'from pathlib import Path\nWEB = Path(__file__).resolve().parents[1] / "web"\n',
        encoding="utf-8",
    )
    (tests / "test_via_helper.py").write_text(
        "from _webpaths import WEB\n\n\ndef test_x() -> None:\n    assert WEB.name\n",
        encoding="utf-8",
    )
    (tests / "test_direct.py").write_text(
        'from pathlib import Path\nP = Path("web") / "x"\n', encoding="utf-8"
    )


def test_positive_control_a_direct_reader_is_found(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _tree(tmp_path)
    assert "tests/test_direct.py" in _pin(monkeypatch, tmp_path)._readers()


def test_a_test_reading_web_through_a_helper_is_found(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _tree(tmp_path)
    readers = _pin(monkeypatch, tmp_path)._readers()
    assert "tests/test_via_helper.py" in readers, sorted(readers)

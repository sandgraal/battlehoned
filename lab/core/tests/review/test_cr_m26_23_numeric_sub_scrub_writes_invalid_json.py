# Probe from review of m26/23-blizzard-capture; reproduces the scrub writing userinfo.json and user-wow-us.json as invalid JSON
"""Blizzard's `/userinfo` answers `{"sub": "<digits>", "id": <same digits>}`,
and `/profile/user/wow` carries the same account id as a bare number at its
root. `Scrub.learn` collects `sub` as a *word* and `Scrub.apply` replaces
that word before the numbers, with byte boundaries that also match the bare
number. The bare `id` becomes `REDACTED-n`, unquoted, so the written file is
not JSON. The self-check does not parse its output, so the run succeeds and
`test_bnet_recorded.py::test_every_recorded_file_is_json...` would then fail
on the owner's first real recording.

Constructed input: the stand-in replies of `tests/scripts/test_blizzard_capture.py`
(the documented shapes). Nothing asks Blizzard, nothing touches an install.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType

ROOT = Path(__file__).resolve().parents[4]


def _stand_ins() -> ModuleType:
    path = ROOT / "tests" / "scripts" / "test_blizzard_capture.py"
    spec = importlib.util.spec_from_file_location("cr_m26_23_stand_ins", path)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


t = _stand_ins()


def _record(tmp: Path, *extra: str) -> dict[str, bytes]:
    t.bc.run(t.args(tmp, *extra), t.ENV, t.Stand(), prompt=lambda _p: t.USER, say=lambda _s: None)
    return {p.name: p.read_bytes() for p in tmp.glob("*.json")}


def test_every_file_the_user_step_writes_is_json(tmp_path: Path) -> None:
    files = _record(tmp_path, "--user")
    bad = []
    for name, data in sorted(files.items()):
        try:
            json.loads(data)
        except ValueError:
            bad.append(name)
    assert bad == [], f"written but not JSON: {bad}"


def test_control_the_public_step_writes_json(tmp_path: Path) -> None:
    files = _record(tmp_path)
    assert files
    for data in files.values():
        json.loads(data)

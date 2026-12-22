# Probe from review of m25/72-short-session-keeps-record; reproduces the pairs exemption for copyChecked accepting an API result as its argument
"""CONSTRUCTED edits of the real Core.lua, read as tokens; nothing runs Lua (L3).

`_kept_copy_walk` exempts `pairs ( value )` inside `copyChecked` from the
rule that `pairs` never walks an API result. It checks the function's name
only, and nothing pins who calls `copyChecked`, so an edit that hands it an
API result passes the rule. The positive control: the same walk outside
`copyChecked` is refused.
"""

from __future__ import annotations

import sys
from pathlib import Path

_ADDON_TESTS = Path(__file__).resolve().parents[4] / "tests" / "addon"
if str(_ADDON_TESTS) not in sys.path:
    sys.path.insert(0, str(_ADDON_TESTS))

import test_lab_addon as g  # noqa: E402

_ANCHOR = "local function loadKept(saved)\n"


def _problems(tmp_path: Path, inserted: str) -> list[str]:
    core = g.ADDON / "Core.lua"
    text = core.read_text(encoding="utf-8")
    assert text.count(_ANCHOR) == 1
    out = tmp_path / "Core.lua"
    out.write_text(text.replace(_ANCHOR, inserted + _ANCHOR, 1), encoding="utf-8")
    return g._pairs_problems(out, g._tokens(out))


def test_positive_control_a_walk_of_a_parameter_elsewhere_is_refused(tmp_path: Path) -> None:
    found = _problems(
        tmp_path, "local function leak(value)\n    for k in pairs(value) do end\nend\n\n"
    )
    assert found, found


def test_copy_checked_fed_an_api_result_is_refused(tmp_path: Path) -> None:
    found = _problems(
        tmp_path,
        "local function leak()\n    return copyChecked(C_Item.GetItemInfo(1), 0)\nend\n\n",
    )
    assert found, "copyChecked walked an API result and the pairs rule accepted it"

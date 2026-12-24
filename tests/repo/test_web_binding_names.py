"""The site's copy of the game's binding names matches the package's list.

The web job's own test is skipped when only the list changes, so the main job
checks it too (M31-03).
"""

from __future__ import annotations

import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LIST = ROOT / "lab/core/src/battlehoned/client_lists/binding-command.txt"
NAMES = ROOT / "web/src/lib/bindingNames.json"
# The page words these itself, by bar.
BAR = re.compile(r"(ACTIONBUTTON|MULTIACTIONBAR[1-7]BUTTON)([1-9]|1[0-2])")


def test_the_site_has_the_list_s_names() -> None:
    want: dict[str, str] = {}
    for line in LIST.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        name, _, _, label, _ = line.split("\t")
        if label and not BAR.fullmatch(name):
            want[name] = label
    assert want
    assert json.loads(NAMES.read_text(encoding="utf-8")) == want

"""The macOS and Windows Lab suites stay off the pull-request path (M18-15).

Owner decision, 2026-11-17: the desktop runs (about 18 minutes on macOS and
44 on Windows) run after each merge to main, nightly and by hand, never on a
pull request, and neither is a required check. Owner decision, 2026-11-18
(M15-21): not after each merge either, only nightly at 09:17 UTC and by hand.
Owner decision, 2026-11-24 (ADR-0031 amendment of that date, M22-24): the
Windows suite was paused, so `windows.yml` had no nightly run, only the
by-hand trigger. M30-11 (2026-12-22) put the nightly back, at the same time as
before: Windows is supported again.
Reads the workflow files and `.github/rulesets/main.json`; writes nothing.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"
DESKTOP = {"macos.yml": "lab (macos)", "windows.yml": "lab (windows)"}


def _triggers(name: str) -> dict[str, Any]:
    data = yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))
    # PyYAML reads the bare key `on` as the boolean True.
    on = data.get("on", data.get(True))
    assert isinstance(on, dict), name
    return on


NIGHTLY = set(DESKTOP)


@pytest.mark.parametrize("name", sorted(NIGHTLY))
def test_desktop_suite_runs_nightly_and_by_hand_only(name: str) -> None:
    on = _triggers(name)
    assert set(on) == {"schedule", "workflow_dispatch"}, name
    (entry,) = on["schedule"]
    # 09:17 UTC, 03:17 in the owner's local time (M15-21; Windows again M30-11).
    assert entry["cron"] == "17 9 * * *", entry


def test_the_windows_suite_is_whole_and_says_it_resumed() -> None:
    text = (WORKFLOWS / "windows.yml").read_text(encoding="utf-8")
    assert "RESUMED 2026-12-22 (M30-11)" in text
    assert "PAUSED since" not in text
    jobs = yaml.safe_load(text)["jobs"]
    assert set(jobs) == {"lab-windows"}
    assert jobs["lab-windows"]["runs-on"] == "windows-latest"
    assert "if" not in jobs["lab-windows"]


def test_the_by_hand_run_can_name_files_and_never_runs_them_through_the_shell() -> None:
    # The input reaches the shell only as an environment variable, never
    # spliced into the script text.
    data = yaml.safe_load((WORKFLOWS / "windows.yml").read_text(encoding="utf-8"))
    on = data.get("on", data.get(True))
    assert set(on["workflow_dispatch"]["inputs"]) == {"only"}
    for step in data["jobs"]["lab-windows"]["steps"]:
        assert "inputs." not in step.get("run", ""), step.get("name")


@pytest.mark.parametrize("name", sorted(DESKTOP))
def test_the_nightly_run_has_its_own_concurrency_group(name: str) -> None:
    data = yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))
    concurrency = data["concurrency"]
    assert "github.event_name == 'schedule'" in concurrency["group"], name
    assert "github.event_name != 'schedule'" in concurrency["cancel-in-progress"], name


def test_neither_desktop_job_is_a_required_check() -> None:
    ruleset = json.loads((ROOT / ".github" / "rulesets" / "main.json").read_text(encoding="utf-8"))
    contexts = {
        check["context"]
        for rule in ruleset["rules"]
        if rule["type"] == "required_status_checks"
        for check in rule["parameters"]["required_status_checks"]
    }
    assert not contexts & set(DESKTOP.values())

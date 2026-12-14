"""The Addons view's "Errors and resource use" panel (M25-23): per flavor,
what `addons errors --json` and `addons usage --json` read from the
lab-addon's records, the first time the Addons view is shown.

The page is driven under Node with the harness of `test_ui_account.py`, fed
what the real CLI printed through the real server. The install is that
module's two captures side by side (the launch client's character file
replaced by a later real schema-5 record, `cross-capture`). No capture of the lab-addon's errors
or samples exists yet (the owner's run, M25-O1, gives one), so every test
that shows some is `constructed`: the sections are spliced into the launch
client's real record, as `test_labaddon_errors_resources.py` does. Nothing
reads or writes a real install.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import test_labaddon_errors_resources as records
import test_ui_account as hub_tab
from test_ui_explorer import RLO

both = hub_tab.both
home = hub_tab.home
server = hub_tab.server
no_env_flavor = hub_tab.no_env_flavor

BETA = hub_tab.BETA
FOREVER = hub_tab.FOREVER
ERRORS = ["addons", "errors"]
USAGE = ["addons", "usage"]

_VIEW = r"""
function runtimeView() {
  const block = (li) => ({
    flavor: (li.children.find((e) => e.tagName === "h4") || { textContent: null }).textContent,
    items: li.all().filter((e) => has(e, "crashes-item")).map((e) => e.textContent),
    clear: li.all().filter((e) => has(e, "crashes-clear")).map((e) => e.textContent),
    files: li.all().filter((e) => has(e, "crashes-file")).map((e) => e.textContent),
    errors: li.all().filter((e) => has(e, "crashes-error")).map((e) => e.textContent),
  });
  return {
    errors: ids["runtime-errors"].children.map(block),
    usage: ids["runtime-usage"].children.map(block),
    status: ids["runtime-status"].textContent,
  };
}
"""

_STEPS = r"""
      } else if (step.runtime_open !== undefined) {
        const before = requests.length;
        ids["sec-addons"].fire("click");
        for (let n = 0; n < 12; n++) await tick();
        out.steps.push({ runtime: runtimeView(), newRequests: requests.slice(before) });
      } else if (step.runtime !== undefined) {
        out.steps.push({ runtime: runtimeView() });
"""

_ANCHOR = hub_tab._ANCHOR
_VIEW_ANCHOR = hub_tab._VIEW_ANCHOR
_HUB_HARNESS = hub_tab._harness


def _harness() -> str:
    text = _HUB_HARNESS()
    text = text.replace(_VIEW_ANCHOR, _VIEW + _VIEW_ANCHOR, 1)
    return text.replace(_ANCHOR, _STEPS.lstrip("\n") + _ANCHOR, 1)


def _drive(folder: Path, scenario: dict[str, Any]) -> dict[str, Any]:
    original = hub_tab._harness
    hub_tab._harness = _harness
    try:
        return hub_tab._drive(folder, scenario)
    finally:
        hub_tab._harness = original


def _scenario(server: Any, steps: list[dict[str, Any]]) -> dict[str, Any]:
    scenario = hub_tab._scenario(server, steps)
    for flavor in (BETA, FOREVER):
        for command in (ERRORS, USAGE):
            run = hub_tab._run_of(server, command, {"flavor": flavor})
            assert run["exit_code"] == 0, run["stderr"]
            scenario["runs"].append(run)
    return scenario


def _run(scenario: dict[str, Any], command: list[str], flavor: str) -> dict[str, Any]:
    [run] = [
        r for r in scenario["runs"] if r["command"] == command and r["params"] == {"flavor": flavor}
    ]
    return run


def _blocks(view: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    return {b["flavor"]: b for b in view}


def _splice(root: Path) -> None:
    """The launch client's character file replaced by the later real schema-5
    record (`macos-71139`) with the constructed sections spliced in: the
    record the two-capture install holds predates schema 5."""
    path = hub_tab._lab(root, FOREVER, hub_tab.LAUNCH_ACCOUNT, hub_tab.WARLOCK)
    path.write_bytes(records.spliced(records.ERRORS_CONSTRUCTED, records.RESOURCES_CONSTRUCTED))


# ─── the panel ───────────────────────────────────────────────────────────────


def test_the_page_holds_the_panel_in_the_addons_section(server: Any) -> None:
    body = hub_tab._page(server).body.decode("utf-8")
    view = body[body.index('<section id="addons-view"') : body.index('<section id="explorer-view"')]
    assert (
        '<div id="runtime" class="panel runtime" role="region" aria-labelledby="runtime-heading">'
        in view
    )
    assert '<h3 id="runtime-heading">Errors and resource use</h3>' in view
    assert '<p id="runtime-status" role="status"></p>' in view
    assert view.index('id="crashes"') < view.index('id="runtime"') < view.index('class="about"')
    for words in ("<code>wowlab addons errors</code>", "<code>wowlab addons usage</code>"):
        assert words in view
    assert "[verify]" not in view


def test_records_without_the_sections_say_how_to_get_them(
    server: Any, both: Path, tmp_path: Path
) -> None:
    steps = [{"runtime": True}, {"runtime_open": True}]
    out = _drive(tmp_path / "node", _scenario(server, steps))
    before, shown = out["steps"]
    assert before["runtime"]["errors"] == []  # nothing read until the view is shown
    reads = [r for r in hub_tab._bodies(out["requests"]) if r["command"] in (ERRORS, USAGE)]
    assert reads == [
        {"command": ERRORS, "params": {"flavor": BETA}},
        {"command": USAGE, "params": {"flavor": BETA}},
        {"command": ERRORS, "params": {"flavor": FOREVER}},
        {"command": USAGE, "params": {"flavor": FOREVER}},
    ]
    errors = _blocks(shown["runtime"]["errors"])
    assert list(errors) == [BETA, FOREVER]
    assert all("wowlab addon install lab updates" in b["clear"][0] for b in errors.values())
    usage = _blocks(shown["runtime"]["usage"])
    assert all("/wowlab resources on" in b["clear"][0] for b in usage.values())


def test_constructed_errors_group_per_addon_and_usage_ranks(
    server: Any, both: Path, tmp_path: Path
) -> None:
    _splice(both)
    out = _drive(tmp_path / "node", _scenario(server, [{"runtime_open": True}]))
    view = out["steps"][0]["runtime"]
    forever = _blocks(view["errors"])[FOREVER]
    items = [re.sub(r"\s+", " ", i) for i in forever["items"]]
    assert items[0].startswith(
        "5x WeakAuras.lua:123 Interface/AddOns/WeakAuras/WeakAuras.lua:123: attempt"
    )
    assert any(i.startswith("2x core/parser.lua:77 ") for i in items)
    assert any("cut to WowLab's limit" in f for f in forever["files"])
    usage = _blocks(view["usage"])[FOREVER]
    assert [re.sub(r"\s+", " ", i) for i in usage["items"]] == [
        "Details 30.3 MiB (peak 30.3 MiB), CPU 30 ms a minute",
        "WeakAuras 23.4 MiB (peak 25.4 MiB), CPU 120 ms a minute",
        "WowLab 820 KiB (peak 820 KiB), CPU 1 ms a minute",
    ]


def test_hostile_error_text_is_shown_not_applied_constructed(
    server: Any, both: Path, tmp_path: Path
) -> None:
    _splice(both)
    scenario = _scenario(server, [{"runtime_open": True}])
    run = _run(scenario, ERRORS, FOREVER)
    report = json.loads(run["stdout"])
    report["errors"]["groups"][0]["errors"][0]["message"] = f"<img src=x>{RLO}Evil"
    run["stdout"] = json.dumps(report)
    out = _drive(tmp_path / "node", scenario)
    items = _blocks(out["steps"][0]["runtime"]["errors"])[FOREVER]["items"]
    assert any("<img src=x>⟨U+202E⟩Evil" in i for i in items)


def test_a_failed_run_is_said_in_its_block_constructed(
    server: Any, both: Path, tmp_path: Path
) -> None:
    scenario = _scenario(server, [{"runtime_open": True}])
    run = _run(scenario, ERRORS, FOREVER)
    run["exit_code"], run["stdout"], run["stderr"] = 1, "", "wowlab: something went wrong"
    out = _drive(tmp_path / "node", scenario)
    blocks = _blocks(out["steps"][0]["runtime"]["errors"])
    assert blocks[FOREVER]["errors"] == ["wowlab: something went wrong"]
    assert blocks[BETA]["errors"] == []


# ─── what the section may do ─────────────────────────────────────────────────


def test_the_section_runs_only_the_two_reads_and_changes_nothing() -> None:
    script = (hub_tab.first_stage._TEMPLATES / "page.js").read_text(encoding="utf-8")
    start = script.index("// ─── addon errors and resource use (M25-23)")
    body = script[start : script.index("  // ─── ", start + 10)]
    assert body.count('const ADDONS_ERRORS = ["addons", "errors"];') == 1
    assert re.findall(r"runJson\(([^)]*)\)", body) == [
        "ADDONS_ERRORS, { flavor: folder }, false, true",
        '["addons", "usage"], { flavor: folder }, false, true',
    ]
    for word in (r"\bconfirm\b", r"\byes\b", "innerHTML", "setAttribute", r"fetch\(", "href"):
        assert not re.search(word, body), word
    assert 'if (name === "addons") alone(runtimeSay, () => loadRuntime());' in script

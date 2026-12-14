"""The "Web: lint, typecheck, tests" check reports on every pull request
(M26-20, ADR-0051).

Until M26-20 `web.yml` ran only when `web/**` changed, so making its check
required would have left every other pull request waiting on "Expected"
forever. Now the workflow triggers on every pull request, a `changes` job
asks whether anything the web app depends on changed, and the `web` job runs
either the full build or one genuinely successful step, under the same
check name. This mirrors ci.yml's docs-only path (test_push_runs_everything.py
grades that one; the evaluator below follows its, with `>=` added).

Reads `web.yml` as data; nothing is executed and nothing is written.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WEB_YML = ROOT / ".github" / "workflows" / "web.yml"
CHECK = "Web: lint, typecheck, tests"
NO_OP = "No web change — build skipped"
FULL_STEPS = {
    "Install Node",
    "Node version",
    "npm ci",
    "Typecheck",
    "ESLint",
    "Shells for the quoting tests",
    "Unit tests (Vitest)",
    "Build",
    "Install Chromium headless shell for Playwright",
    "Smoke tests (Playwright, against next start)",
}


TOKEN = re.compile(r"\s*(\(|\)|!cancelled\(\)|&&|\|\||==|!=|>=|'[^']*'|\d+|[A-Za-z_][\w.-]*)")


def evaluate(text: str, context: dict[str, Any]) -> Any:
    """Evaluate the subset of GitHub's `${{ }}` the workflow uses: `==`,
    `!=`, `>=`, `&&`, `||`, parentheses, string and integer literals and
    context references (missing: None, GitHub's null). Like
    test_push_runs_everything.py's evaluator, with `>=` and numbers added for
    the changed-file count. `>=` against null is false, as on GitHub."""
    text = text.strip()
    if text.startswith("${{") and text.endswith("}}"):
        text = text[3:-2]
    tokens, pos = [], 0
    while pos < len(text.rstrip()):
        match = TOKEN.match(text, pos)
        assert match, f"unsupported expression at {text[pos:]!r}"
        tokens.append(match.group(1))
        pos = match.end()
    pos = 0

    def value() -> Any:
        nonlocal pos
        token = tokens[pos]
        pos += 1
        if token == "(":
            result = disjunction()
            assert tokens[pos] == ")"
            pos += 1
            return result
        if token.startswith("'"):
            return token[1:-1]
        if token.isdigit():
            return int(token)
        return context.get(token)

    def comparison() -> Any:
        nonlocal pos
        left = value()
        if pos < len(tokens) and tokens[pos] in ("==", "!=", ">="):
            op = tokens[pos]
            pos += 1
            right = value()
            if op == ">=":
                return isinstance(left, int) and isinstance(right, int) and left >= right
            left = "" if left is None else left
            return (left == right) if op == "==" else (left != right)
        return left

    def conjunction() -> Any:
        nonlocal pos
        result = comparison()
        while pos < len(tokens) and tokens[pos] == "&&":
            pos += 1
            right = comparison()
            result = result and right
        return result

    def disjunction() -> Any:
        nonlocal pos
        result = conjunction()
        while pos < len(tokens) and tokens[pos] == "||":
            pos += 1
            right = conjunction()
            result = result or right
        return result

    result = disjunction()
    assert pos == len(tokens), tokens[pos:]
    return result


def _as_output(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    return "" if value is None else str(value)


def _workflow() -> dict[str, Any]:
    data = yaml.safe_load(WEB_YML.read_text("utf-8"))
    assert isinstance(data, dict)
    return data


def _triggers() -> dict[str, Any]:
    # PyYAML reads the bare key `on` as the boolean True.
    data = _workflow()
    on = data.get("on", data.get(True))
    assert isinstance(on, dict)
    return on


def test_every_pull_request_triggers_the_workflow() -> None:
    pr = _triggers()["pull_request"]
    assert pr == {"branches": ["main"]}, pr
    assert "paths" not in pr and "paths-ignore" not in pr


def test_exactly_one_job_carries_the_check_name_and_it_is_never_skipped() -> None:
    jobs = _workflow()["jobs"]
    named = [key for key, job in jobs.items() if job.get("name") == CHECK]
    # A second job of the same name, skipped, would report success and could
    # satisfy the required check on its own.
    assert named == ["web"], named
    web = jobs["web"]
    assert web["needs"] == "changes"
    # Runs whatever `changes` did, failure included; only a cancel stops it.
    assert web["if"] == "${{ !cancelled() }}"


def test_the_filter_covers_the_web_app_and_this_workflow() -> None:
    changes = _workflow()["jobs"]["changes"]
    # On a pull request the filter reads the file list through the API, so
    # the job checks nothing out; on any other event the filter is skipped.
    assert not any("actions/checkout" in str(s.get("uses", "")) for s in changes["steps"])
    assert changes["permissions"] == {"contents": "read", "pull-requests": "read"}
    (step,) = [s for s in changes["steps"] if "paths-filter" in str(s.get("uses", ""))]
    filters = yaml.safe_load(step["with"]["filters"])
    assert filters == {"web": ["web/**", ".github/workflows/web.yml"]}
    assert step["if"] == "github.event_name == 'pull_request'"
    assert _workflow()["permissions"] == {"contents": "read"}


def _steps_run(
    event: str, result: str, web_changed: bool | None, changed_files: int | None = None
) -> set[str]:
    jobs = _workflow()["jobs"]
    context: dict[str, str] = {"needs.changes.result": result}
    if result == "success":
        filter_ctx: dict[str, Any] = {"github.event_name": event}
        if event == "pull_request":
            filter_ctx["github.event.pull_request.changed_files"] = changed_files or 1
        if web_changed is not None:
            filter_ctx["steps.filter.outputs.web"] = str(web_changed).lower()
        for name, expr in jobs["changes"]["outputs"].items():
            context[f"needs.changes.outputs.{name}"] = _as_output(evaluate(expr, filter_ctx))
    ran = set()
    for step in jobs["web"]["steps"]:
        if "if" in step:
            value = evaluate(step["if"], context)
            # Every `if:` compares explicitly; a bare string "false" is true.
            assert isinstance(value, bool), step["if"]
            if not value:
                continue
        ran.add(step.get("name", step.get("uses", "")))
    return ran - {s for s in ran if str(s).startswith("actions/checkout@")}


CASES = [
    ("pr-web-changed", "pull_request", "success", True, FULL_STEPS),
    ("pr-nothing-web", "pull_request", "success", False, {NO_OP}),
    # The filter's file list stops at 3000 (the API's limit) without saying
    # so: a PR that large takes the full path whatever the filter said.
    ("pr-2999-files-nothing-web", "pull_request", "success", False, {NO_OP}, 2999),
    ("pr-3000-files-filter-false", "pull_request", "success", False, FULL_STEPS, 3000),
    ("pr-5000-files-filter-false", "pull_request", "success", False, FULL_STEPS, 5000),
    ("changes-failed", "pull_request", "failure", None, FULL_STEPS),
    ("changes-skipped", "pull_request", "skipped", None, FULL_STEPS),
    ("push-main", "push", "success", None, FULL_STEPS),
    ("push-main-filter-false", "push", "success", False, FULL_STEPS),
    ("manual-run", "workflow_dispatch", "success", None, FULL_STEPS),
]


@pytest.mark.parametrize(
    ("event", "result", "web_changed", "expected", "changed_files"),
    [pytest.param(*case[1:], *([None] * (6 - len(case))), id=case[0]) for case in CASES],
)
def test_the_check_runs_a_real_step_in_every_case(
    event: str,
    result: str,
    web_changed: bool | None,
    expected: set[str],
    changed_files: int | None,
) -> None:
    assert _steps_run(event, result, web_changed, changed_files) == expected


def test_the_no_op_step_does_not_need_the_web_directory() -> None:
    (step,) = [s for s in _workflow()["jobs"]["web"]["steps"] if s.get("name") == NO_OP]
    # The job's default working directory is web/; the no-op must not depend
    # on it, nor on anything the full path installs.
    assert step["working-directory"] == "${{ runner.temp }}"
    assert step["run"].startswith("echo ")
    assert not step.get("continue-on-error")


def test_every_step_but_checkout_is_on_exactly_one_branch() -> None:
    full = "needs.changes.result != 'success' || needs.changes.outputs.web == 'true'"
    skip = "needs.changes.result == 'success' && needs.changes.outputs.web != 'true'"
    for step in _workflow()["jobs"]["web"]["steps"]:
        if str(step.get("uses", "")).startswith("actions/checkout@"):
            assert "if" not in step
            continue
        assert step.get("if") in (full, skip), step


def test_the_evaluator_reads_the_file_count() -> None:
    """Positive control: `>=` compares numbers, and null (a push has no
    pull_request) is never >= anything."""
    assert evaluate("n >= 3000", {"n": 3000}) is True
    assert evaluate("n >= 3000", {"n": 2999}) is False
    assert evaluate("n >= 3000", {}) is False
    assert evaluate("a == 'x' || n >= 3000", {"a": "y", "n": 3001}) is True

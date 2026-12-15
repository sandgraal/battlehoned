"""A pull request with no Python surface runs only the narrow test set
(ADR-0052 decision 1, M26-33).

`ci.yml`'s `changes` job gives `no_python_surface` when a pull request touches
only `.claude/`, `web/`, `docs/**/*.md`, AGENTS.md and CLAUDE.md and no doc a test
reads. `quality` then runs the lint and the tests in `.github/narrow-tests.txt`
and reports SUCCESS under its own name. This pins:
- the filter's paths, and that it is an allow-list;
- the output, which a push to main never takes;
- what `quality` runs in each case, using the evaluator of
  `test_push_runs_everything.py`;
- the list: every test outside the narrow folders that reads `web/`,
  `.claude/`, AGENTS.md or CLAUDE.md is in it, and every entry is a real test
  path that is either a narrow folder or such a reader.

The scan reads string constants in the code of each test file (not its
docstrings): `"web"`, `"web/..."`, `".claude"`, `".claude/..."`, `"AGENTS.md"`
and `"CLAUDE.md"`. Nothing is executed; writes nothing.
"""

from __future__ import annotations

import ast
from pathlib import Path

import pytest
import yaml
from test_push_runs_everything import BIDI, FULL, GATE, WITHOUT, _outputs, _steps_run, evaluate

ROOT = Path(__file__).resolve().parents[2]
LIST = ROOT / ".github" / "narrow-tests.txt"
NARROW_STEP = "Narrow PR — tests that read web/, .claude/, AGENTS.md, CLAUDE.md"
SCANNED = ["lab/core/tests", "tests"]
READ_NAMES = {"web", ".claude", "AGENTS.md", "CLAUDE.md"}
PYTHON_SURFACE_FILTER = [
    "**",
    "!.claude/**",
    "!web/**",
    "!docs/**/*.md",
    "!AGENTS.md",
    "!CLAUDE.md",
]


def _list() -> list[str]:
    lines = [ln.strip() for ln in LIST.read_text("utf-8").splitlines()]
    return [ln for ln in lines if ln and not ln.startswith("#")]


def _narrow_dirs() -> set[str]:
    return {p for p in _list() if (ROOT / p).is_dir()}


def _in_narrow_dir(rel: str) -> bool:
    return any(rel.startswith(d + "/") for d in _narrow_dirs())


def _is_path_name(v: str) -> bool:
    """A string constant that names one of the paths: `web`, `web/x`, `./web`,
    `../.claude/hooks`, `/x/web/y` (a part of an f-string), `AGENTS.md`."""
    if v in READ_NAMES:
        return True
    stripped = v
    while stripped.startswith(("./", "../")):
        stripped = stripped.split("/", 1)[1]
    if stripped in READ_NAMES or stripped.startswith(("web/", ".claude/")):
        return True
    return any(m in v for m in ("/web/", "/.claude/")) or v.endswith(("/web", "/.claude"))


def _tree(text: str) -> ast.Module:
    return ast.parse(text)


def _reads(text: str) -> bool:
    """Whether this file's own code names one of the paths (not a docstring)."""
    tree = _tree(text)
    docstrings = set()
    for node in ast.walk(tree):
        if (
            isinstance(node, ast.Module | ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef)
            and node.body
            and isinstance(node.body[0], ast.Expr)
            and isinstance(node.body[0].value, ast.Constant)
        ):
            docstrings.add(id(node.body[0].value))
    return any(
        isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and id(node) not in docstrings
        and _is_path_name(node.value)
        for node in ast.walk(tree)
    )


def _imports(text: str) -> set[str]:
    """Every module name this file imports, by its last dotted part and by
    each name taken from a package (`from scripts import gen_x`)."""
    names: set[str] = set()
    for node in ast.walk(_tree(text)):
        if isinstance(node, ast.Import):
            names |= {a.name.rsplit(".", 1)[-1] for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                names.add(node.module.rsplit(".", 1)[-1])
            names |= {a.name for a in node.names}
    return names


def _sources() -> dict[str, str]:
    """Every `.py` the tests can import from: the test folders and scripts/."""
    out = {}
    for folder in [*SCANNED, "scripts"]:
        for source in sorted((ROOT / folder).rglob("*.py")):
            if "fixtures" in source.parts or source == Path(__file__).resolve():
                continue
            out[source.relative_to(ROOT).as_posix()] = source.read_text("utf-8")
    return out


def _readers() -> set[str]:
    """The test files (`test_*.py`) that read the paths: directly, or through
    an imported module (a helper beside them, or a scripts/ module) that does,
    followed to any depth. pytest collects only test files, so a helper is
    never what the list names (M26-33 review)."""
    sources = _sources()
    by_stem: dict[str, list[str]] = {}
    for rel in sources:
        by_stem.setdefault(Path(rel).stem, []).append(rel)
    flagged = {rel for rel, text in sources.items() if _reads(text)}
    imports = {rel: _imports(text) for rel, text in sources.items()}
    grew = True
    while grew:
        grew = False
        for rel, names in imports.items():
            if rel in flagged:
                continue
            if any(m in flagged for n in names for m in by_stem.get(n, ())):
                flagged.add(rel)
                grew = True
    return {r for r in flagged if Path(r).name.startswith("test_") and not r.startswith("scripts/")}


def _workflow() -> dict:
    data = yaml.safe_load((ROOT / ".github" / "workflows" / "ci.yml").read_text("utf-8"))
    assert isinstance(data, dict)
    return data


def _filters() -> dict[str, list[str]]:
    steps = _workflow()["jobs"]["changes"]["steps"]
    (step,) = [s for s in steps if s.get("id") == "filter"]
    filters = yaml.safe_load(step["with"]["filters"])
    assert isinstance(filters, dict)
    return filters


def test_the_list_names_the_four_narrow_folders() -> None:
    assert {"tests/repo", "tests/harness", "tests/scripts", "tests/web"} <= set(_list())


def test_every_test_outside_the_narrow_folders_that_reads_those_paths_is_listed() -> None:
    listed = set(_list())
    missing = sorted(r for r in _readers() if not _in_narrow_dir(r) and r not in listed)
    assert not missing, (
        "add these to .github/narrow-tests.txt, or a pull request touching only "
        f"web/, .claude/ or the agent docs skips them: {missing}"
    )


def test_every_listed_path_exists_and_is_a_folder_or_a_reader() -> None:
    readers = _readers()
    for entry in _list():
        path = ROOT / entry
        assert path.exists(), f"{entry} does not exist"
        if path.is_file():
            assert path.name.startswith("test_"), (
                f"{entry} is not a test file, and pytest collects nothing from it: "
                "list the test files that import it"
            )
        if path.is_dir():
            assert entry in {"tests/repo", "tests/harness", "tests/scripts", "tests/web"}, entry
        else:
            assert entry in readers, (
                f"{entry} no longer reads those paths; listing it costs CI time"
            )
            assert not _in_narrow_dir(entry), f"{entry} is already in a listed folder"


def test_the_scanner_reads_code_not_docstrings_constructed() -> None:
    assert _reads('P = ROOT / "web" / "x"')
    assert _reads('P = ROOT / ".claude" / "hooks"')
    assert _reads('P = ROOT / "AGENTS.md"')
    assert _reads('P = f"{ROOT}/web/x"')
    assert _reads('P = Path("./web")')
    assert _reads('P = Path("../.claude/hooks")')
    assert _reads('P = Path(__file__).parent / "../../web"')
    assert _reads('P = ROOT / "web/src/a.ts"')
    assert not _reads('"""Reads `web/` and `.claude/rules` and AGENTS.md."""\nx = 1')
    assert not _reads("# web/ and .claude/ in a comment\nx = 1")


def test_the_python_surface_filter_is_an_allow_list() -> None:
    assert _filters()["python_surface"] == PYTHON_SURFACE_FILTER


def test_the_filter_covers_no_python_path() -> None:
    allowed = [p[1:] for p in PYTHON_SURFACE_FILTER if p.startswith("!")]
    # Non-Markdown files under docs/ stay a Python surface: tests read some.
    assert "docs/**" not in allowed
    for surface in (
        "lab/",
        "scripts/",
        "tests/",
        ".github/",
        "pyproject.toml",
        "uv.lock",
        "Makefile",
    ):
        for pattern in allowed:
            assert not surface.startswith(pattern.removesuffix("**")), (surface, pattern)


def _filter_outputs(*, surface: bool, doc_tests: bool = False) -> dict[str, str]:
    return {
        "non_docs": "true",
        "doc_tests": str(doc_tests).lower(),
        "addon_probes": "false",
        "python_surface": str(surface).lower(),
    }


NARROW_RAN = {NARROW_STEP}
CASES = [
    # (id, event, changes result, filters, expected steps among those named)
    ("pr-no-surface", "pull_request", "success", _filter_outputs(surface=False), NARROW_RAN),
    ("pr-surface", "pull_request", "success", _filter_outputs(surface=True), {WITHOUT, GATE}),
    (
        "pr-doc-a-test-reads",
        "pull_request",
        "success",
        _filter_outputs(surface=False, doc_tests=True),
        {WITHOUT, GATE},
    ),
    ("push-no-surface-diff", "push", "success", _filter_outputs(surface=False), {FULL, GATE}),
    ("changes-failed", "pull_request", "failure", {}, {FULL, GATE}),
]


@pytest.mark.parametrize(
    ("event", "result", "filters", "expected"),
    [pytest.param(*case[1:], id=case[0]) for case in CASES],
)
def test_what_quality_runs(
    event: str, result: str, filters: dict[str, str], expected: set[str]
) -> None:
    outputs = _outputs(event, filters) if result == "success" else {}
    ran = _steps_run(result, outputs) & {FULL, WITHOUT, GATE, BIDI, NARROW_STEP}
    assert ran == expected


def test_a_push_never_has_no_python_surface() -> None:
    for surface in (True, False):
        outputs = _outputs("push", _filter_outputs(surface=surface))
        assert outputs["no_python_surface"] == "false"


def test_a_pull_request_takes_the_output_only_when_both_filters_are_false() -> None:
    expr = _workflow()["jobs"]["changes"]["outputs"]["no_python_surface"]
    for surface in ("true", "false", ""):
        for doc_tests in ("true", "false", ""):
            ctx = {
                "github.event_name": "pull_request",
                "steps.filter.outputs.python_surface": surface,
                "steps.filter.outputs.doc_tests": doc_tests,
            }
            assert evaluate(expr, ctx) is (surface == "false" and doc_tests == "false")


def test_a_docs_only_pull_request_keeps_its_own_path() -> None:
    outputs = _outputs("pull_request", {**_filter_outputs(surface=False), "non_docs": "false"})
    assert outputs["docs_only"] == "true"
    ran = _steps_run("success", outputs)
    assert BIDI in ran and NARROW_STEP not in ran


def test_the_narrow_step_runs_the_listed_file_and_nothing_else() -> None:
    steps = _workflow()["jobs"]["quality"]["steps"]
    (step,) = [s for s in steps if s.get("name") == NARROW_STEP]
    assert ".github/narrow-tests.txt" in step["run"]
    assert "not live" in step["run"]
    assert step["run"].count("pytest") == 1

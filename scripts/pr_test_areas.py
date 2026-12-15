"""Which tests a pull request may leave out (ADR-0052 decisions 2 and 3, M26-34).

This is the one place that maps areas to paths. The root `conftest.py` calls
`skipped()` when pytest is given `--changed-files`, which only ci.yml's
`quality` job does, and only on a pull request. Pushes to main, nightly.yml,
`make test` and every local run collect everything.

Only two kinds of test file can be left out:

- the tests of a frozen or dropped area (`AREAS`, ADR-0050): they run when a
  changed path is one of the area's modules, or a module the test (or a test
  file it imports) names in an import;
- a review probe: it runs when a changed module is anywhere in what its
  imports reach. A probe that drives the CLI reaches the whole library. A
  probe that grades the `wowlab ui` page is treated as a test of that area. A
  probe that imports nothing from the package always runs.

Every other test (the core: guard, luadata, proposal, the parsers, the L1
sweeps, the companion and sync code) always runs.

Anything unclear runs everything: a changed path that is not listed below, a
deleted or renamed file, a change to what guard, luadata or proposal import,
an empty list, or an error here.
"""

from __future__ import annotations

import ast
import fnmatch
import functools
import re
from pathlib import Path

SOURCE = "lab/core/src/wowlab_core/"
TEST_ROOTS = ("lab/core/tests", "tests")
REVIEW = ("lab/core/tests/review/", "tests/review/")

# area -> (its modules under wowlab_core, the names of its test files directly
# in lab/core/tests). The format parser tests under parser/ are core.
AREAS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "viewer": (
        (
            "blp",
            "casc",
            "cascfiles",
            "charmodel",
            "compositor",
            "dressing",
            "gltf",
            "m2",
            "png",
            "renderplan",
            "cli._cmd_casc",
            "cli._cmd_charmodel",
        ),
        (
            "test_casc*.py",
            "test_charmodel*.py",
            "test_cli_casc.py",
            "test_cli_char_dressing.py",
            "test_cli_char_model.py",
            "test_blp_live.py",
            "test_compositor_live.py",
            "test_dressing.py",
            "test_gltf.py",
            "test_renderplan*.py",
        ),
    ),
    "looks": (
        ("looks", "lookspage", "cli._cmd_looks"),
        ("test_looks*.py", "test_cli_looks*.py"),
    ),
    "art": (
        ("art", "artinstall", "artsgdb", "artstore", "imagesniff", "cli._cmd_art"),
        ("test_art*.py", "test_cli_art*.py"),
    ),
    "market": (
        ("auctionator", "marketstore", "cli._cmd_market"),
        ("test_auctionator*.py", "test_marketstore.py", "test_cli_market.py"),
    ),
    "svmerge": (
        ("svmerge",),
        ("test_svmerge*.py", "test_cli_sv_merge*.py"),
    ),
    "talents": (
        ("talentlink", "talents", "talentstore", "talentstring", "cli._cmd_talents"),
        ("test_talent*.py", "test_cli_talents*.py"),
    ),
    "simc": (
        ("simcprofile", "simexport", "simlink"),
        (
            "test_simc*.py",
            "test_simexport.py",
            "test_simlink.py",
            "test_cli_char_simc.py",
            "test_cli_char_sim_export*.py",
        ),
    ),
    "ui": (
        ("ui", "ui._winjob", "cli._cmd_ui"),
        ("test_ui_*.py",),
    ),
}

# Non-Python files under wowlab_core that belong to one module. Any other
# data file runs everything.
DATA_FILES: dict[str, str] = {
    "art_install.toml": "artinstall",
    "art_picks.toml": "art",
    "dressing_sites.toml": "dressing",
    "simc_format.toml": "simcprofile",
    "ui/templates/": "ui",
    "ui/site_icons/": "ui",
}

# A change to one of these, or to anything they import, runs everything.
LOAD_BEARING = ("guard", "luadata", "proposal")
# So does a change to one of these: shared by most of the package.
SHARED = (
    "",  # wowlab_core/__init__.py
    "__main__",
    "cli",
    "cli.__main__",
    "cli._changes",
    "cli._common",
    "errors",
    "filemap",
    "install",
    "layout",
    "longpath",
    "lookstore",
    "process",
    "snapshot",
    "verdict",
)

# Paths outside the Python source and tests that a test may read. A change
# there runs the filtered files whose code names it. Everything else not
# covered above (conftest.py, pyproject.toml, uv.lock, the Makefile,
# .github/, scripts/, fixtures, test helpers, a new root file) runs
# everything.
READ_PATHS = ("web/", "docs/", ".claude/", "lab/addon/", "AGENTS.md", "CLAUDE.md")

# A test that walks the source tree or the command tree grades every module.
WALKS = re.compile(
    r"walk_packages|iter_modules|wowlab_core\.__file__|wowlab_core\.__path__|"
    r"[\"']wowlab_core[\"']|get_command\(|registered_commands|registered_groups|"
    r"list_commands|\.commands(\.(items|values|keys|get)\(|\[|\))|UI_PARITY"
)


def _strings(tree: ast.Module) -> set[str]:
    """String constants in the code, docstrings left out."""
    docs = set()
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and isinstance(body[0], ast.Expr):
            docs.add(id(body[0].value))
    return {
        node.value
        for node in ast.walk(tree)
        if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docs
    }


def _imported(tree: ast.Module, package: str) -> set[str]:
    """Every dotted name an import statement in `tree` may mean."""
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names |= {a.name for a in node.names}
        elif isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if node.level:
                parts = package.split(".")
                parts = parts[: len(parts) - node.level + 1]
                base = ".".join([*parts, base] if base else parts)
            names.add(base)
            names |= {f"{base}.{a.name}" for a in node.names}
    return names


def _short(name: str, modules: dict[str, str]) -> str | None:
    """The module a dotted name means, without the `wowlab_core.` prefix."""
    if name != "wowlab_core" and not name.startswith("wowlab_core."):
        return None
    short = name[len("wowlab_core.") :]
    return short if short in modules else None


class Repo:
    """The import graph of the package and of the test files, read as text."""

    def __init__(self, root: Path) -> None:
        self.root = root
        source = root / SOURCE
        self.modules: dict[str, str] = {}
        for path in sorted(source.rglob("*.py")):
            parts = list(path.relative_to(source).with_suffix("").parts)
            if parts[-1] == "__init__":
                parts.pop()
            self.modules[".".join(parts)] = path.relative_to(root).as_posix()
        self.imports: dict[str, set[str]] = {}
        for module, rel in self.modules.items():
            tree = ast.parse((root / rel).read_text("utf-8"))
            package = "wowlab_core." + module if module else "wowlab_core"
            if not rel.endswith("/__init__.py"):
                package = package.rsplit(".", 1)[0]
            found = _imported(tree, package) | _strings(tree)
            self.imports[module] = {m for n in found if (m := _short(n, self.modules)) is not None}
        self.tests: dict[str, tuple[set[str], set[str], set[str], bool]] = {}
        stems: dict[str, list[str]] = {}
        trees = {}
        for top in TEST_ROOTS:
            for path in sorted((root / top).rglob("*.py")):
                if "fixtures" in path.relative_to(root).parts:
                    continue
                rel = path.relative_to(root).as_posix()
                text = path.read_text("utf-8")
                trees[rel] = (ast.parse(text), bool(WALKS.search(text)))
                stems.setdefault(path.stem, []).append(rel)
        for rel, (tree, walks) in trees.items():
            names = _imported(tree, "")
            strings = _strings(tree)
            direct = {m for n in names | strings if (m := _short(n, self.modules)) is not None}
            # A test that names a source file grades it, imported or not.
            direct |= {m for m, f in self.modules.items() if Path(f).name in strings and m}
            helpers = {
                other
                for n in names | strings
                for other in stems.get(n.rsplit(".", 1)[-1], ())
                if other != rel
            }
            self.tests[rel] = (direct, helpers, strings, walks)

    def closure(self, seeds: set[str]) -> set[str]:
        seen: set[str] = set()
        stack = list(seeds)
        while stack:
            module = stack.pop()
            if module not in seen:
                seen.add(module)
                stack.extend(self.imports[module])
        return seen

    def reach(self, rel: str) -> tuple[set[str], set[str], set[str]]:
        """What a test file uses through the test files it imports: the
        modules they name, the test files themselves, and their strings."""
        modules: set[str] = set()
        files: set[str] = set()
        strings: set[str] = set()
        stack = [rel]
        while stack:
            current = stack.pop()
            if current not in files:
                files.add(current)
                direct, helpers, found, _ = self.tests[current]
                modules |= direct
                strings |= found
                stack.extend(helpers)
        return modules, files, strings

    def area_of(self, rel: str) -> str | None:
        """The area a test file belongs to, or None for the core."""
        folder, _, name = rel.rpartition("/")
        if folder == "lab/core/tests":
            for area, (_, patterns) in AREAS.items():
                if any(fnmatch.fnmatchcase(name, p) for p in patterns):
                    return area
        if rel.startswith(REVIEW):
            direct, helpers, _, _ = self.tests[rel]
            if "ui" in direct or any(Path(h).name.startswith("test_ui_") for h in helpers):
                return "ui"
        return None

    def run_all_modules(self) -> set[str]:
        """The modules whose change runs everything."""
        # Not through the package's own __init__ files or the CLI, which
        # would name the whole package.
        return self.closure(set(LOAD_BEARING) & set(self.modules)) | set(SHARED)


@functools.lru_cache(maxsize=1)
def _repo(root: Path) -> Repo:
    return Repo(root)


def _data_owner(tail: str) -> str | None:
    for entry, module in DATA_FILES.items():
        if tail == entry or (entry.endswith("/") and tail.startswith(entry)):
            return module
    return None


def _names_path(strings: set[str], changed: str) -> bool:
    """Whether a test's string constants name the read path `changed` is in."""
    top = next(p for p in READ_PATHS if changed == p or changed.startswith(p))
    word = "lab" if top == "lab/addon/" else top.rstrip("/")
    name = changed.rsplit("/", 1)[-1]
    for value in strings:
        cleaned = value
        while cleaned.startswith(("./", "../")):
            cleaned = cleaned.split("/", 1)[1]
        if cleaned in (word, name, changed) or cleaned.startswith((top, word + "/")):
            return True
        if f"/{word}/" in cleaned or cleaned.endswith((f"/{word}", f"/{name}")):
            return True
    return False


def skipped(root: Path, changed: list[str]) -> set[str]:
    """The test files a pull request changing `changed` may leave out.

    Empty when anything is unclear: then everything runs.
    """
    if not changed:
        return set()
    repo = _repo(root)
    run_all = repo.run_all_modules()
    by_path = {rel: module for module, rel in repo.modules.items()}
    modules: set[str] = set()
    test_files: set[str] = set()
    read: list[str] = []
    for path in changed:
        if path.startswith(READ_PATHS):
            read.append(path)
        elif not (root / path).is_file():
            return set()
        elif path.startswith(SOURCE):
            module = by_path.get(path) or _data_owner(path[len(SOURCE) :])
            if module is None or module in run_all:
                return set()
            modules.add(module)
        elif path in repo.tests and Path(path).name.startswith("test_"):
            test_files.add(path)
        else:
            return set()

    out = set()
    for rel in repo.tests:
        if not Path(rel).name.startswith("test_"):
            continue
        area = repo.area_of(rel)
        if area is None and not rel.startswith(REVIEW):
            continue  # the core
        direct, files, strings = repo.reach(rel)
        if area is not None:
            graded = set(AREAS[area][0]) | (direct - {"", "cli"})
        elif direct - {""}:
            graded = repo.closure(direct - {""})
        else:
            continue  # nothing says what this probe grades
        walks = repo.tests[rel][3]
        if files & test_files or (walks and (modules or test_files)):
            continue
        if graded & modules or any(_names_path(strings, p) for p in read):
            continue
        out.add(rel)
    return out

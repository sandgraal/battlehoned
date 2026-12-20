#!/usr/bin/env python3
"""PreToolUse(Bash): `git commit` only proceeds when `make lint` passes.

Runs `make lint` in the checkout the commit runs in: the hook's `cwd`,
followed through `cd <dir>`, `git -C <dir>`, `--work-tree`/`--git-dir`,
`GIT_WORK_TREE`/`GIT_DIR`, `$(…)` and `sh -c`, so that
`cd .claude/worktrees/x && git commit` is gated by that worktree's lint and not
by the session's. When the directory is uncertain (a subshell, `cd -`, a `cd`
that cannot be resolved or does not exist, a commit directory outside any
checkout, or a parse failure) the session's checkout is linted as well.
Skips silently when a checkout has no `node_modules` or `Makefile` (a setup
gap, not a code defect); CI still gates the PR. This gate is a convenience
ahead of CI, not a security boundary.

The command is fixed (`make lint`, argv form, no shell) so that nothing in
the environment or the hook payload can change what runs.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import (
    ShellParseError,
    checkout_root,
    command_position,
    deny,
    expand_vars,
    git_subcommand,
    inner_commands,
    parse_command,
    read_hook_input,
)

EVENT = "PreToolUse"
LINT_ARGV = ["make", "lint"]
_GIT_ENV = re.compile(r"^(GIT_DIR|GIT_WORK_TREE)=(.*)$")


def _join(cwd: str, target: str) -> str:
    return os.path.normpath(target if Path(target).is_absolute() else str(Path(cwd) / target))


def _git_dir_checkout(git_dir: str) -> str:
    return str(Path(git_dir).parent) if Path(git_dir).name == ".git" else git_dir


def _commit_location(
    seg: list[str], i: int, globals_: list[str], cwd: str, exported: list[tuple[str, str]]
) -> tuple[str, bool]:
    """(directory `git … commit` commits in, whether that could not be decided)."""
    here, uncertain = cwd, False
    work_tree: str | None = None
    git_dir: str | None = None
    settings: list[tuple[str, str]] = list(exported)
    for tok in seg[:i]:
        m = _GIT_ENV.match(tok)
        if m:
            settings.append(("--git-dir" if m.group(1) == "GIT_DIR" else "--work-tree", m.group(2)))
    k = 0
    while k < len(globals_):
        opt = globals_[k]
        if opt in ("-C", "--work-tree", "--git-dir") and k + 1 < len(globals_):
            settings.append((opt, globals_[k + 1]))
            k += 2
            continue
        if opt.startswith(("--work-tree=", "--git-dir=")):
            name, value = opt.split("=", 1)
            settings.append((name, value))
        k += 1
    for name, value in settings:
        target, resolved = expand_vars(value, here)
        if not resolved:
            uncertain = True
            continue
        path = _join(here, target)
        if name == "-C":
            here = path
        elif name == "--work-tree":
            work_tree = path
        else:
            git_dir = path
    if work_tree:
        return work_tree, uncertain
    if git_dir:
        return _git_dir_checkout(git_dir), uncertain
    return here, uncertain


def _commit_dirs(command: str, cwd: str, depth: int = 0) -> tuple[list[str], bool]:
    """(directories in which `command` runs `git commit`, whether any is uncertain)."""
    try:
        parsed = parse_command(command)
    except ShellParseError:
        return ([cwd], True) if "commit" in command else ([], False)
    dirs: list[str] = []
    exported: list[tuple[str, str]] = []  # GIT_DIR / GIT_WORK_TREE set for later commands
    uncertain = parsed.has_subshell
    for seg, refs in zip(parsed.segments, parsed.segment_substitutions):
        if command_position(seg, "git") is None:
            for tok in seg:
                m = _GIT_ENV.match(tok)
                if m:
                    name = "--git-dir" if m.group(1) == "GIT_DIR" else "--work-tree"
                    exported.append((name, m.group(2)))
        nested = [parsed.substitutions[k] for k in dict.fromkeys(refs)] + inner_commands(seg)
        for text in nested if depth < 3 else []:
            more, unsure = _commit_dirs(text, cwd, depth + 1)
            dirs.extend(more)
            uncertain = uncertain or unsure
        if command_position(seg, "pushd") is not None or command_position(seg, "popd") is not None:
            uncertain = True
            continue
        i = command_position(seg, "cd")
        if i is not None:
            rest = [a for a in seg[i + 1 :] if not a.startswith("-")]
            target, resolved = expand_vars(rest[0], cwd) if rest else (str(Path.home()), True)
            new = _join(cwd, target)
            if "-" in seg[i + 1 :] or not resolved or not Path(new).is_dir():
                uncertain = True
            else:
                cwd = new
            continue
        i = command_position(seg, "git")
        if i is None:
            continue
        sub, globals_, _args = git_subcommand(seg[i + 1 :])
        if sub != "commit":
            continue
        where, unsure = _commit_location(seg, i, globals_, cwd, exported)
        dirs.append(where)
        uncertain = uncertain or unsure
    return dirs, uncertain


def _lint(root: Path) -> None:
    try:
        result = subprocess.run(
            LINT_ARGV,
            cwd=str(root),
            capture_output=True,
            text=True,
            timeout=220,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired):
        deny(
            EVENT, "make lint could not run or timed out; run it yourself and fix what it reports."
        )
        return
    if result.returncode != 0:
        tail = "\n".join((result.stdout + result.stderr).splitlines()[-40:])
        deny(
            EVENT,
            f"make lint failed in {root}; fix these before committing (never --no-verify):\n{tail}",
        )


def main() -> None:
    data = read_hook_input()
    if data is None or data.get("tool_name") != "Bash":
        return
    tool_input = data.get("tool_input")
    command = str(tool_input.get("command", "")) if isinstance(tool_input, dict) else ""
    if not command:
        return
    session = str(data.get("cwd") or Path.cwd())
    try:
        dirs, uncertain = _commit_dirs(command, session)
    except Exception:  # RecursionError on absurd nesting: lint where the session is
        dirs, uncertain = ([session], True) if "commit" in command else ([], False)
    if not dirs:
        return
    roots: list[Path] = []
    for directory in dirs:
        root = checkout_root(Path(directory).resolve())
        if root is None:
            uncertain = True
        elif root not in roots:
            roots.append(root)
    if uncertain:
        root = checkout_root(Path(session).resolve())
        if root is not None and root not in roots:
            roots.append(root)
    for root in roots:
        if (root / "node_modules").exists() and (root / "Makefile").exists():
            _lint(root)


if __name__ == "__main__":
    main()

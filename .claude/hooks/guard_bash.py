#!/usr/bin/env python3
"""PreToolUse(Bash): the hard stops the permission allowlist cannot express.

Blocks, with an explanation the agent can act on:
  * `git commit --no-verify` in any spelling (`-n`, `-nm`, `--no-veri…`);
    `git -c core.hooksPath=…` (hook bypass)
  * force-push in any spelling (`--force`, `-f`, `-fu`, `+refspec`, `--mirror`);
    `--force-with-lease` is allowed
  * any push whose destination is main (`main`, `HEAD:main`, `x:main`,
    `refs/heads/main`, `--all`), deleting main, refspecs containing variables
  * `gh pr merge --admin`; `gh api` with a mutating method (`-X PUT`, `-XPUT`,
    `--method=DELETE`) or a GraphQL mutation other than the two review-thread ones
  * recursive+force `rm`, `find -delete`, `git clean -x` outside scratch dirs
  * shell writes touching harness files, ADRs, the backlog, LICENSE, or merged
    migrations: redirects (`>`, `>>`, `>|`, `<>`, `&>`, `>&`), `tee`,
    `sed -i`/`--in-place`, `cp`/`mv`/`install`/`ln`/`rsync` destinations
    (including directories), `dd of=`, `patch`, `git checkout`/`git restore`
    pathspecs — through `bash -c`, `eval`, `$(…)`, backticks, `cd`,
    `$CLAUDE_PROJECT_DIR`/`$PWD`, symlinks, and case changes. Edits go through
    Edit/Write, where the path guard applies.
  * deletes and moves (`rm`, `git rm`, `git mv`, `mv` sources) of harness
    files by **subagents**; the conductor (no `agent_type`) may remove or
    rename harness files because deletion has no Edit/Write equivalent.
    LICENSE and merged migrations are never removed by anyone.

Parsing (`_common.parse_command`) is quote-aware and refuses what it cannot
model exactly. Substitutions, including those in unquoted heredoc bodies, are
inspected as commands of their own where they run. A `cd` may fail, be skipped
by `&&`/`||`, or run in a subshell, so every path is checked from every
directory the command has visited; `cd -`, `pushd` and `popd` are refused.

Fail-closed: an untokenisable or unmodelled command, an unparseable payload, an
unresolvable variable in a path, a script for `bash -c`/`eval` built at run
time, a command too large or too nested to inspect, or an internal error denies
the call. Known gaps, documented in docs/AGENT_WORKFLOW.md: writes done from
inside `python -c`, a heredoc-fed interpreter, or an editor cannot be inspected
here.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from _common import (
    command_position,
    deny,
    expand_vars,
    git_subcommand,
    has_expansion,
    has_substitution,
    inner_commands,
    is_scratch_path,
    long_flag_present,
    parse_command,
    read_hook_input,
    relative_to_checkout,
    shell_delete_denial,
    shell_write_denial,
    short_flag_present,
    strip_expansions,
    target_candidates,
)

EVENT = "PreToolUse"
_ALLOWED_MUTATIONS = ("addPullRequestReviewThreadReply", "resolveReviewThread")
# Recursive inspections per hook call; well under the hook timeout.
MAX_INSPECTIONS = 400
# Distinct directories one command may run in before it is too branchy to check.
MAX_DIRECTORIES = 32
_BUDGET = {"inspections": 0}
# Any expansion in a `bash -c` or `eval` script means the script is built at run time.
_RUNTIME_SCRIPT = re.compile(r"\$[A-Za-z_{(]")
# Options whose value is free text; an expansion there cannot change the command.
_GIT_TEXT_OPTS = {"-m", "--message", "-F", "--file", "-C"}
_GH_TEXT_OPTS = {
    "-f",
    "-F",
    "--field",
    "--raw-field",
    "--jq",
    "-q",
    "--template",
    "-t",
    "--title",
    "-b",
    "--body",
    "--body-file",
    "--input",
    "--subject",
}


def _runtime_args(args: list[str], text_opts: set[str]) -> list[str]:
    """Arguments built from an expansion or substitution, other than free-text option values.

    Such an argument can expand to anything, including nothing, so a flag like
    `--no-verify` or a subcommand hidden behind `$@` would pass unseen.
    """
    found: list[str] = []
    skip_value = False
    for arg in args:
        if skip_value:
            skip_value = False
            continue
        name = arg.split("=", 1)[0]
        if name in text_opts:
            skip_value = "=" not in arg
            continue
        if arg.startswith("-") and not arg.startswith("--") and arg[-1:] in "mF" and len(arg) > 2:
            skip_value = True  # a short cluster such as -am or -sF takes the next value
            continue
        if has_expansion(arg):
            found.append(arg)
    return found


def _refspec_dst(spec: str) -> tuple[str, bool]:
    """Destination ref of a push refspec and whether it carries a leading '+' (force)."""
    force = spec.startswith("+")
    spec = spec.lstrip("+")
    dst = spec.split(":", 1)[1] if ":" in spec else spec
    dst = dst.removeprefix("refs/heads/")
    return dst, force


def _check_git(seg: list[str]) -> str | None:
    i = command_position(seg, "git")
    if i is None:
        return None
    head = seg[i + 1 :]
    sub, globals_, args = git_subcommand(head)
    if any(strip_expansions(g).lower().startswith("core.hookspath") for g in globals_):
        return "git -c core.hooksPath=… disables the commit hooks. Fix the failure instead."
    if sub == "commit" and (
        long_flag_present(args, "--no-verify", 6) or short_flag_present(args, "n")
    ):
        return "--no-verify bypasses the lint gate and gitleaks. Fix the failure instead."
    if sub == "push":
        if (
            long_flag_present(args, "--force", 7) and "--force-with-lease" not in args
        ) or short_flag_present(args, "f"):
            return (
                "bare force-push; use --force-with-lease (and only over commits you have fetched)."
            )
        if "--mirror" in args or "--all" in args:
            return (
                "git push --all/--mirror can publish main; push the one branch you are working on."
            )
        positional = [a for a in args if not a.startswith("-")]
        if ("--delete" in args or short_flag_present(args, "d")) and "main" in positional:
            return "refusing to delete main."
        for spec in positional:
            if "$" in spec:
                return "variables in a push refspec cannot be checked; use literal refspecs."
            dst, force = _refspec_dst(spec)
            if force:
                return "'+refspec' is a force-push; use --force-with-lease."
            if dst == "main":
                return (
                    "refusing to delete main."
                    if spec.startswith(":")
                    else "direct push to main; open a PR."
                )
    if sub == "branch" and ("-D" in args or "-d" in args) and "main" in args:
        return "refusing to delete main."
    if sub == "clean" and (short_flag_present(args, "x") or short_flag_present(args, "X")):
        return "git clean -x removes ignored files such as .env; clean build dirs by name instead."
    dynamic = _runtime_args(head[: len(head) - len(args)], {"-C"})
    if sub in ("commit", "push", "branch", "clean"):
        dynamic += _runtime_args(args, _GIT_TEXT_OPTS)
    if dynamic:
        return (
            f"git argument {dynamic[0]!r} is built at run time and cannot be checked; "
            "write it literally."
        )
    return None


def _check_gh(seg: list[str]) -> str | None:
    i = command_position(seg, "gh")
    if i is None:
        return None
    args = seg[i + 1 :]
    if any(has_expansion(a) for a in args[:2]):
        return "gh subcommand is built at run time and cannot be checked; write it literally."
    if args[:2] == ["pr", "merge"] and "--admin" in args:
        return "--admin bypasses branch protection; satisfy the required checks and threads."
    if args[:1] == ["api"]:
        joined = " ".join(args)
        is_mutation = "graphql" in args and "mutation" in joined.lower()
        if is_mutation and not any(m in joined for m in _ALLOWED_MUTATIONS):
            return (
                "GraphQL mutations change repo state without a prompt; only the "
                "review-thread reply/resolve mutations pr-shepherd issues are allowed."
            )
        method = ""
        for j, a in enumerate(args):
            if a in ("-X", "--method") and j + 1 < len(args):
                method = args[j + 1]
            elif a.startswith("-X") and len(a) > 2:
                method = a[2:]
            elif a.startswith("--method="):
                method = a.split("=", 1)[1]
        if method.upper() in ("PUT", "PATCH", "DELETE"):
            return (
                "gh api with a mutating method changes repo state; "
                "repo settings go through scripts/bootstrap-github.sh, run by the conductor."
            )
        has_body = any(a.startswith(("-f", "-F")) or a == "--input" for a in args)
        if "repos/" in joined and "graphql" not in args and has_body:
            return "gh api POST against a repo endpoint is reserved for the bootstrap script."
    if args[:2] == ["pr", "merge"] or args[:1] == ["api"]:
        dynamic = _runtime_args(args, _GH_TEXT_OPTS)
        if dynamic:
            return (
                f"gh argument {dynamic[0]!r} is built at run time and cannot be checked; "
                "write it literally."
            )
    return None


def _check_cd(seg: list[str]) -> str | None:
    if command_position(seg, "pushd") is not None or command_position(seg, "popd") is not None:
        return "pushd/popd move between directories the guard cannot follow; use cd <literal>."
    i = command_position(seg, "cd")
    if i is not None and "-" in seg[i + 1 :]:
        return "`cd -` returns to a directory the guard cannot follow; use cd <literal path>."
    return None


def _check_destructive(seg: list[str], cwd: str) -> str | None:
    i = command_position(seg, "rm")
    if i is not None:
        args = seg[i + 1 :]
        recursive = (
            "--recursive" in args or short_flag_present(args, "r") or short_flag_present(args, "R")
        )
        force = "--force" in args or short_flag_present(args, "f")
        targets = [a for a in args if not a.startswith("-")]
        if recursive and force:
            for t in targets:
                expanded, ok = expand_vars(t, cwd)
                if not ok or not is_scratch_path(expanded, cwd):
                    return (
                        f"recursive+force rm of {t!r} outside build/scratch dirs; "
                        "use git worktree remove / git clean, or ask."
                    )
    i = command_position(seg, "find")
    if i is not None and "-delete" in seg[i + 1 :]:
        roots = [a for a in seg[i + 1 :] if not a.startswith("-")] or ["."]
        for r in roots:
            expanded, ok = expand_vars(r, cwd)
            if not ok or not is_scratch_path(expanded, cwd):
                return "find -delete outside scratch dirs; delete by explicit path instead."
    return None


def _dest_targets(srcs: list[str], dst: str, cwd: str) -> list[str]:
    """For copy-like tools: the destination, plus dest/basename(src) when dest is a directory."""
    expanded, _ = expand_vars(dst, cwd)
    path = Path(expanded) if Path(expanded).is_absolute() else Path(cwd) / expanded
    if dst.endswith("/") or path.is_dir():
        return [dst, *(f"{dst.rstrip('/')}/{Path(s).name}" for s in srcs)]
    return [dst]


def _write_targets(seg: list[str], cwd: str) -> list[str]:
    """Paths a segment writes, deletes, or moves."""
    targets: list[str] = []
    for j, tok in enumerate(seg):
        if tok in (">", ">>") and j + 1 < len(seg):
            targets.append(seg[j + 1])
    for tool in ("tee", "sed", "truncate", "patch"):
        i = command_position(seg, tool)
        if i is None:
            continue
        args = seg[i + 1 :]
        if tool == "sed" and not any(a.startswith("-i") or a == "--in-place" for a in args):
            continue
        positional = [a for a in args if not a.startswith("-")]
        if tool == "sed" and positional:
            positional = positional[1:]  # first positional is the script
        if tool == "patch":
            positional += [a[2:] for a in args if a.startswith("-i") and len(a) > 2]
        targets.extend(positional)
    for tool in ("cp", "mv", "install", "ln", "rsync"):
        i = command_position(seg, tool)
        if i is None:
            continue
        positional = [a for a in seg[i + 1 :] if not a.startswith("-")]
        if len(positional) >= 2:
            targets.extend(_dest_targets(positional[:-1], positional[-1], cwd))
        elif positional:
            targets.extend(positional)
    i = command_position(seg, "dd")
    if i is not None:
        targets.extend(a[3:] for a in seg[i + 1 :] if a.startswith("of="))
    i = command_position(seg, "git")
    if i is not None:
        sub, _g, args = git_subcommand(seg[i + 1 :])
        positional = [a for a in args if not a.startswith("-")]
        if sub == "restore":
            targets.extend(positional)
        elif sub == "checkout":
            if "--" in args:
                targets.extend(args[args.index("--") + 1 :])
            elif "-b" in args or "-B" in args or "--detach" in args:
                pass
            else:
                # Without `--` git decides ref-vs-path itself; a branch name will
                # never match a protected path, so treat every positional as a path.
                targets.extend(positional)
    return targets


def _delete_targets(seg: list[str]) -> list[str]:
    """Paths a segment deletes or moves away (`rm`, `git rm`, `git mv`, `mv` sources)."""
    targets: list[str] = []
    i = command_position(seg, "rm")
    if i is not None:
        targets.extend(a for a in seg[i + 1 :] if not a.startswith("-"))
    i = command_position(seg, "mv")
    if i is not None:
        positional = [a for a in seg[i + 1 :] if not a.startswith("-")]
        if len(positional) >= 2:
            targets.extend(positional[:-1])
    i = command_position(seg, "git")
    if i is not None:
        sub, _g, args = git_subcommand(seg[i + 1 :])
        positional = [a for a in args if not a.startswith("-")]
        if sub == "rm":
            targets.extend(positional)
        elif sub == "mv" and len(positional) >= 2:
            targets.extend(positional[:-1])
    return targets


def _cd_target(seg: list[str], cwd: str) -> str | None:
    i = command_position(seg, "cd")
    if i is None:
        return None
    rest = [a for a in seg[i + 1 :] if not a.startswith("-")]
    target = rest[0] if rest else str(Path.home())
    expanded, ok = expand_vars(target, cwd)
    if not ok:
        deny(EVENT, f"cannot resolve the variable in `cd {target}`; use a literal path.")
    return os.path.normpath(expanded if Path(expanded).is_absolute() else str(Path(cwd) / expanded))


def _resolve_target(target: str, cwd: str, verb: str) -> tuple[Path | None, str]:
    expanded, resolved = expand_vars(target, cwd)
    if not resolved:
        deny(
            EVENT,
            f"cannot resolve the variable in {verb} target {target!r}; use a literal path.",
        )
    return relative_to_checkout(expanded, cwd)


def _candidates(target: str, where: str) -> list[str]:
    """The target plus its brace alternatives and the existing files its globs match."""
    paths = target_candidates(target, where)
    if paths is None:
        deny(
            EVENT,
            f"cannot expand {target!r} safely (a brace range or too many alternatives); "
            "use literal paths.",
        )
        return []
    return paths


def _check_paths(seg: list[str], where: str, agent_type: str | None) -> None:
    reason = _check_destructive(seg, where)
    if reason:
        deny(EVENT, reason)
    for target in _write_targets(seg, where):
        for path in _candidates(target, where):
            if path.startswith("/dev/"):
                continue
            root, rel = _resolve_target(path, where, "write")
            reason = shell_write_denial(rel, root)
            if reason:
                deny(EVENT, reason)
    for target in _delete_targets(seg):
        for path in _candidates(target, where):
            root, rel = _resolve_target(path, where, "delete")
            reason = shell_delete_denial(rel, root, agent_type)
            if reason:
                deny(EVENT, reason)


def _inspect(command: str, cwds: list[str], agent_type: str | None, depth: int = 0) -> None:
    """Deny `command` if any part of it is forbidden. `cwds`: every directory it may run in."""
    if depth > 3:
        deny(EVENT, "command nests shells too deeply to inspect; flatten it.")
    _BUDGET["inspections"] += 1
    if _BUDGET["inspections"] > MAX_INSPECTIONS:
        deny(EVENT, "command holds too many substitutions to inspect in time; split it.")
    try:
        parsed = parse_command(command)
    except ValueError as exc:  # ShellParseError
        deny(EVENT, str(exc))
        return
    seen = list(cwds)
    inspected: set[int] = set()
    for seg, refs in zip(parsed.segments, parsed.segment_substitutions):
        # `$(…)`, backticks and unquoted heredoc bodies run as part of this command.
        for k in dict.fromkeys(refs):
            inspected.add(k)
            _inspect(parsed.substitutions[k], seen, agent_type, depth + 1)
        for inner in inner_commands(seg):
            if has_substitution(inner) or _RUNTIME_SCRIPT.search(inner):
                deny(
                    EVENT,
                    "the script passed to bash -c/eval is built at run time and cannot be "
                    "inspected; write the commands out literally.",
                )
            _inspect(inner, seen, agent_type, depth + 1)
        for reason in (_check_git(seg), _check_gh(seg), _check_cd(seg)):
            if reason:
                deny(EVENT, reason)
        # A `cd` may have failed, been skipped by `&&`/`||`, or run in a subshell:
        # check every path from every directory this command has visited.
        for where in dict.fromkeys(seen):
            _check_paths(seg, where, agent_type)
        # A relative `cd` may start from any directory visited so far.
        for where in list(dict.fromkeys(seen)):
            new_cwd = _cd_target(seg, where)
            if new_cwd and new_cwd not in seen:
                seen.append(new_cwd)
        if len(seen) > MAX_DIRECTORIES:
            deny(EVENT, "command changes directory too many ways to inspect in time; split it.")
    for k, text in enumerate(parsed.substitutions):
        if k not in inspected:  # defensive: every substitution belongs to a segment
            _inspect(text, seen, agent_type, depth + 1)


def main() -> None:
    data = read_hook_input()
    if data is None:
        deny(EVENT, "unparseable hook payload; refusing to guess.")
        return
    if data.get("tool_name") != "Bash":
        return
    tool_input = data.get("tool_input")
    command = str(tool_input.get("command", "")) if isinstance(tool_input, dict) else ""
    if not command:
        return
    cwd = str(data.get("cwd") or Path.cwd())
    agent_type = data.get("agent_type") or None
    _inspect(command, [cwd], str(agent_type) if agent_type else None)


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:
        deny(EVENT, f"guard_bash.py failed internally ({type(exc).__name__}: {exc}); refusing.")

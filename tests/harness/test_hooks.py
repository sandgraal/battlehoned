"""Executable specification for the Claude Code hooks in `.claude/hooks/`.

Each hook is run as a subprocess with a JSON payload on stdin, exactly as
Claude Code runs it. These tests must pass under Python 3.9 as well as 3.12
(`make hooks-test`), because hooks execute on the system interpreter.

Every bypass a reviewer found is a case here, paired with the positive
control that shows the guard still allows ordinary work.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
HOOKS = REPO / ".claude" / "hooks"


def run_hook(
    name: str, payload, env: dict | None = None, raw: str | None = None
) -> subprocess.CompletedProcess:
    merged_env = dict(os.environ)
    merged_env.setdefault("CLAUDE_PROJECT_DIR", str(REPO))
    merged_env.update(env or {})
    return subprocess.run(
        [sys.executable, str(HOOKS / name)],
        input=raw if raw is not None else json.dumps(payload),
        capture_output=True,
        text=True,
        timeout=120,
        env=merged_env,
        check=False,
    )


def bash(command: str, cwd: str | None = None, agent: str | None = None) -> dict:
    payload = {"tool_name": "Bash", "tool_input": {"command": command}, "cwd": cwd or str(REPO)}
    if agent:
        payload["agent_type"] = agent
    return payload


def edit(path: str, cwd: str | None = None, agent: str | None = None) -> dict:
    payload = {"tool_name": "Edit", "tool_input": {"file_path": path}, "cwd": cwd or str(REPO)}
    if agent:
        payload["agent_type"] = agent
    return payload


def reason_of(result: subprocess.CompletedProcess) -> str:
    return json.loads(result.stdout.strip().splitlines()[-1])["hookSpecificOutput"][
        "permissionDecisionReason"
    ]


def assert_blocked(result: subprocess.CompletedProcess, needle: str) -> None:
    assert result.returncode == 2, f"expected block, got rc={result.returncode}: {result.stderr}"
    decision = json.loads(result.stdout.strip().splitlines()[-1])["hookSpecificOutput"]
    assert decision["permissionDecision"] == "deny"
    assert needle in decision["permissionDecisionReason"], decision["permissionDecisionReason"]


def assert_allowed(result: subprocess.CompletedProcess) -> None:
    assert result.returncode == 0, f"expected allow, got rc={result.returncode}: {result.stderr}"


def scratch_checkout(tmp_path: Path) -> Path:
    """A checkout outside the project: .git, harness dirs, docs."""
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / ".claude" / "agents").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "apps").mkdir()
    (repo / "AGENTS.md").write_text("x\n")
    (repo / "docs" / "BACKLOG.md").write_text("x\n")
    (repo / ".claude" / "settings.json").write_text("{}\n")
    return repo


# ─── guard_bash: git and gh ──────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("command", "needle"),
    [
        ("git commit -m 'x' --no-verify", "--no-verify"),
        ("git commit -n -m 'x'", "--no-verify"),
        ("git commit -nm x", "--no-verify"),
        ("git commit --no-veri -m x", "--no-verify"),
        ("git -c a=b commit --no-verify -m x", "--no-verify"),
        ("git -c core.hooksPath=/dev/null commit -m x", "hooksPath"),
        ("git push --force origin m1/02-gse3-codec", "force-push"),
        ("git push -f", "force-push"),
        ("git push -fu origin x", "force-push"),
        ("git push origin +main", "force-push"),
        ("git push origin +HEAD:main", "force-push"),
        ("git push --mirror origin", "--all/--mirror"),
        ("git push --all origin", "--all/--mirror"),
        ("git push origin main", "push to main"),
        ("git push origin HEAD:main", "push to main"),
        ("git push origin main:main", "push to main"),
        ("git push origin m1/02-x:main", "push to main"),
        ("git push origin refs/heads/main:refs/heads/main", "push to main"),
        ("git -c user.name=x push origin main", "push to main"),
        ("git -C . push origin main", "push to main"),
        ("timeout 30 git push origin main", "push to main"),
        ("nohup git push origin main", "push to main"),
        ("sh -c 'git push origin main'", "push to main"),
        ("bash -lc 'git push origin main'", "push to main"),
        ("eval git push origin main", "push to main"),
        ("b=main; git push origin $b", "variables in a push refspec"),
        # Newline-separated commands are separate commands; a leading `export`
        # line must not hide what follows (the shepherd bypass, 2026-09-13).
        (
            'export PATH="$HOME/.local/bin:$PATH"\ngh api -X DELETE repos/sandgraal/GSE-Architect/git/refs/heads/x\necho "exit: $?"',
            "bootstrap",
        ),
        ("git add -A\ngit commit --no-verify -m x", "--no-verify"),
        ("cd docs\ngit push origin main", "push to main"),
        ("true &&\ngit push -f origin x", "force-push"),
        ("git push origin --delete main", "delete main"),
        ("git push origin :main", "delete main"),
        ("git branch -D main", "delete main"),
        ("git clean -fdx", "git clean -x"),
        ("gh pr merge 12 --squash --admin", "--admin"),
        ("gh api -X PUT repos/sandgraal/GSE-Architect/rulesets/1 --input x.json", "bootstrap"),
        ("gh api -XPUT repos/sandgraal/GSE-Architect/vulnerability-alerts", "bootstrap"),
        ("gh api --method=DELETE repos/sandgraal/GSE-Architect/rulesets/1", "bootstrap"),
        (
            "gh api --method PATCH repos/sandgraal/GSE-Architect -f allow_squash_merge=true",
            "bootstrap",
        ),
        (
            "gh api graphql -f query='mutation{deleteRepositoryRuleset(input:{repositoryRulesetId:\"x\"}){clientMutationId}}'",
            "GraphQL mutations",
        ),
    ],
)
def test_guard_bash_blocks_git_and_gh(command: str, needle: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command)), needle)


@pytest.mark.parametrize(
    "command",
    [
        "git push --force-with-lease origin m1/02-gse3-codec",
        "git push -u origin m1/02-gse3-codec",
        "git push origin HEAD:m1/02-gse3-codec",
        "git -C . push origin m1/02-gse3-codec",
        "git commit -m 'feat(core): mention --no-verify in prose (M1-02)'",
        "git commit -F - <<'EOF'\nfeat: it's fine\n\nBody mentions --no-verify in prose.\nEOF",
        "git commit -am 'x'",
        "git commit -m 'feat: first line\n\nsecond paragraph mentions --no-verify in prose'",
        'export PATH="$HOME/.local/bin:$PATH"\ngh pr view 2 --json number\ngit status',
        "git clean -fd",
        "gh pr merge 12 --squash --delete-branch",
        "gh api graphql -f query='{viewer{login}}'",
        "gh api graphql -f query='mutation($t:ID!){resolveReviewThread(input:{threadId:$t}){thread{id}}}' -f t=x",
        "gh api graphql -f query='mutation($t:ID!,$b:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$t,body:$b}){comment{id}}}'",
        "gh api repos/sandgraal/GSE-Architect/pulls/1/comments",
        "make lint && make test",
        "grep -rn 'rm -rf' docs",
        "ls .claude/hooks",
    ],
)
def test_guard_bash_allows_ordinary_git_and_gh(command: str) -> None:
    assert_allowed(run_hook("guard_bash.py", bash(command)))


# ─── guard_bash: destructive and shell writes ────────────────────────────────


@pytest.mark.parametrize(
    ("command", "needle"),
    [
        ("rm -rf packages/gse-core/src", "recursive+force"),
        ("cd apps && rm -r -f ../docs", "recursive+force"),
        ("sudo rm --recursive --force /Volumes/x", "recursive+force"),
        ("rm -rf node_modules/../apps", "recursive+force"),
        ("rm -rf packages/gse-core/src/coverage_models", "recursive+force"),
        ("find packages -name '*.ts' -delete", "find -delete"),
        ("echo x > .claude/settings.json", "shell write"),
        ("echo x >| AGENTS.md", "shell write"),
        ("echo x > agents.md", "shell write"),
        ("cat foo >> AGENTS.md", "shell write"),
        ("printf 'a' | tee docs/DECISIONS.md", "shell write"),
        ("timeout 5 tee .claude/settings.json", "shell write"),
        ("sed -i '' 's/a/b/' CLAUDE.md", "shell write"),
        ("sed --in-place 's/a/b/' AGENTS.md", "shell write"),
        ("cp /tmp/x .claude/agents/implementer.md", "shell write"),
        ("cp /tmp/BACKLOG.md docs/", "shell write"),
        ("cp x .claude", "shell write"),
        ("git checkout origin/evil -- .claude/hooks/guard_bash.py", "shell write"),
        ("git checkout --theirs docs/BACKLOG.md", "shell write"),
        ("git restore --source=HEAD~2 .claude/settings.json", "shell write"),
        ("dd if=/dev/zero of=AGENTS.md", "shell write"),
        ("ln -sf /tmp/x .claude/settings.json", "shell write"),
        ("rsync /tmp/x/ .claude/", "shell write"),
        ("patch AGENTS.md < /tmp/p", "shell write"),
        ("echo x > $PWD/AGENTS.md", "shell write"),
        ('echo x > "$CLAUDE_PROJECT_DIR"/.claude/settings.json', "shell write"),
        ("echo x > $UNKNOWN_VAR/AGENTS.md", "cannot resolve"),
        ("bash -c 'echo x > .claude/settings.json'", "shell write"),
        ("cd docs && echo x > BACKLOG.md", "shell write"),
        ("cd docs\necho x > BACKLOG.md", "shell write"),
        ("export X=1\necho x > .claude/settings.json", "shell write"),
        ("cd .claude/agents && cat > implementer.md <<'EOF'\nx\nEOF", "shell write"),
        ("cat > AGENTS.md <<'EOF'\nIt's a file\nEOF", "shell write"),
        ("echo x > LICENSE", "fixed"),
        ('echo "unbalanced > AGENTS.md', "tokenised"),
        # Comments: only an unquoted `#` at the start of a word begins one.
        ("echo x#; echo y > AGENTS.md", "shell write"),
        ("curl -s https://x.test/p#frag; echo y > .claude/settings.json", "shell write"),
        # A heredoc that never ends would hide the rest of the command.
        ("cat > docs/a.json <<'EOF'\n{}\necho y > AGENTS.md", "never terminated"),
        # Command substitutions are inspected as commands of their own, in the
        # directory where they run; so are those in an unquoted heredoc body.
        ('echo "$(echo y > AGENTS.md)"', "shell write"),
        ("echo `echo y > .claude/settings.json`", "shell write"),
        ('cd docs && echo "$(echo y > BACKLOG.md)"', "shell write"),
        ("cat <<EOF\n$(echo y > AGENTS.md)\nEOF", "shell write"),
        (
            "git commit -m \"$(cat <<'EOF'\nfix: it's (fine)\nEOF\n)\" && echo y > AGENTS.md",
            "shell write",
        ),
        ('echo y > "$(echo AGENTS.md)"', "cannot resolve"),
        ('echo "$(echo y > docs/notes.md"', "never closed"),
        ("echo `echo y", "never closed"),
    ],
)
def test_guard_bash_blocks_destructive_and_shell_writes(command: str, needle: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command)), needle)


@pytest.mark.parametrize(
    "command",
    [
        "rm -rf node_modules .turbo apps/web/.next",
        "rm -rf apps/web/out",
        "rm -rf /tmp/scratch",
        "rm -rf packages/gse-core/coverage",
        "find .pytest_cache -delete",
        "echo x > /dev/null",
        "echo x > packages/gse-core/src/new.ts",
        "sed -i '' 's/a/b/' packages/gse-core/src/index.ts",
        "cp /tmp/x packages/gse-core/tests/",
        "mv apps/web/a.ts apps/web/b.ts",
        "rm packages/gse-core/tests/review/old_probe.test.ts",
        "git checkout -b m1/02-x origin/main",
        "git checkout --detach origin/m1/02-x",
        "git restore packages/gse-core/src/index.ts",
        "cd apps && echo x > new.ts",
        "cat > docs/notes.md <<'EOF'\nIt's a file with an apostrophe\nEOF",
        'echo "it\'s fine" > docs/notes.md',
        # Deleting or renaming harness files has no Edit/Write equivalent, so the
        # conductor (no agent_type) may do it from the shell.
        "rm .claude/hooks/obsolete.py",
        "git rm -r .claude/skills/obsolete",
        "git mv .claude/rules/old.md .claude/rules/new.md",
        "mv AGENTS.md AGENTS.old.md",
        # Quote-aware parsing: comments, substitutions and heredocs that are fine.
        'for u in https://docs.github.com/a#b; do echo "it\'s $u"; done',
        "echo ok  # a comment that mentions > AGENTS.md",
        "echo ${#HOME}",
        'echo "root-relative \\"/_next: $(grep -rho \'"/_next\' apps/web/out | head -1)\\""',
        "git commit -m \"$(cat <<'EOF'\nfeat: it's (fine) and ends here\nEOF\n)\"",
        "cat <<'EOF'\n$(echo y > AGENTS.md) is only text in a quoted heredoc\nEOF",
        "cat > docs/notes.md <<-EOF\n\tbody\n\tEOF",
        'grep -c x <<< "a <<EOF"',
        "echo $((1 << 2))",
        "tee docs/notes.md >/dev/null <<EOF\nconst s = `${x}`;\nEOF",
    ],
)
def test_guard_bash_allows_ordinary_writes(command: str) -> None:
    assert_allowed(run_hook("guard_bash.py", bash(command)))


@pytest.mark.parametrize(
    ("command", "needle"),
    [
        ("rm AGENTS.md", "conductor-only"),
        ("rm -f docs/BACKLOG.md", "conductor-only"),
        ("git rm -r .claude", "conductor-only"),
        ("git mv .claude/rules/a.md /tmp/a.md", "conductor-only"),
        ("mv AGENTS.md AGENTS.old.md", "conductor-only"),
        ("rm LICENSE", "fixed"),
    ],
)
def test_guard_bash_blocks_subagent_harness_deletes(command: str, needle: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command, agent="implementer")), needle)


def test_guard_bash_conductor_cannot_remove_license() -> None:
    assert_blocked(run_hook("guard_bash.py", bash("rm LICENSE")), "fixed")


def test_guard_bash_ignores_other_tools() -> None:
    assert_allowed(
        run_hook("guard_bash.py", {"tool_name": "Read", "tool_input": {"file_path": "x"}})
    )


def test_guard_bash_fails_closed_on_bad_payload() -> None:
    assert_blocked(run_hook("guard_bash.py", {}, raw="not json"), "unparseable")


def test_guard_bash_worktree_relative_paths(tmp_path: Path) -> None:
    """A write inside a worktree is judged by its path inside that worktree."""
    main = scratch_checkout(tmp_path)
    wt = main / ".claude" / "worktrees" / "job"
    (wt / "apps").mkdir(parents=True)
    (wt / ".git").write_text("gitdir: elsewhere\n")
    env = {"CLAUDE_PROJECT_DIR": str(main)}
    assert_allowed(run_hook("guard_bash.py", bash("echo x > apps/new.ts", cwd=str(wt)), env=env))
    assert_blocked(
        run_hook("guard_bash.py", bash("echo x > AGENTS.md", cwd=str(wt)), env=env), "shell write"
    )


# ─── protect_paths ────────────────────────────────────────────────────────────


def test_protect_paths_license_is_read_only_for_everyone() -> None:
    assert_blocked(run_hook("protect_paths.py", edit(str(REPO / "LICENSE"))), "fixed")


def test_protect_paths_conductor_may_edit_harness() -> None:
    assert_allowed(run_hook("protect_paths.py", edit(str(REPO / ".claude" / "settings.json"))))
    assert_allowed(run_hook("protect_paths.py", edit(str(REPO / "docs" / "BACKLOG.md"))))


@pytest.mark.parametrize(
    "rel",
    [
        ".claude/settings.json",
        ".claude/agents/implementer.md",
        "AGENTS.md",
        "agents.md",
        "CLAUDE.md",
        "docs/DECISIONS.md",
        "docs/BACKLOG.md",
    ],
)
def test_protect_paths_subagents_cannot_edit_harness(rel: str) -> None:
    assert_blocked(
        run_hook("protect_paths.py", edit(str(REPO / rel), agent="implementer")), "conductor-only"
    )


def test_protect_paths_subagent_may_edit_source() -> None:
    assert_allowed(
        run_hook(
            "protect_paths.py",
            edit(str(REPO / "packages/gse-core/src/index.ts"), agent="implementer"),
        )
    )


def test_protect_paths_reviewer_confined_to_new_files_in_review_dir(tmp_path: Path) -> None:
    main = scratch_checkout(tmp_path)
    review = main / "packages" / "gse-core" / "tests" / "review"
    review.mkdir(parents=True)
    (review / "README.md").write_text("probes\n")
    env = {"CLAUDE_PROJECT_DIR": str(main)}
    assert_allowed(
        run_hook(
            "protect_paths.py",
            edit(str(review / "probe_m1_02.test.ts"), cwd=str(main), agent="code-reviewer"),
            env=env,
        )
    )
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit(str(review.parent / "schema.test.ts"), cwd=str(main), agent="code-reviewer"),
            env=env,
        ),
        "tests/review",
    )
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit(str(review / "README.md"), cwd=str(main), agent="code-reviewer"),
            env=env,
        ),
        "never edits an existing",
    )
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit("/tmp/elsewhere/tests/review/x.test.ts", agent="code-reviewer"),
            env={"CLAUDE_PROJECT_DIR": ""},
        ),
        "inside the checkout",
    )


def test_protect_paths_fails_closed() -> None:
    assert_blocked(run_hook("protect_paths.py", {}, raw="{bad"), "unparseable")
    assert_blocked(
        run_hook("protect_paths.py", {"tool_name": "Write", "tool_input": "x"}), "tool_input"
    )
    assert_blocked(
        run_hook("protect_paths.py", {"tool_name": "Write", "tool_input": {}}), "file path"
    )


def test_protect_paths_worktree_paths_resolve_inside_worktree(tmp_path: Path) -> None:
    main = scratch_checkout(tmp_path)
    wt = main / ".claude" / "worktrees" / "job"
    (wt / "apps").mkdir(parents=True)
    (wt / ".git").write_text("gitdir: elsewhere\n")
    env = {"CLAUDE_PROJECT_DIR": str(main)}
    assert_allowed(
        run_hook(
            "protect_paths.py",
            edit(str(wt / "apps" / "new.ts"), cwd=str(wt), agent="implementer"),
            env=env,
        )
    )
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit(str(wt / "AGENTS.md"), cwd=str(wt), agent="implementer"),
            env=env,
        ),
        "conductor-only",
    )


def test_protect_paths_symlink_and_nested_git_cannot_reroot(tmp_path: Path) -> None:
    main = scratch_checkout(tmp_path)
    (main / "link").symlink_to(main / ".claude")
    (main / "docs" / ".git").mkdir()  # a stray `git init docs`
    env = {"CLAUDE_PROJECT_DIR": str(main)}
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit(str(main / "link" / "settings.json"), cwd=str(main), agent="implementer"),
            env=env,
        ),
        "conductor-only",
    )
    assert_blocked(
        run_hook(
            "protect_paths.py",
            edit(str(main / "docs" / "DECISIONS.md"), cwd=str(main), agent="implementer"),
            env=env,
        ),
        "conductor-only",
    )
    assert_blocked(
        run_hook("guard_bash.py", bash("echo x > link/settings.json", cwd=str(main)), env=env),
        "shell write",
    )


# ─── precommit_gate ───────────────────────────────────────────────────────────


def _fake_checkout(tmp_path: Path, lint_recipe: str) -> Path:
    """A checkout with .git, node_modules and a Makefile whose `lint` target runs `lint_recipe`."""
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / "node_modules").mkdir()
    (repo / "Makefile").write_text(f"lint:\n\t@{lint_recipe}\n")
    return repo


def test_precommit_gate_ignores_non_commits(tmp_path: Path) -> None:
    repo = _fake_checkout(tmp_path, "exit 1")
    assert_allowed(run_hook("precommit_gate.py", bash("git status", cwd=str(repo))))


def test_precommit_gate_skips_when_environment_is_missing(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)  # no node_modules, no Makefile: setup gap, not a defect
    assert_allowed(run_hook("precommit_gate.py", bash("git commit -m x", cwd=str(repo))))


def test_precommit_gate_allows_commit_when_lint_passes(tmp_path: Path) -> None:
    repo = _fake_checkout(tmp_path, "echo ok")
    assert_allowed(run_hook("precommit_gate.py", bash("git commit -m x", cwd=str(repo))))


@pytest.mark.parametrize(
    "command",
    [
        "git add -A && git commit -m 'x'",
        "git -c user.name=x commit -m x",
        "git commit -F - <<'EOF'\nfeat: it's fine\nEOF",
    ],
)
def test_precommit_gate_blocks_commit_when_lint_fails(tmp_path: Path, command: str) -> None:
    repo = _fake_checkout(tmp_path, "echo 'E501 too long'; exit 1")
    result = run_hook("precommit_gate.py", bash(command, cwd=str(repo)))
    assert_blocked(result, "make lint failed")
    assert "E501" in reason_of(result)


def test_precommit_gate_lints_the_checkout_the_commit_runs_in(tmp_path: Path) -> None:
    good = _fake_checkout(tmp_path / "good", "echo ok")
    bad = _fake_checkout(tmp_path / "bad", "echo 'E501 in bad'; exit 1")
    gate = "precommit_gate.py"
    # The session sits in a passing checkout but commits in a failing one.
    for command in (f"cd {bad} && git commit -m x", f"git -C {bad} commit -m x"):
        assert_blocked(run_hook(gate, bash(command, cwd=str(good))), "make lint failed")
    # A failing session checkout does not block a commit made in a passing one.
    assert_allowed(run_hook(gate, bash(f"cd {good} && git commit -m x", cwd=str(bad))))


def test_precommit_gate_lints_where_the_commit_may_run(tmp_path: Path) -> None:
    good = _fake_checkout(tmp_path / "good", "echo ok")
    bad = _fake_checkout(tmp_path / "bad", "echo 'E501 in bad'; exit 1")
    empty = tmp_path / "empty"
    empty.mkdir()
    gate = "precommit_gate.py"
    # The commit runs in the failing checkout although the session sits in the passing one.
    for command in (
        f"cd {bad} && x=$(git commit -m x)",
        f"git --work-tree={bad} --git-dir={bad}/.git commit -m x",
        f"GIT_WORK_TREE={bad} git commit -m x",
        f"sh -c 'cd {bad} && git commit -m x'",
    ):
        assert_blocked(run_hook(gate, bash(command, cwd=str(good))), "make lint failed")
    # The directory is uncertain, so the (failing) session checkout is linted too.
    for command in (
        f"(cd {good}) && git commit -m x",
        f"cd {good}; cd -; git commit -m x",
        f"cd {good}/nope; git commit -m x",
        f"cd {empty} && git commit -m x",
    ):
        assert_blocked(run_hook(gate, bash(command, cwd=str(bad))), "make lint failed")
    # Exported git locations and `builtin cd` are followed.
    for command in (
        f"export GIT_WORK_TREE={bad}; git commit -m x",
        f"builtin cd {bad}; git commit -m x",
    ):
        assert_blocked(run_hook(gate, bash(command, cwd=str(good))), "make lint failed")
    # The usual commit shape from another worktree is gated only by that worktree.
    heredoc = f"cd {good} && git commit -m \"$(cat <<'EOF'\nfeat: x (y)\nEOF\n)\""
    assert_allowed(run_hook(gate, bash(heredoc, cwd=str(bad))))


# ─── guard_bash: parser bypasses from the PR #25 reviews ─────────────────────


@pytest.mark.parametrize(
    ("command", "needle"),
    [
        # Quoted or escaped punctuation, and line continuations, never split a command.
        ('git commit -m "subject\n\nbody" --no-verify', "--no-verify"),
        ('gh pr merge 25 --squash --body "a\nb" --admin', "--admin"),
        ('git commit -m ";" --no-verify', "--no-verify"),
        ("git push origin \\\nmain", "push to main"),
        ("rm -rf \\\n.claude", "recursive+force"),
        ("echo y > \\\nAGENTS.md", "shell write"),
        ("echo y | tee \\\nAGENTS.md", "shell write"),
        # A comment starts only at an unescaped word start, never inside ${…}.
        ("echo \\ #; echo y > AGENTS.md", "shell write"),
        ("echo \\;#; echo y > AGENTS.md", "shell write"),
        ("echo x\\\n#; echo y > AGENTS.md", "shell write"),
        ("echo ${x:- #}; echo y > AGENTS.md", "shell write"),
        # Fused operators.
        ("(true); rm -rf .claude", "recursive+force"),
        ("(true)&& git push origin main", "push to main"),
        # Heredocs: exact terminators, any delimiter; arithmetic `<<` is not a heredoc.
        ("cat <<EOF\n EOF\ncat <<X\nEOF\necho y > AGENTS.md\nX", "shell write"),
        ("cat <<EOF\nEOF \ncat <<X\nEOF\necho y > AGENTS.md\nX", "shell write"),
        ("cat <<EOF\n\tEOF\ncat <<X\nEOF\necho y > AGENTS.md\nX", "shell write"),
        ("cat <<1\ncat <<Z\n1\necho y > AGENTS.md\nZ", "shell write"),
        ("(( x = 1 << EOF ))\necho y > AGENTS.md\nEOF", "shell write"),
        ("echo $[ 1 << EOF ]\necho y > AGENTS.md\nEOF", "not inspected"),
        # Substitutions: backticks unescaped, `case` refused, placeholders unforgeable.
        ("echo `echo \\`echo y > AGENTS.md\\``", "shell write"),
        ("echo `echo \\\\'; echo y > AGENTS.md; #'`", "shell write"),
        ('echo "$(case x in x) echo hi;; esac; echo y > AGENTS.md)"', "not inspected"),
        ("echo '$__GSE_SUBST_0__'; cd docs; echo \"$(echo y > BACKLOG.md)\"", "shell write"),
        ("bash -c \"$(printf 'echo y > AGENTS.md')\"", "built at run time"),
        ('eval "$CMD"', "built at run time"),
        # Quote forms the guard does not model are refused.
        ("echo $'\\''; echo y > AGENTS.md; echo \\'", "not inspected"),
        ('echo "${x:-"\'"}"; echo y > AGENTS.md; #\'', "not inspected"),
        # A cd that may not take effect: paths are checked from every directory visited.
        ("cd nonexistent; echo y > AGENTS.md", "shell write"),
        ("false && cd apps; echo y > AGENTS.md", "shell write"),
        ("(cd /tmp); echo y > AGENTS.md", "shell write"),
        ("cd /tmp; rm -rf .claude", "recursive+force"),
        ("cd /tmp; cd -; echo y > AGENTS.md", "cd -"),
        ("pushd /tmp; echo y > AGENTS.md", "pushd"),
        # Every write redirect.
        ("echo y 1<>AGENTS.md", "shell write"),
        ("echo y >&AGENTS.md", "shell write"),
        ("echo y &>AGENTS.md", "shell write"),
    ],
)
def test_guard_bash_blocks_parser_bypasses(command: str, needle: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command, agent="implementer")), needle)


@pytest.mark.parametrize(
    ("command", "needle"),
    [
        # `$$` is the PID, never the start of `${`.
        ("echo $${; echo y > AGENTS.md; echo }", "shell write"),
        ("echo a$${b; rm -rf .claude; echo }", "recursive+force"),
        # zsh write redirects.
        ("echo y &>| AGENTS.md", "shell write"),
        ("echo y >! AGENTS.md", "shell write"),
        ("echo y >>! AGENTS.md", "shell write"),
        # A relative cd may start from any directory visited; `builtin cd` is a cd.
        (f"(cd apps); cd ..; echo y > {REPO.name}/AGENTS.md", "shell write"),
        ("builtin cd apps; echo y > ../AGENTS.md", "shell write"),
        # zsh qualifiers and parameter flags that run code.
        ("echo *(.e:'echo y > AGENTS.md':)", "not inspected"),
        ("echo *(e,'echo y > AGENTS.md',)", "not inspected"),
        ("x='$(echo y > AGENTS.md)'; echo ${(e)x}", "not inspected"),
        # Any expansion in an eval/-c script means it is built at run time.
        ("x='> AGENTS.md'; eval \"echo y $x\"", "built at run time"),
        # Glob and brace targets are expanded before the path check.
        ("rm -r .cla*", "conductor-only"),
        ("echo y | tee AGENTS.m?", "shell write"),
        ("echo y > AGENTS.m?", "shell write"),
        ("echo y | tee {AGENTS,x}.md", "shell write"),
        # Parameter modifiers and ~+ are never resolved.
        ("echo y > ${PWD:+AGENTS.md}", "cannot resolve"),
        ("echo y > ~+/AGENTS.md", "cannot resolve"),
        # $"…" locale strings are the plain double-quoted text to bash.
        ('echo y > $".claude/settings.json"', "shell write"),
        ('echo y | tee $".claude/settings.json"', "shell write"),
        ('mv $".claude/settings.json" /tmp/x', "conductor-only"),
        ('echo y > $".claude/x"', "shell write"),
        ('echo y > $"AGENTS.md"', "shell write"),
        # Special parameters and unset variables can expand to nothing.
        ("echo y > $@AGENTS.md", "cannot resolve"),
        ("echo y > $@.claude/settings.json", "cannot resolve"),
        ('echo y > "$@".claude/settings.json', "cannot resolve"),
        ("echo y > $*LICENSE", "cannot resolve"),
        ("echo y > $!.claude/settings.json", "cannot resolve"),
        ("mv $@AGENTS.md /tmp/x", "cannot resolve"),
        ("git rm -f $@docs/BACKLOG.md", "cannot resolve"),
        ("git commit -m x $@--no-verify", "--no-verify"),
        ("X=--no-verify; git commit -m y $X", "built at run time"),
        ("git $X push origin main", "built at run time"),
        ("git -c $@core.hooksPath=x commit -m y", "hooksPath"),
        ("git -c core.hookspath=/dev/null commit -m y", "hooksPath"),
        ("gh $X pr merge 1 --admin", "built at run time"),
        ("gh pr merge 1 $@--admin", "built at run time"),
        # An empty expansion cannot hide the command name or a flag cluster.
        ("$@git commit --no-verify -m x", "--no-verify"),
        ("$X git push origin main", "push to main"),
        ("$X rm -rf .claude", "recursive+force"),
        ("rm $@-rf .claude", "recursive+force"),
        ("bash $@-c 'echo y > AGENTS.md'", "shell write"),
        ("$@eval 'echo y > AGENTS.md'", "shell write"),
        ("echo ", "reserved"),
    ],
)
def test_guard_bash_blocks_round_three_bypasses(command: str, needle: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command, agent="implementer")), needle)


@pytest.mark.parametrize(
    "command",
    [
        # ANSI-C escapes: the shell decodes them, so the guard refuses them.
        "echo y > $'\\101\\107\\105\\116\\124\\123\\056\\155\\144'",
        "echo y > $'\\x41\\x47\\x45\\x4e\\x54\\x53\\x2e\\x6d\\x64'",
        "echo y > $'\\x41GENTS.md'",
        "echo y > $'AGENTS\\x2emd'",
        "mv $'\\101\\107\\105\\116\\124\\123\\056\\155\\144' /tmp/x",
        "echo y | tee $'\\101\\107\\105\\116\\124\\123\\056\\155\\144'",
        "git rm -f $'\\101\\107\\105\\116\\124\\123\\056\\155\\144'",
        "git commit -m x $'\\055\\055\\156\\157\\055\\166\\145\\162\\151\\146\\171'",
        "git push origin $'\\155\\141\\151\\156'",
        "echo $'hi\\tthere'",
    ],
)
def test_guard_bash_refuses_ansi_c_escapes(command: str) -> None:
    assert_blocked(run_hook("guard_bash.py", bash(command, agent="implementer")), "not inspected")


@pytest.mark.parametrize(
    "command",
    [
        "n=$(grep -rn case packages/gse-core/src | wc -l)",
        "echo $'plain words' > docs/notes.md",
        'git commit -m "docs: explain $__GSE_SUBST_ placeholders"',
        "rm -rf dist/*",
        "echo y > docs/notes-{a,b}.md",
        "f() { echo hi; }",
        "echo $$ > /tmp/pid",
        'git commit -m "exit code $? and a cost of $5"',
        'echo "count $#"',
        'git -C "$CLAUDE_PROJECT_DIR" status',
        'gh pr merge 12 --squash --subject "feat: $(date)"',
        "cd apps && cd /tmp && echo x > notes.md",
    ],
)
def test_guard_bash_allows_round_three_controls(command: str) -> None:
    assert_allowed(run_hook("guard_bash.py", bash(command, agent="implementer")))


@pytest.mark.parametrize(
    "command",
    [
        'git commit -m "subject\n\nbody with ; and | and > inside"',
        "git commit -m \"$(cat <<'EOF'\nfeat: it's fine\n\nbody; with > punctuation\nEOF\n)\"",
        "echo ok \\\n  && echo more",
        "echo $((1 << 2)) $(( (3 + 4) * 2 ))",
        "(( n = 1 << 3 ))",
        "echo ${HOME#/}",
        'echo "${PWD}"',
        "arr=(a b c)",
        "cat <<-EOF > docs/notes.md\n\tbody\n\tEOF",
        "cd apps && echo x > new.ts",
        "cd packages/gse-core && rm -rf coverage",
        "echo y 2>&1 >/dev/null",
    ],
)
def test_guard_bash_allows_after_parser_hardening(command: str) -> None:
    assert_allowed(run_hook("guard_bash.py", bash(command, agent="implementer")))


# ─── format_ts / session_start ────────────────────────────────────────────────


def test_format_ts_never_blocks(tmp_path: Path) -> None:
    f = tmp_path / "x.ts"
    f.write_text("const x=1\n")
    assert_allowed(
        run_hook(
            "format_ts.py",
            {"tool_name": "Write", "tool_input": {"file_path": str(f)}, "cwd": str(tmp_path)},
        )
    )
    assert_allowed(run_hook("format_ts.py", {}, raw="garbage"))


def test_session_start_reports_frontier(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "docs" / "BACKLOG.md").write_text(
        "## [x] M0-01 — Done thing\n**Size:** S · **Depends on:** nothing\n\n"
        "## [ ] M0-02 — Ready thing\n**Size:** M · **Depends on:** M0-01 · **Blocks:** M0-03\n\n"
        "## [ ] M0-03 — Blocked thing\n**Size:** M · **Depends on:** M0-02\n\n"
        "## [ ] M0-04T — Graders [TEST]\n**Size:** S · **Depends on:** M0-01 · **Blocks:** M0-04\n\n"
        "## [ ] M0-04 — Impl [IMPL]\n**Size:** M · **Depends on:** M0-04T (graders merged)\n"
    )
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": "/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "ready   M0-02 Ready thing" in result.stdout
    assert "blocked M0-03 Blocked thing (needs M0-02)" in result.stdout
    assert "ready   M0-04T Graders [TEST]" in result.stdout
    assert "blocked M0-04 Impl [IMPL] (needs M0-04T)" in result.stdout
    assert "/conduct" in result.stdout
    assert "conductor lock" not in result.stdout


def test_session_start_frontier_reads_harness_and_suffixed_ids(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "docs" / "BACKLOG.md").write_text(
        "## [x] M1-01T — Graders [TEST]\n**Size:** M · **Depends on:** nothing\n\n"
        "## [ ] M1-01T2 — Follow-up graders [TEST]\n**Size:** S · **Depends on:** M1-01T (graders merged)\n\n"
        "## [ ] M1-01 — Impl [IMPL]\n**Size:** M · **Depends on:** M1-01T (graders merged), M1-01T2 (graders merged)\n\n"
        "## [ ] M3-03F — Follow-ups\n**Size:** S · **Depends on:** M1-01\n\n"
        "## [ ] H-01 — Harness gaps\n**Size:** S · **Depends on:** M0-03 (owner)\n\n"
        "## [ ] M0-03 — Owner thing\n**Size:** S · **Depends on:** nothing\n"
    )
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": "/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "backlog: 1 done, 2 eligible, 3 blocked" in result.stdout
    assert "ready   M1-01T2 Follow-up graders [TEST]" in result.stdout
    # The open T2 dependency is not read as the merged M1-01T.
    assert "blocked M1-01 Impl [IMPL] (needs M1-01T2)" in result.stdout
    assert "blocked M3-03F Follow-ups (needs M1-01)" in result.stdout
    assert "blocked H-01 Harness gaps (needs M0-03)" in result.stdout
    assert "ready   M0-03 Owner thing" in result.stdout


def test_session_start_merged_titles_match_whole_ids(tmp_path: Path) -> None:
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / "docs").mkdir()
    (repo / "docs" / "BACKLOG.md").write_text(
        "## [ ] M1-01T — Graders [TEST]\n**Size:** M · **Depends on:** nothing\n\n"
        "## [ ] M1-01T2 — Follow-up graders [TEST]\n**Size:** S · **Depends on:** M1-01T\n\n"
        "## [ ] M1-01 — Impl [IMPL]\n**Size:** M · **Depends on:** M1-01T2\n\n"
        "## [ ] M1-03T — Codec graders [TEST]\n**Size:** M · **Depends on:** nothing\n\n"
        "## [ ] H-01 — Harness gaps\n**Size:** S · **Depends on:** nothing\n"
    )
    titles = [
        {"title": "test(core): graders for schema (M1-01T)"},
        {"title": "docs(rulings): decode rules (M1-03T/M1-04T)"},
        {"title": "chore(harness): tripwire gaps (H-01)"},
    ]
    bindir = tmp_path / "bin"
    bindir.mkdir()
    fake_gh = bindir / "gh"
    fake_gh.write_text(f"#!/bin/sh\ncat <<'EOF'\n{json.dumps(titles)}\nEOF\n")
    fake_gh.chmod(0o755)
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": f"{bindir}:/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "backlog: 2 done, 2 eligible, 1 blocked" in result.stdout
    # (M1-01T) marks only M1-01T done, never M1-01T2 or M1-01.
    assert "ready   M1-01T2 Follow-up graders [TEST]" in result.stdout
    assert "blocked M1-01 Impl [IMPL] (needs M1-01T2)" in result.stdout
    # A title naming two ids does not mark either done; (H-01) marks H-01 done.
    assert "ready   M1-03T Codec graders [TEST]" in result.stdout
    assert "H-01 Harness gaps" not in result.stdout


def _lock_repo(tmp_path: Path, lock_body: str) -> Path:
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    (repo / ".claude").mkdir()
    (repo / ".claude" / "conductor.lock").write_text(lock_body)
    return repo


def test_session_start_reports_conductor_lock_but_never_blocks(tmp_path: Path) -> None:
    started = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    repo = _lock_repo(
        tmp_path,
        json.dumps({"name": "gse-architect-c4", "session": "abc123", "started": started}),
    )
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": "/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "conductor lock: gse-architect-c4 (session abc123)" in result.stdout
    assert "run ListAgents before /conduct" in result.stdout
    assert "probably stale" not in result.stdout
    assert "hookSpecificOutput" not in result.stdout  # advisory only, never a decision


def test_session_start_flags_stale_conductor_lock(tmp_path: Path) -> None:
    repo = _lock_repo(
        tmp_path,
        json.dumps({"name": "old", "session": "dead", "started": "2026-01-01T00:00:00Z"}),
    )
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": "/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "conductor lock: old (session dead)" in result.stdout
    assert "older than 12h — probably stale" in result.stdout


def test_session_start_survives_garbage_lock(tmp_path: Path) -> None:
    repo = _lock_repo(tmp_path, "{not json")
    result = run_hook(
        "session_start.py",
        {"hook_event_name": "SessionStart", "cwd": str(repo)},
        env={"PATH": "/usr/bin:/bin"},
    )
    assert result.returncode == 0, result.stderr
    assert "conductor lock present but unreadable" in result.stdout

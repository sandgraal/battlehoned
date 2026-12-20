@AGENTS.md

# Claude Code notes

The constitution above is tool-agnostic. This file adds what is specific to
Claude Code in this repository.

## Entry points

- `/conduct next` — the conductor loop (frontier, dispatch, route, merge).
  Also `/conduct M1-03 M1-05` or `/conduct milestone M1`.
- `/start-ticket M1-03`, `/ship` — what agents run at the start and end of a ticket.
- `/adr new "…"`, `/adr amend 0004 "…"` — decisions, always `Proposed`.
- `/fixture <file> --kind sequence …` — the only way a GSE export enters the corpus.
- `/patch-day wow 12.2.0` / `/patch-day gse 3.3.10` — the maintenance runbook.

## Harness

- Agents: `.claude/agents/{implementer,test-writer,code-reviewer,domain-reviewer,security-reviewer,pr-shepherd}.md`.
  Dispatch with `isolation: "worktree"` and `run_in_background: true`.
- Rules: `.claude/rules/*.md` load by path (`paths:` frontmatter) when a
  matching file is opened.
- Hooks (`.claude/settings.json`, scripts in `.claude/hooks/`, tests in
  `tests/harness/`): `guard_bash.py` blocks `--no-verify`, bare force-push,
  pushes to main, `--admin`, destructive `rm`, shell writes into harness
  files, and subagent deletes of harness files; `precommit_gate.py` runs
  `make lint` before any `git commit`; `protect_paths.py` keeps merged
  migrations and `LICENSE` read-only and confines subagents away from the
  harness; `format_ts.py` runs prettier on edited files; `session_start.py`
  prints the ticket frontier and the advisory conductor lock
  (`.claude/conductor.lock`, gitignored; `/conduct` writes and removes it,
  the hook only reports it). Hooks run on the system `python3` (3.9+) and
  must stay stdlib-only.
- `python3 scripts/dispatch_stats.py [--session ID] [--since YYYY-MM-DD]
  [--rows]` summarises subagent tokens, tool uses, active minutes and
  verdicts per dispatch and per role from this machine's transcripts; the
  conductor appends its `--rows` output to `docs/handoffs/dispatch-log.md`.
- Worktrees live under `.claude/worktrees/` (gitignored).
  `.worktreeinclude` copies `.env` into each; never `node_modules`. Run
  `make setup` in a new worktree.
- Personal overrides: `.claude/settings.local.json` (gitignored). Machine
  notes: `CLAUDE.local.md` (gitignored; see `docs/SETUP.md` for a template).

## Machine notes (this checkout)

- Tools without a package manager live in `~/.local/bin` (`uv`, `gh`,
  `gitleaks`, `supabase`, `colima`, `docker`). Claude Code's shell may not
  have it on PATH: `export PATH="$HOME/.local/bin:$PATH"`.
- Node 24 via `.nvmrc` (nvm); pnpm 12 via corepack or `~/.local/bin`.
- System `python3` is 3.9.6; `uv` provides 3.12 for the hook test matrix:
  `make hooks-test`.
- `rm` is aliased to `rm -i` in the owner's shell profile and Claude Code's
  Bash inherits it: a bare `rm -r dir` prompts and silently deletes nothing
  in a non-interactive shell. Use `rm -rf` on build and scratch directories
  (the guard allows them) or `mv` to the scratchpad; never `yes | rm -r`.
- Container runtime is colima, not Docker Desktop: `colima start` before
  `supabase start` (M6 onward).

## Known hook gaps

The shell guard is a tripwire against accidents, not a security boundary:
it parses bash to spot forbidden writes and git operations, and a
determined command can always get past a parser (and `python -c` or a
heredoc-fed interpreter bypasses it by design). The hard boundaries are
the Edit/Write path guard, CI, and the owner-applied branch ruleset with
owner review on harness paths. Fixes to the guard block only on
regressions. Newly found bypass tricks are recorded here as known limits,
not tickets, unless an agent trips over one in real work (H-01 tracks the
ones already filed). Known limit: an empty expansion in front of the
command word (`$@git …`, `$X rm …`) hides the command from the guard
(PR #25 security review, 2026-09-14). Known limits (H-01, accepted
2026-09-15 under the tripwire-not-boundary decision): an
`awk 'BEGIN{print > "AGENTS.md"}'` redirection is not inspected, and
`xargs -I{} cp {} AGENTS.md` hides the write target in the replacement
string — each can reach a protected path. The `python -c` / `node -e` /
`perl -e` / heredoc-interpreter class is the paragraph below. All are
accepted, not fixed: the Edit/Write path guard, CI, and the owner-applied
branch ruleset with CODEOWNERS review on harness paths are the boundary.

The shell guard inspects redirects, `tee`, `sed -i`, `cp`, `mv`, `rm`,
`git rm`/`mv`/`checkout`/`restore`, and `install`, including inside `$(…)`
and backticks. A write, delete or `cd` target built from a substitution or an
unknown variable is refused; use a literal path. Writes from inside
`python -c`, `node -e`, a heredoc-fed interpreter, or an editor are not
inspected. The Edit/Write path is fully guarded; use it.

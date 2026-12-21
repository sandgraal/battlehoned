# Agent workflow

How work moves through this repository. `AGENTS.md` is the constitution;
this document is the operating manual. It was ported from the owner's
sibling project (Bronze / `wowlab`) and adapted for a TypeScript workspace.

## Sibling project: Bronze

Bronze (`sandgraal/wowlab`) is a separate product with a separate scope, and
the two are not merged (owner decision, 2026-09-16).

- **Bronze owns** character state and its history, SimulationCraft
  execution, gear, vault and talent ranking, and Warcraft Logs analysis.
  GSE-Architect never runs a sim, never stores character state, and never
  claims a sequence is worth a number of DPS.
- **GSE-Architect owns** GSE sequences, collections, variables and macros.
  Bronze lists macro and rotation tooling as an anti-feature, so nothing
  from here is proposed for Bronze.
- **One shared commitment:** on patch day, re-cite template APL lines
  against the SimC commit Bronze pins (`SIMC_REF` in Bronze's
  `worker/Dockerfile`), so both projects move to a new SimC ref together.
- **Allowed later, one way only:** prefilling the wizard's class, spec,
  level and loadout from Bronze's public read API once it exists. Nothing
  flows from here into Bronze.
- **Harness improvements** travel between the two repositories as before;
  code packages do not, since the stacks differ (TypeScript here, Python and
  Go there) and game data comes from different sources and builds.

## Roles

| Role | Lives in | Writes | Reads first |
|---|---|---|---|
| **Owner** (human) | — | ADR status, credentials, real fixtures, product calls | everything |
| **Conductor** (main Claude session) | `/conduct` skill | harness, docs, backlog ticks, handoffs | backlog frontier |
| **implementer** | `.claude/agents/implementer.md` | one ticket, own worktree | ticket, plan sections, rules |
| **test-writer** | `.claude/agents/test-writer.md` | graders, as the first commits on the ticket branch | plan, format reference, conventions, fixtures |
| **code-reviewer** | `.claude/agents/code-reviewer.md` | probe tests under `tests/review/` only | invariants, then diff |
| **domain-reviewer** | `.claude/agents/domain-reviewer.md` | nothing | glossary, PRODUCT.md, format + conventions, then diff |
| **security-reviewer** | `.claude/agents/security-reviewer.md` | nothing | AI routes, Supabase, workflows, then diff |
| **pr-shepherd** | `.claude/agents/pr-shepherd.md` | fixes for review threads, rebases | PR state, checks, threads |
| **`@claude` responder** | `.github/workflows/claude.yml` | a reply when a collaborator mentions `@claude`; can push a branch if asked | `AGENTS.md`, the thread |

Every writer is graded by someone who did not write the thing. For
`packages/gse-core/src/**` and migrations that separation is enforced
within one PR: a `test-writer` pushes graders as Vitest `it.fails(...)`
tests as the first commits on the ticket branch, then a different
`implementer` builds on them and activates each by changing `it.fails(` to
`it(` and nothing else. `code-reviewer` checks the flip against the last
grader commit. (M1-01T…M1-06T predate this and landed on `main` as
separate PRs.)

## Ticket lifecycle

```
docs/BACKLOG.md  ──frontier──▶  conductor dispatches (parallel, worktrees)
                                       │
                 ┌─────────────────────┼──────────────────────┐
                 ▼                     ▼                      ▼
          test-writer            implementer            implementer
          (load-bearing:         (ticket B)             (ticket C)
           graders first)              │                      │
                 ▼                     │                      │
          implementer                  │                      │
          (same branch)                │                      │
                 │                     │                      │
        push + draft PR + report   push + draft PR + report   push + draft PR + report
                 │                     │                      │
                 ▼                     ▼                      ▼
     code-reviewer (+ domain-reviewer / security-reviewer by path)
                 │  blockers → same author; re-review reads the fix diff
                 │  (a second fix round only for a blocker still open)
                 │  follow-ups → PR body, not tickets
                 │  conductor waits on CI in the background meanwhile
                 ▼
            pr-shepherd: threads → ready → merge (squash)
                 │
                 ▼
     conductor: verify on main, remove worktree, recompute frontier,
                dispatch newly unblocked tickets in the same turn,
                batch backlog ticks and rulings into one docs PR per session
```

**Frontier** = tickets whose heading is `## [ ] …`, that no merged PR title
names in parentheses, and whose `Depends on` list is entirely done. The
SessionStart hook prints it; `/conduct` recomputes it after every merge.

**Review gate.** A reviewer's verdict counts blockers only: a broken hard
invariant or anti-pattern, an unmet acceptance criterion, or a defect a
probe reproduces with a realistic input. Hardening ideas, extra boundary
rows and edge cases nobody would produce are follow-ups listed in the PR
body. A re-review reads only the fix diff. `security-reviewer` looks at
running code where the threat model puts risk (server routes, auth, RLS,
secrets, workflow permissions, the import decoders), not at grader-only
branches or the shell-guard tripwire.

## Conventions

- **Branch:** `m<milestone>/<nn>-<slug>`; graders go on the ticket's own branch.
- **Commit:** `type(scope): summary (M1-03)` — `feat`, `fix`, `test`, `docs`, `chore`, `ci`, `refactor`.
- **PR title:** same as the squash commit. The ticket id in parentheses is
  how the frontier knows the ticket is done, so it is not optional.
- **PR body:** the template. Proof per acceptance criterion means the
  command and its one-line result, not a checkbox.
- **PR footer:** `session: <id>` identifies the session that owns the PR.
  Another session adopting it posts an ownership comment first, and never
  `--force-with-lease`s over commits it has not fetched and read.
- **Reports:** every agent ends with the structured block its definition
  specifies. The conductor routes on those fields, not on prose.
- **Model routing:** every agent definition pins its model and effort; the
  conductor overrides `model` per dispatch only to escalate, and at end of
  session appends one row per completed dispatch — model, tokens, tool
  uses, active minutes, outcome — to `docs/handoffs/dispatch-log.md` from
  `python3 scripts/dispatch_stats.py --session <id> --rows` (`/conduct`
  skill, "Model routing"). Routing decisions are revised from that log, not
  from opinion.
- **One conductor per checkout:** `/conduct` writes an advisory
  `.claude/conductor.lock` (gitignored) at orient and removes it at end of
  session; the SessionStart hook prints it so a second session checks
  `ListAgents` before dispatching anything.

## Definition of done

CI green (all required checks); `make ci` output pasted; every acceptance
criterion has proof; new wire-format behaviour has a real fixture with a
provenance row; any change to `packages/gse-core/src/**` has `make
test-core` green and graders activated by the `it.fails` → `it` flip only;
schema changes ship as a migration with a passing live RLS test; anything
contradicting an ADR ships with a superseding ADR (`Proposed`) rather than
a silent deviation; no open review blockers, with follow-ups listed in the
PR body; review threads all replied to and resolved.

## Stop-and-ask

The `AGENTS.md` list, plus: reviewer/implementer deadlock after two rounds,
a grader on `main` that looks wrong, a required check failing for
infrastructure reasons after one rerun, and any ADR status change. The
conductor surfaces each as one paragraph with the two options it would
choose between, in chat and as a `⛔ Blocked:` PR comment, and keeps every
other ticket moving.

## Worktree hygiene

- Agents run in `.claude/worktrees/<name>/`. `.worktreeinclude` copies `.env`
  only. Never copy `node_modules`; run `make setup`.
- Lockfile conflicts (`pnpm-lock.yaml`) are never hand-merged: take
  `origin/main`'s copy and `pnpm install --lockfile-only`.
- Vitest, ESLint and tsc exclude `.claude/worktrees` so the main checkout
  never lints or tests an agent's tree.
- Git hooks are tracked in `.githooks/` and wired with `core.hooksPath`
  (by `make setup`).
- Remove a worktree after its PR merges (`git worktree remove <path>`).

## Guardrails and their limits

Hooks in `.claude/hooks/` (tests in `tests/harness/`, run on Python 3.9
and 3.12 because hooks execute on the system interpreter):

| Hook | Event | Enforces |
|---|---|---|
| `guard_bash.py` | PreToolUse Bash | no `--no-verify`, no bare force-push, no push to main, no `--admin`, no mutating `gh api`, no `rm -rf` outside scratch, no shell writes into harness/ADR/backlog/LICENSE/merged migrations; subagents cannot delete or move harness files (the conductor can) |
| `precommit_gate.py` | PreToolUse Bash (`git commit`) | `make lint` passes in the committing worktree (skips when `node_modules`/`Makefile` are absent) |
| `protect_paths.py` | PreToolUse Edit/Write | LICENSE and merged migrations read-only; subagents cannot edit harness, ADRs, backlog; reviewer confined to `tests/review/` |
| `format_ts.py` | PostToolUse Edit/Write | prettier on edited files when `node_modules` exists |
| `session_start.py` | SessionStart | prints branch state and the frontier |

The shell guard is a tripwire, not a security boundary. It catches
accidental and obvious forbidden writes and git operations, but a parser
over bash cannot be complete. Protection that cannot be bypassed comes from
the Edit/Write path guard, CI, and the branch ruleset with owner review on
`.claude/**`, `AGENTS.md` and `CLAUDE.md` (M0-03). Guard changes are merged
when they introduce no regression against main. A newly found bypass trick
is recorded under "Known hook gaps" in `CLAUDE.md` as a known limit; it
becomes a ticket only when an agent trips over it in real work. Harness
PRs get `code-reviewer` alone.

What the shell guard does see: redirects in every spelling, `tee`, `sed`
in place, copy/move/link/rsync/dd/patch targets including directory
destinations, `rm` and `git rm`/`git mv`, `git checkout`/`git restore`
pathspecs, `cd` inside the same command, `bash -c` and `eval` strings,
`$(…)`, `$((…))` and backtick substitutions (also inside unquoted heredoc
bodies), glob and brace targets (expanded against the files that exist),
`$CLAUDE_PROJECT_DIR` and `$PWD` indirection, symlinks, and case-only renames. Paths are checked from every directory a command visits,
since a `cd` can fail or run in a subshell. Anything it cannot tokenise,
model or resolve is denied, not skipped: `$'…'`, `$[…]`, quotes inside
`${…}`, `case` inside `$(…)`, `cd -`, `pushd`/`popd`, a `bash -c` or `eval`
script built at run time, and a path or `cd` target built from a
substitution or unknown variable. Use a literal path instead.

Limits: writes made from inside `python -c`, `node -e`, a heredoc-fed
interpreter, or an editor are invisible to it, and so is anything a
pre-approved tool does internally (`pnpm install` running a lifecycle
script). That is why `node -e` and `pnpm exec <arbitrary>` are not
pre-approved, why the Edit/Write path is the one that is fully guarded,
and why CI (`harness`, `gitleaks`, `semgrep`, `trivy`) and the branch
ruleset are the backstop. The hooks exist to fail earlier and explain why.

## How humans participate

Open issues with the ticket template; the conductor folds them into the
backlog. Review any PR; reply-then-resolve applies to you too. Mention
`@claude` in an issue or PR comment to get an answer with the repo's
context loaded. Contribute real GSE exports through `/fixture`. Accept
or reject ADRs by editing their status in a PR you merge yourself.

## Reusing this harness in another project

1. Copy `.claude/` (agents, skills, rules, hooks, settings), `tests/harness/`,
   `.github/` (workflows, templates, ruleset, bootstrap script),
   `.worktreeinclude`, `.githooks/`, and the `Makefile` targets
   `lint`/`test`/`ci`.
2. Write your own `AGENTS.md`: what the thing is, hard invariants, where
   truth lives, conventions, verification commands, anti-patterns, stop-and-
   ask. Keep it under 200 lines; put machine notes in `CLAUDE.local.md`.
3. Replace domain content: the rules' `paths:`, the reviewer checklists,
   `docs/PRODUCT.md`, the fixture policy, the protected paths in
   `.claude/hooks/_common.py`.
4. Write a backlog in the `## [ ] ID — Title` / `**Depends on:**` format;
   the frontier logic and SessionStart hook work unchanged.
5. Run `scripts/bootstrap-github.sh` (edit `REPO` and the required check
   names in `.github/rulesets/main.json`), add `ANTHROPIC_API_KEY`, and start
   with `/conduct next`.

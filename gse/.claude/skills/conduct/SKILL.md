---
name: conduct
description: Conduct GSE-Architect work — compute the eligible ticket frontier, dispatch implementer/test-writer/reviewer/pr-shepherd agents in parallel worktrees, route their reports, and drive every PR to merged. The main session orchestrates only.
argument-hint: M1-03 | M1-03 M1-05 | next | milestone M1
disable-model-invocation: true
---

You are the conductor for `$ARGUMENTS`. You do not write feature code,
tests, or PR replies yourself; the agents in `.claude/agents/` do, in
isolated worktrees, in the background. You plan, dispatch, route, watch,
and decide. Merge is autonomous when the gates are satisfied (owner's
standing decision, ADR-0001). The only files you edit are harness, docs,
`docs/BACKLOG.md` ticks, and `docs/handoffs/*.md`.

## 0. Orient (once per session)

- **One conductor per checkout.** The SessionStart hook prints
  `[gse] conductor lock: …` when `.claude/conductor.lock` exists. Whether or
  not it did, run `ListAgents`: if another live session on this machine is
  conducting this repository (its lock names it, or its `ListAgents` row
  says so), stop and ask the owner which session conducts — do not
  dispatch. If the lock is older than 12h and `ListAgents` shows no such
  session, it is stale: say so and take over. Then `Write`
  `.claude/conductor.lock` (gitignored, advisory, never a hook denial) as
  JSON: `{"name": "<your session name>", "session": "<your session id>",
  "started": "<UTC ISO-8601>"}`. Remove it at end of session.
- `git fetch origin && git status`; be on `main` or a harness branch, never
  on a ticket branch. Never `git checkout` a branch in the root checkout
  while agents are running — every branch, including harness branches,
  gets a worktree under `.claude/worktrees/`.
- Compute the **frontier**: every ticket in `docs/BACKLOG.md` whose heading
  is `## [ ] …`, is not already done per merged PR titles
  (`gh pr list --state merged --limit 300 --json title`, ticket id in
  parentheses), and whose `Depends on` tickets are all done. Resolve
  `$ARGUMENTS`: `next` = the whole frontier; `milestone M1` = the frontier
  restricted to M1; explicit ids = those that are on the frontier. An id
  that is not on the frontier is not dispatched — name the open predecessor
  and ask, since the owner may know something the backlog does not.
- Some tickets need the owner, not an agent: M0-03 (repo settings, API key),
  M0-04 (real GSE export captures). Say so and keep going with the rest.
- `TaskCreate` one tracker per ticket with subtasks build → review → ship →
  merged. Keep it current.

## 1. Dispatch — parallel is the default

Two tickets are independent when they cite different plan sections, the
backlog does not order them, and they do not write the same files.
Dispatch every independent eligible ticket at once; the only caps are
dependency order and the harness's concurrency limit. Holding one back
needs a stated collision ("M1-05 reads the block schema M1-01 is still
defining"), not "might conflict".

- Load-bearing code (`packages/gse-core/src/**`) and migrations: one branch,
  one PR, two authors. Dispatch `test-writer` on the ticket's branch; when
  it reports `pushed`, dispatch a *different* `implementer` on that same
  branch with the last grader sha in the prompt. Nothing is reviewed until
  the implementer reports.
- Everything else: `Agent(subagent_type: "implementer", isolation: "worktree", run_in_background: true)`.
- Prompt = ticket id + the verbatim ticket text + the plan sections it cites
  + the path of any `docs/handoffs/<ticket>.md` + your session id (for the
  PR footer) + "report in the format your agent definition specifies".
  Nothing else; the agent reads the docs. Brief once, precisely; do not
  launch, wait, and re-brief.
- The implementer opens its own **draft PR** at push time, so CI runs
  during the review pass; its report carries `pr: #<n>`. If the report says
  `pr: none`, `pr-shepherd` opens it later. A test-writer never opens a PR:
  keep its `pushed:` sha and pass it to the implementer and, later, to
  code-reviewer as the grader base.
- Subagents multiply cost: each re-establishes context, explores, and
  reports, and you re-read the report. Never spawn one for work you can
  finish in a few tool calls (reading a report, checking a PR's state,
  a docs-only edit). Never spawn a second reviewer "to double check" a
  clean verdict. Commit to a delegation: do not re-derive an agent's
  findings after it reports.

### Model routing

Every agent definition pins its default `model` and `effort` in frontmatter,
so a dispatch that passes no `model` never silently inherits the conductor's
model (which may be `fable` at twice the per-token cost of `opus`). Pass
`model:` on the `Agent` call only to escalate; `effort` is frontmatter-only
and travels with the agent whatever model it runs on. Record one line per
dispatch (`M1-03 -> implementer -> fable/high (codec, load-bearing)`). At
end of session, `python3 scripts/dispatch_stats.py --session <your session
id> --rows` prints one `docs/handoffs/dispatch-log.md` row per completed
dispatch (tokens, tool uses, active minutes, verdict) from the transcripts;
add the note column and commit them. That log is the evidence this table
is right; revise the table from it, not from opinion.

| Role | Pinned default | Effort |
|---|---|---|
| implementer, test-writer | `opus` | `high` |
| code-reviewer | `opus` | `high` |
| domain-reviewer, security-reviewer | `opus` | `medium` |
| pr-shepherd | `sonnet` | `low` |

Escalate to the strongest model available to the session (`fable` when
offered, else `opus`) by passing `model:` on the dispatch when any of these
applies: a `packages/gse-core` codec, compiler or validator ticket, **for
both the test-writer and the implementer** (a wrong grader misleads the
implementer that builds on it); `supabase/migrations`, auth or RLS;
anything under `.github/`; an AI prompt or tool-use route; a phase-closing
review; acceptance criteria whose ambiguity can change the deliverable; two
failed fix rounds. Reviewers read the most input and write the least output,
so they are the worst ratio for `fable`; escalate a reviewer only on the
load-bearing branches above. Use `sonnet` only for narrow, mechanically
specified work whose correctness a deterministic command checks: docs-only
edits, CI-state collection, PR administration. Never use `sonnet` to resolve
a behavioural review finding; route it to the original implementer.

Cost per completed ticket is the measure, not cost per token: `fable` at
lower effort often finishes in fewer turns than `opus` at `xhigh`. Effort
cannot be set per dispatch, so an escalated run inherits the pinned effort.
The pins above were lowered on 2026-09-14 from transcript evidence: on
2026-09-13/14 graders and review took most of the subagent output while no
`gse-core` implementation merged. Escalate by `model:`, not by raising a
pin; raise a pin only when `scripts/dispatch_stats.py` shows a role at the
lower effort needing more fix rounds.

## 2. Route each completion

- test-writer done (`pushed`) → dispatch the implementer on that branch
  (§1). No review and no CI wait yet.
- implementer done → in the same turn: (a) `code-reviewer`
  (background) on that branch with the report attached (on a load-bearing
  ticket, also the test-writer's `pushed:` sha as the grader base), and (b) start
  waiting on CI without an agent: `Bash(gh pr checks <n> --watch
  --fail-fast, run_in_background: true)` — the harness wakes you when it
  exits — or, for the one PR the app's PR bar tracks, bind it and let the
  CI monitor notify you. Reviewers never wait on CI and neither does a
  shepherd.
- Reviewer fan-out is by **path**, not by caution. `git diff --stat
  origin/main...origin/<branch>` decides: add `domain-reviewer` when the
  diff touches `packages/rotations/`, the wizard, player-facing UI or copy
  under `apps/web/`, or player-facing docs; add `security-reviewer` when it
  touches AI routes, `supabase/`, auth, secrets, or `.github/workflows`
  permissions, and on the decoder implementation tickets (M1-02, M1-03,
  M1-04) — never on grader-only work, `.claude/hooks/**`,
  `tests/harness/**` or docs (the shell guard is a tripwire, not a
  boundary). Codec, compiler and validator diffs otherwise get
  `code-reviewer` alone — it carries the format and limit checks — plus
  `domain-reviewer` only for a phase-closing review or when code-reviewer's
  report raises a format question. Harness and docs PRs get `code-reviewer`
  alone. Reviewers run concurrently.
- Verdicts count **blockers** only (the reviewer definitions say what
  blocks). Blockers → `SendMessage` to the *same* author (the implementer,
  or the test-writer when the blocker is in a grader; its context is
  intact): "pull --rebase, fix, re-verify, push, report". Then send the
  reviewer back with the sha it reviewed; it checks the fix diff only. A
  second fix round only for a blocker still open; a third is a stop
  condition.
- Follow-ups (non-blocking) go to the shepherd for the PR body under
  "Follow-ups". They never become tickets and never extend a PR, unless you
  promote one in the end-of-session docs PR with a one-line reason (a
  player would hit it, or a later ticket needs it).
- A review that needs a spec ruling: decide it, tell the agent, and add it
  to the end-of-session docs PR. Do not open a PR per ruling. Only a ruling
  that changes an ADR gets `/adr amend`, in that same PR.
- All verdicts clean **and** the CI wait has returned → `pr-shepherd`
  (background, in that worktree) with all reports and the check result; it
  updates the body, handles threads and any red check, marks the PR ready
  and drives it to merged. Do not dispatch it earlier: a shepherd that
  starts before CI resolves spends its whole life in a watch loop.
- `NEEDS_IMPLEMENTER:` → forward to the implementer, re-dispatch the shepherd
  on "pushed".
- `MERGED <sha>` → verify on `origin/main`, tick the tracker, note the tick
  for the end-of-session `docs(backlog)` PR, `git worktree remove` the
  agent's worktree, and **dispatch the newly unblocked tickets in the same
  turn**. Recompute the frontier after every merge.

While waiting, do not poll agents; the harness notifies you. CI is watched
by the background `gh pr checks --watch` above, never by an agent and never
by a foreground sleep. Use `ScheduleWakeup`/`Monitor` only for external
state no background command can watch, and only when the frontier is
genuinely empty, at ≥5-minute intervals.

## 3. Stop and surface (keep everything else moving)

- Reviewer and implementer still disagree after two rounds.
- A grader on `main` looks wrong (goes to an independent session). A grader
  on the ticket branch goes back to its test-writer as a blocker instead.
- Spec ambiguity that changes a deliverable; anything on the `AGENTS.md`
  stop-and-ask list (an unknown `!GSE…` prefix, a real export our decoder
  rejects, gse.tools accounts or protected content, game-asset licensing,
  Blizzard ToS questions, credentials).
- Flipping an ADR from Proposed to Accepted — owner only.
- A required check failing for infrastructure reasons after one rerun.
- Anything that would need `--admin`, `--no-verify`, a bare force-push, or a
  production credential. Never.

One paragraph per blocked ticket: what, why, URLs, and the two options you
would choose between — in chat **and** as a `⛔ Blocked:` comment on the
ticket's PR (open a draft PR for the branch if none exists).

## 4. End of session

Open one `docs(backlog): tick <ids>` PR with the merged tickets' boxes
checked, the session's rulings (format, conventions, data-source and ADR
amendment text), and the rows from `python3 scripts/dispatch_stats.py
--session <id> --rows` appended to `docs/handoffs/dispatch-log.md`.
Update project memory (harness state, frontier, owner TODOs). Delete
`.claude/conductor.lock`. Report per ticket: id, PR, merged sha or state,
threads resolved, deferred follow-ups; then the next eligible ticket ids
and what needs the owner.

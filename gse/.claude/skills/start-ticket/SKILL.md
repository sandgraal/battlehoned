---
name: start-ticket
description: Load a GSE-Architect backlog ticket's context, verify its prerequisites and the environment, set up the branch (from main, or from the branch a test-writer pushed graders to), and restate the acceptance gate before any code is written. Agents run this themselves at the start of a ticket.
argument-hint: M1-03
---

Start work on ticket `$ARGUMENTS`.

1. Find the ticket in `docs/BACKLOG.md`. Confirm every ticket in its
   `Depends on` list is ticked or merged
   (`gh pr list --state merged --search "(<id>)"`). If not, stop and report
   which prerequisite is open.
2. Read the `docs/IMPLEMENTATION_PLAN.md` sections the ticket cites, the
   relevant ADRs in `docs/DECISIONS.md`, `AGENTS.md`, the `.claude/rules/`
   file for the area, `docs/GSE_FORMAT.md` or `docs/MACRO_CONVENTIONS.md`
   when the ticket touches the codec, compiler, validator or generator, and
   `docs/handoffs/$ARGUMENTS.md` if it exists.
3. If the ticket touches `packages/gse-core/src/**` or a migration, confirm
   which side of the test-writer / implementer separation this session is
   on. A test-writer starts the branch. An implementer builds on the
   graders: on the branch the dispatch names, containing the grader sha it
   gives (`git merge-base --is-ancestor <sha> origin/<branch>`), or, for the
   M1 tickets whose graders merged separately, on `main`.
4. Verify the environment: `make lint` passes on a clean checkout (see
   `docs/SETUP.md` if not). For Supabase tickets, `supabase start` and
   `supabase status`.
5. Set up the branch. When the dispatch names a branch that already carries
   graders, start from that branch, never from main:
   `git fetch origin && git checkout -B <branch> origin/<branch>`.
   Otherwise create it from up-to-date main:
   `git fetch origin && git checkout -B m<N>/<nn>-<short-slug> origin/main`.
6. Before implementing, state in one short list: the acceptance criteria
   (verbatim), the commands that will prove each, and what is explicitly
   out of scope.

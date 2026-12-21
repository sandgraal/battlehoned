# `tests/review/` — reviewer probes

A **probe** is a throwaway test written by a reviewer, not by the session that
wrote the code under review. It exists to answer one question: does this
branch actually do what its report claims?

## Why probes are separate

`code-reviewer`, `domain-reviewer` and `security-reviewer` grade a branch
spec-first. A reviewer who suspects a claim ("integer keys survive the round
trip", "the compiler produces 38 steps for the maintainer's worked example",
"an unknown MetaData key is re-emitted") writes the smallest test that would
fail if the claim were false, pushes it to the branch under review, and reads
the result. The implementer then fixes the code — never the probe.

This directory keeps that traffic out of `tests/`, so the difference between
"the suite this package promises to keep green" and "a question someone asked
of one branch" stays visible in the diff.

## Rules

- A probe is written by a reviewer. The session that wrote the implementation
  never writes, edits, or weakens a probe or a grader (`AGENTS.md`, operating
  mode). If a probe looks wrong, report it; do not change it.
- A probe names the branch or ticket it was written for, in a comment at the
  top, with one sentence saying what it is testing.
- Probes run in the same Vitest project as the rest of the package, so they
  must pass before merge like any other test.
- A probe that turns out to encode a rule the package should keep forever is
  promoted: move it into `tests/`, give it a real name, and say so in the PR.
  Everything else is deleted with the branch.
- Probes obey the same evidence rules as the rest of the suite: real fixtures
  from `packages/gse-core/fixtures/`, no network, no live external calls.

## Naming

```
tests/review/<ticket>-<what-is-being-probed>.test.ts
    e.g. tests/review/m1-03-integer-keys-survive-encode.test.ts
```

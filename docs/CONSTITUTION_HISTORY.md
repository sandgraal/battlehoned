# Constitution history

`AGENTS.md` and `CLAUDE.md` hold the rules in force. This file holds the
dates and reasons, moved out on 2026-12-14 (owner) so every session and agent
stops paying for them on every turn. Nothing here is a rule. If this file and
`AGENTS.md` disagree, `AGENTS.md` wins.

## Waves

- Wave 1 built the base: `wowlab_core` and the `wowlab` CLI.
- Wave 2 added the lab-addon, the customization sandbox, profiles and
  sv-merge.
- Wave 3 added the character list, the generated command reference and the
  daily wiki job. It was re-scoped on 2026-10-14: db2lake, talents and the
  alt-dashboard were deferred. The wiki job was deleted on 2026-11-04, when
  the owner ordered that no workflow run Claude (#361).
- Wave 4 (M13) was the first public release. Its v0.1 included the
  read-only first stage of `wowlab ui` (ADR-0029, amended 2026-10-15).
- Wave 5 (M14) finished `wowlab ui`.
- Until M26, wowlab was never deployed as a service and never uploaded
  anything (ADR-0019, ADR-0031). The one opt-in exception, accepted on
  2026-10-18, is `wowlab char advise --send` (ADR-0032).
- M26: ADR-0050 (the battleground companion) and ADR-0051 (TypeScript under
  `web/`) were accepted on 2026-12-13.

## Exceptions to the invariants

- **L4, 2026-09-28 (owner):** a combat-log line over 1 MiB is truncated.
- **L8 asset formats, 2026-10-19:** ADR-0033, accepted.
- **L8 crew book:** ADR-0036 was accepted on 2026-11-11 and named in
  `AGENTS.md` on 2026-11-18. Its term 3, which kept real crew records out of
  the repository, was lifted on 2026-11-23 (owner).
- **L8 Auctionator, 2026-12-08 (owner, M25-35).**

## Conductor and review

- **ADR-0013 amendment, 2026-10-17:**
  - an open bot thread no longer holds a merge;
  - a finding that the reviewers saw and did not count gets a "seen by the
    reviewers, not held" reply;
  - the conductor may make XS fixes outside `lab/*/src/`.
- **Load-bearing set:**
  - widened to `svmerge.py` and `profiles.py` on 2026-09-29;
  - widened to `wowlab_core.ui` on 2026-10-15;
  - narrowed back to `luadata.py` and `guard.py` on 2026-10-17, because the
    wider rule doubled every `ui` ticket, needed exemptions for M13-25 and
    M13-26, and blocked M13-28 over a one-field change;
  - `proposal.py` was added by an ADR-0013 amendment accepted on 2026-10-21.
- **2026-11-04 (#361):** the automated Claude review was removed.
- **2026-11-18 (M15-16):** `Lint, typecheck, tests` was taken out of the
  required checks. The shepherd waits for it by name.
- **2026-11-23 (owner, "lighter when it makes sense"):** reviewers other
  than `code-reviewer` are added only by area.
- **2026-12-14 (owner):**
  - a docs-only branch gets `code-reviewer` alone;
  - models are routed cheapest first (`CLAUDE.md`, "Models");
  - `pr-shepherd` moved to Haiku and waits with `scripts/wait_checks.py`.

## Languages and vendored data

- **ADR-0034** (accepted 2026-10-19, built in M25-16): three.js r185 in
  `ui/templates/vendor/three/`.
- **ADR-0035** (amended 2026-11-14, built in M18-03): eight OFL font files.
- **ADR-0045** (accepted 2026-12-01, built in M25-05): five favicons in
  `ui/site_icons/`.
- **ADR-0042** (accepted 2026-11-30): Playwright, CI-only.
- **ADR-0051** (accepted 2026-12-13): TypeScript under `web/`.
- **`make test-fast`** is the ~10-minute loop (owner, 2026-11-09).
- **`make ci`**'s target list was settled in M15-21.

## Harness (`CLAUDE.md`)

- **`precommit_gate.py`** was unregistered on 2026-10-17 (owner): pre-commit's
  ruff and CI's `make lint` are the gate. The script stays on disk until
  the owner removes it.
- **The conductor may write to the backlog and ADRs** from the shell since
  2026-10-17.
- **#543** added the guard's refusal of `HOME=`, `PWD=`, `OLDPWD=` and
  `CDPATH=`. The remaining bypasses were documented and left open by the
  owner on 2026-11-13.
- **Opus 5.5 was the pinned model for all agents** until 2026-12-14. Each
  review on #34 used about 30K tokens, and the top-level docs measured about
  160K tokens on 2026-10-21.

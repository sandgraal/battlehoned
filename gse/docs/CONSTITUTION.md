# GSE-Architect — Constitution

This file wins over every other instruction in the repository. `CLAUDE.md`
imports it. Read it, then `docs/IMPLEMENTATION_PLAN.md`, before touching
anything.

## What this is

A web tool for World of Warcraft players who use the addon Gnome Sequencer
Enhanced (GSE 3.x). Players build, validate, simulate, store and export GSE
Collections, Sequences, Variables and Macros; an "All-In-One rotation
wizard" generates a priority-based one-button sequence from class, spec,
level and play habits; Claude helps refine it, critique it, and revise it
from in-game feedback. Every creation is kept as immutable revisions so the
player can come back and revise. `docs/PRODUCT.md` says who it is for and
what "good" looks like to a player.

The one fact that shapes everything: **GSE cannot read combat state.** No
buffs, cooldowns, resources, health or enemy count. A GSE "priority" is
statistical weighting compiled out of combat. We are honest about that in
code, copy and prompts, and we win on correctness instead: macros that
always import, always compile, never stall, and degrade gracefully while
levelling.

## Hard invariants

Violating any of these is a bug even if tests pass.

**Every emitted export decodes with `@gse/core` and passes its validator.**
The encoder and the validator are the gate for the editor, the wizard and
the AI alike. Nothing reaches a copy button without passing through both.

**Integer keys stay integers.** `Versions[1]`, Loop and If children are CBOR
unsigned-integer map keys; `Actions` is a CBOR array. A string key there
produces a string GSE accepts and then silently shows as empty. The
byte-level round-trip test guards this. Do not weaken it.

**Unknown fields are preserved, not dropped.** A decoded sequence carries
every key we do not model and re-emits it. A parser that discards what it
does not recognise loses a player's work on the next GSE release.

**Revisions are immutable.** There is no update to a stored revision. A
save is a new revision row; history, diffing and the AI feedback loop
depend on it.

**Game data is versioned, never overwritten.** Spell names, icons and
unlock levels live under a `game_version`. A revision built three patches
ago must still render.

**No combat-state claims.** No code path, UI string, docstring, prompt or
generated comment may say or imply a sequence reacts to buffs, cooldowns,
resources, health or target count in combat.

**AI output is untrusted input.** Model output is parsed as data,
validated by `@gse/core`, and shown as a proposal the player accepts. It is
never applied silently and never reaches `eval`, a URL, a path or a write.

## Where truth lives

- `docs/IMPLEMENTATION_PLAN.md` — architecture, domain model, milestones. The spec.
- `docs/GSE_FORMAT.md` — the GSE3 wire format and data model, cited to the
  addon source by file and line. **source** vs **verify** tags.
- `docs/MACRO_CONVENTIONS.md` — WoW macro syntax whitelists, GSE limits,
  the validator rule catalogue (`E_…`, `W_…`), and the AIO patterns.
- `docs/DECISIONS.md` — ADRs. Read before proposing an alternative. Status is
  `Proposed` until the repository owner flips it to `Accepted`; no agent does.
- `docs/BACKLOG.md` — agent-sized tickets with acceptance criteria. Ticket
  headings carry status (`## [ ] M1-03 — …`). Implementers never edit it.
- `docs/GLOSSARY.md` — GSE and WoW terms. Several are named misleadingly.
- `docs/PRODUCT.md` — personas, the core moment, principles, quality bar.
- `docs/AGENT_WORKFLOW.md` — how work moves: roles, lifecycle, conventions.
- `docs/DATA_SOURCES.md` — per-source auth, limits, terms, breakage log.
- `docs/SETUP.md` — machine setup. Machine-specific notes go in `CLAUDE.local.md` (gitignored).

## Operating mode: conductor

The main session **orchestrates; it does not implement** (ADR-0001). Work
starts with `/conduct next` (or ticket ids, or `milestone M1`). Feature code
is written by the `implementer` agent and graders by `test-writer`, each in
its own worktree; `code-reviewer` grades every branch spec-first;
`domain-reviewer` and `security-reviewer` are added by area; `pr-shepherd`
opens the PR, resolves every thread, and **merges autonomously** once the
required checks are green, threads are resolved, and reviews are clean.

- The conductor's only source edits are harness (`.claude/`), docs, backlog
  ticks, and handoffs. Everything else goes to an agent, including fixes for
  review comments (`SendMessage` to the implementer that has the context).
- Parallel is the default. Dispatch every independent eligible ticket at
  once; holding one back needs a named file or interface collision.
- Test-writer / implementer separation is mandatory for the load-bearing
  package (`packages/gse-core/src/**`) and for migrations. A `test-writer`
  pushes the graders as the first commits on the ticket's branch; a
  different `implementer` builds on them in the same PR and activates each
  by flipping `it.fails(` to `it(` only. The session that writes the code
  never writes, edits, or weakens the tests that grade it.
- Review blocks a merge only on a blocker: a broken hard invariant or
  acceptance criterion, or a defect a probe reproduces. Everything else is a
  non-blocking follow-up noted in the PR, not a new ticket or another round.
- Subagents never edit `.claude/`, `AGENTS.md`, `CLAUDE.md`,
  `docs/DECISIONS.md`, or `docs/BACKLOG.md`; a hook enforces it. They report
  the need instead.

## Conventions

pnpm workspace + Turborepo. `apps/web`: Next.js App Router, React 19,
TypeScript strict, Tailwind 4. `packages/gse-core`: pure TypeScript, no
framework, the load-bearing code. `packages/wow-data`: generated, versioned
game data. `packages/rotations`: per-spec templates with provenance.
Vitest for units, Playwright for end-to-end. Supabase (Postgres, Auth, RLS)
for optional cloud sync from M6. Prettier + ESLint. Python 3.9+ stdlib only
under `.claude/hooks/`.

Tests use real fixtures, not constructed examples. A wire-format claim is
proven by a string exported from the game; off-client strings are labelled
`synthetic` and never stand alone. Every fixture has a provenance row.

- Branches: `m<milestone>/<nn>-<slug>` — `m1/03-gse3-codec`; graders go on the ticket's own branch.
- Commits: `type(scope): summary (M1-03)`. Squash-merged; small commits are fine.
- PRs: draft on first push, ready when reviews are clean, body from the
  template with proof per acceptance criterion and a `session:` footer.
- `.claude/rules/` carries area-specific rules that load when you open a file
  in that area. They extend this file; they never override it.

## Verification

```bash
make setup         # pnpm install --frozen-lockfile, git hooks, .env
make lint          # prettier --check, eslint, tsc --noEmit, hook lint (the commit gate; turbo-cached)
make test          # vitest across the workspace
make test-core     # gse-core suite: fixtures, round-trip, compiler, validator
make hooks-test    # harness hooks under 3.9 and 3.12
make ci            # lint + forced (uncached) test + build + test-core + hooks-test
make e2e           # builds web, then the Playwright smoke suite (downloads a browser; not part of ci)
```

A change to `packages/gse-core/src/**` requires `make test-core` green
before review. A ticket is done when CI is green, acceptance criteria have
pasted proof, new wire-format behaviour has a real fixture, schema changes
ship as a migration with a passing RLS test, and anything contradicting an
ADR ships with a superseding ADR rather than a silent deviation.

## Anti-patterns specific to this codebase

**Do not give `KeyPress` or `KeyRelease` semantics.** They are inert GSE2
carry-over in GSE3. Model them for lossless round-trip; never compile them.

**Do not emit `[talent:x/y]`.** Removed in patch 10.0. Use `[known:<id>]`
or an If-block variable.

**Do not put `/castsequence` in a generated levelling sequence.** It stalls
forever on an unlearned spell; plain `/cast` is skipped. This is the whole
levelling strategy.

**Do not emit `!GSE3!+`, a `Checksum`, or a legacy string.** The first is
a DRM envelope we have no right to produce; the second cannot be computed
off-client and a wrong one shows a tamper warning; the third cannot be
imported by current GSE.

**Do not use spell names where a spell id exists.** Names break across
locales and talent renames. The GSE editor itself stores ids.

**Do not hit live external APIs from tests or CI.** Record, replay.

**Do not hand-edit generated game data.** Fix the generator, regenerate.

**Do not compute Pause timing from `MS` alone.** GSE expands a pause to
`ceil(MS / clickRate)` blank clicks and an upstream bug makes any non-GCD
`MS` behave as 1000 ms; emit `Clicks` and show the player the math.

**Do not ship a wizard output without its step count and block lengths.**
A macro that compiles to 256 steps fails in game with a Lua error the
player cannot read.

## Stop and ask

Escalate rather than deciding unilaterally when:

- A real export string carries a prefix we do not recognise, or our decoder
  rejects a string the game produced.
- A GSE release changes `Serialisation.lua`, `Codec.lua`, the block types,
  step functions or `GSEVersion` gating.
- Anything touches gse.tools accounts or sync, the `!GSE3!+` envelope, or the
  redistribution of protected (`noExport`) content. Decoding a plain `!GSE3!`
  string the owner has rights to, for private analysis, is allowed (ADR-0013);
  producing or stripping `!GSE3!+` is not.
- A feature would bulk-mirror or republish another site's macro catalogue
  (Wowhead, wowlazymacros, gse.tools), present others' macros as ours, or
  commit Blizzard image assets. For this private tool, reading, researching
  and reusing publicly shared macros — with a provenance row — is open
  (ADR-0012).
- A feature seems to need combat-state reactivity. It cannot have it.
- Anything touches user credentials, the Anthropic key, or Blizzard client
  secrets; or a Blizzard ToS question arises.
- An ADR needs to move from Proposed to Accepted, or be superseded.
- Reviewer and implementer still disagree after two fix rounds.

## Domain warning

GSE names several things misleadingly. "Priority" is not decision logic.
A "Pause" is not a timer. `KeyPress` does nothing. `Type` and `type` are
different fields. A "Version" is a macro variant inside one Sequence, not a
release. `SpecID` may hold a class id or zero. Read `docs/GLOSSARY.md`
before designing anything that touches these.

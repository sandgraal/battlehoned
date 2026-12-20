# Developer guide

The [`README.md`](../README.md) is for players. This is the entry point for anyone working
on the code. Read [`AGENTS.md`](../AGENTS.md) — the constitution — first; it wins over every
other instruction in the repository.

## Where truth lives

| Read this | For |
|---|---|
| [`AGENTS.md`](../AGENTS.md) | The constitution: hard invariants, operating mode, conventions |
| [`CLAUDE.md`](../CLAUDE.md) | Claude Code specifics: entry points, harness, hooks, machine notes |
| [`docs/IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | Architecture, domain model, milestones — the spec |
| [`docs/ROADMAP.md`](ROADMAP.md) | Where the project is going: milestones M8+ |
| [`docs/GSE_FORMAT.md`](GSE_FORMAT.md) | The GSE3 wire format and data model, cited to the addon source |
| [`docs/MACRO_CONVENTIONS.md`](MACRO_CONVENTIONS.md) | WoW macro rules, GSE limits, the validator catalogue, AIO patterns |
| [`docs/PRODUCT.md`](PRODUCT.md) | Personas, principles, the quality bar |
| [`docs/GLOSSARY.md`](GLOSSARY.md) | GSE and WoW terms that are named misleadingly |
| [`docs/DECISIONS.md`](DECISIONS.md) | Architecture decision records |
| [`docs/BACKLOG.md`](BACKLOG.md) | Agent-sized tickets with acceptance criteria |
| [`docs/COMPETITIVE_LANDSCAPE.md`](COMPETITIVE_LANDSCAPE.md) | The GSE ecosystem: incumbents, the addon, what we can leverage |
| [`docs/DATA_SOURCES.md`](DATA_SOURCES.md) | Per-source auth, limits, terms, breakage log |
| [`docs/AGENT_WORKFLOW.md`](AGENT_WORKFLOW.md) | How work moves: roles, lifecycle, guardrails |
| [`docs/SETUP.md`](SETUP.md) | Machine setup (machine-specific notes go in gitignored `CLAUDE.local.md`) |

## How this repository is built

A conductor session orchestrates; it does not implement (ADR-0001). Specialised agents —
`implementer`, `test-writer`, `code-reviewer`, `domain-reviewer`, `security-reviewer`,
`pr-shepherd` — build, grade, review and ship in isolated git worktrees. PRs merge
autonomously behind required checks and an independent review. Hooks under `.claude/hooks/`
enforce the boundaries and are tested on Python 3.9 and 3.12. Start with `/conduct next`.

## Stack

pnpm + Turborepo workspace · Next.js App Router · React 19 · TypeScript strict · Tailwind 4
· Vitest · Playwright · Anthropic SDK (server-side) · Vercel (hosting) · Supabase (optional
cloud, deferred).

- `packages/gse-core` — the load-bearing, framework-free package: codec, validator,
  compiler, schemas. Every emitted export decodes and validates here.
- `packages/wow-data` — generated, versioned game data (spells, specs, icons).
- `packages/rotations` — per-spec templates with provenance, plus the corpus/benchmark.
- `packages/ui-tokens`, `packages/eslint-config`, `packages/typescript-config` — shared.
- `apps/web` — the editor, wizard, workspace, AI routes and local (IndexedDB) store.

## Verification

```bash
make setup         # pnpm install --frozen-lockfile, git hooks, .env
make lint          # prettier --check, eslint, tsc --noEmit, hook lint (the commit gate)
make test          # vitest across the workspace
make test-core     # gse-core suite: fixtures, round-trip, compiler, validator
make hooks-test    # harness hooks under 3.9 and 3.12
make ci            # lint + forced test + build + test-core + hooks-test
make e2e           # builds web, then the Playwright smoke suite
```

A change to `packages/gse-core/src/**` requires `make test-core` green before review.

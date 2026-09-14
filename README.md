# GSE-Architect

A web tool for World of Warcraft players who use **Gnome Sequencer Enhanced (GSE 3.x)**: build, validate, simulate, store and export GSE Collections, Sequences, Variables and Macros; generate an All-In-One rotation from class, spec and level with a wizard that knows what unlocks when; keep every version; refine with AI that respects what GSE can and cannot do.

**Preview:** <https://sandgraal.github.io/GSE-Architect/> — GitHub Pages hosts the static export of the app only; the AI routes added in M5 need a server (Vercel).

**Status:** M0 · foundation. The harness, spec and backlog are in place; the code scaffold is the first ticket agents pick up.

## What makes it different

- **Exports that import.** `!GSE3!` strings produced from the real wire format (CBOR → raw DEFLATE → Base64), integer keys intact, validated against the 255-character and 255-step limits before the copy button lights up.
- **Levelling that never stalls.** Plain `/cast <spellID>` priority lines ordered by value, with the unlock level on every line. No `/castsequence` traps.
- **History you can come back to.** Every save is an immutable revision with a structural diff.
- **Honest AI.** Claude explains, adapts to how you play, critiques against a rule catalogue, and turns "it stalled at level 23" into a proposed next revision. It never claims GSE reads buffs or cooldowns, because it cannot.

## Documentation

| Read this | For |
|---|---|
| [`AGENTS.md`](AGENTS.md) | The constitution: invariants, operating mode, conventions |
| [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) | Architecture, domain model, milestones |
| [`docs/GSE_FORMAT.md`](docs/GSE_FORMAT.md) | The GSE3 wire format and data model, cited to the addon source |
| [`docs/MACRO_CONVENTIONS.md`](docs/MACRO_CONVENTIONS.md) | WoW macro rules, GSE limits, the validator rule catalogue, AIO patterns |
| [`docs/PRODUCT.md`](docs/PRODUCT.md) | Personas, principles, the quality bar |
| [`docs/GLOSSARY.md`](docs/GLOSSARY.md) | GSE and WoW terms that are named misleadingly |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture decision records |
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | Agent-sized tickets with acceptance criteria |
| [`docs/DATA_SOURCES.md`](docs/DATA_SOURCES.md) | Per-source auth, limits, terms, breakage log |
| [`docs/AGENT_WORKFLOW.md`](docs/AGENT_WORKFLOW.md) | How work moves: roles, lifecycle, guardrails |
| [`docs/SETUP.md`](docs/SETUP.md) | Machine setup |

## How this repository is built

A conductor session orchestrates; specialised agents implement, grade, review and ship in isolated worktrees; PRs merge autonomously behind required checks and an independent review. Hooks under `.claude/hooks/` enforce the boundaries and are tested on Python 3.9 and 3.12. Start with `/conduct next`.

## Stack

pnpm + Turborepo · Next.js (App Router) · React 19 · TypeScript strict · Tailwind 4 · Vitest · Playwright · Supabase (optional cloud, later) · Vercel · Anthropic SDK (server-side).

GSE is by TimothyLuke; World of Warcraft is a trademark of Blizzard Entertainment. This project is not affiliated with either.

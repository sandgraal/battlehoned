# gse/ — GSE-Architect, folded into wowlab

This directory is the whole of `sandgraal/GSE-Architect` (archived 2026-12-20),
imported with its history by a subtree merge of its `main` at `d039d4d`
(112 commits). The imported commits are the import merge's second parent and
use paths without the `gse/` prefix, so a file's history is
`git log <import-merge>^2 -- packages/gse-core/src/<file>` (the merge is the
commit titled "chore(gse): import GSE-Architect with its history under gse/").
`git blame` on a file under `gse/` already follows into that history.

It is held under ADR-0056 (Proposed): **kept, not shipped.** Nothing here is
built, tested or deployed by wowlab's CI, and wowlab's own rules
(`AGENTS.md`, ADR-0051) still govern everything outside this directory.

## What is here

| Path | What it is | Worth to wowlab |
|---|---|---|
| `packages/gse-core` | GSE 3.x codec (CBOR, DEFLATE, base64), compiler, click simulator, 45-rule validator (`E_…`/`W_…`) | The encoder, compiler and validator have no Python counterpart. wowlab's `sharestring` only reads `!GSE3!`. |
| `packages/gse-core/fixtures` | Real-derived GSE 3.3.33 captures with provenance rows | Can close wowlab's L8 gap for `!GSE3!` once each goes through `scripts/lab_capture.py` |
| `packages/rotations` | Per-spec templates or honest notes for all 40 specs, with provenance | Input to the keybind and macro advice pages |
| `packages/wow-data` | Versioned spell and unlock-level data and its generators | Overlaps wowlab's own build-keyed game data (L5) |
| `apps/web` | The Next.js editor and AIO rotation wizard | A candidate page for `web/`, if ported |
| `docs/` | `GSE_FORMAT.md`, `MACRO_CONVENTIONS.md`, `GLOSSARY.md`, ADRs, backlog, product notes | Reference. `docs/CONSTITUTION.md` was its `AGENTS.md`, renamed so Claude Code does not load it as a rule file inside wowlab. |

## What was left out of the tree

GSE-Architect's agent harness (`.claude/`, `CLAUDE.md`, `tests/harness/`,
`scripts/`, `.githooks/`, `ruff.toml`, `.worktreeinclude`) and its GitHub
settings (`.github/`). wowlab has its own harness and CI; two of each in one
repository would contradict each other. They remain in the imported history.

## Running it

Needs Node 24 and pnpm 12 (`gse/.nvmrc`, `gse/package.json`):

```bash
cd gse
pnpm install --frozen-lockfile
pnpm --filter @gse/core test     # 1,806 tests pass on import
pnpm --filter @gse/rotations test
```

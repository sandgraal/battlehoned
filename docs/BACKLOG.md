# Backlog — M0 to M14

Agent-sized tickets. Each is independently reviewable and has a verifiable acceptance criterion. Dependencies are explicit; anything with no unmet dependency can be worked in parallel.

Estimates assume one agent per ticket. `S` = under half a day, `M` = about a day, `L` = multiple days.

**Status lives in the heading:** `## [ ] M1-03 — …` is open, `## [x] …` is done. A ticket also counts as done when a merged PR title carries its id in parentheses. Implementers never edit this file; the conductor ticks headings in a batched `docs(backlog)` PR. Load-bearing tickets (`packages/gse-core/src/**`, migrations) get their graders from a `test-writer` as the first commits on the ticket's own branch; a different `implementer` then builds on them in the same PR (ADR-0001, amendment 2026-09-14). The M1 grader tickets with a `T` suffix (`M1-03T`, **[TEST]**) predate that and are merged. *Hardening notes* under a ticket are non-blocking: they are not graders and not a checklist to satisfy. The implementer reads them and the review probes each once; a note a probe shows broken is a blocker like any other reproduced defect. Tickets marked **owner** need the repository owner for credentials, real captures, or a decision.

---

# M0 — Foundation

## [x] M0-01 — Agent harness, constitution and documentation seed
**Size:** L · **Depends on:** nothing

`.claude/` (agents, skills, rules, hooks, settings), `tests/harness/`, `AGENTS.md`, `CLAUDE.md`, `docs/{IMPLEMENTATION_PLAN,GSE_FORMAT,MACRO_CONVENTIONS,PRODUCT,GLOSSARY,DECISIONS,DATA_SOURCES,AGENT_WORKFLOW,SETUP,BACKLOG}.md`, `.github/` templates and workflows, `scripts/`, `.githooks/`.

**Acceptance:** hook tests green on Python 3.9 and 3.12; frontmatter check green; `AGENTS.md` under 200 lines; `README.md` links to the docs.

*Done by the conductor in the first PR.*

---

## [x] M0-02 — Workspace scaffold and CI
**Size:** L · **Depends on:** M0-01

pnpm workspace + Turborepo per `docs/IMPLEMENTATION_PLAN.md` §11: root `package.json` (pnpm 12, node ≥ 24, scripts `dev|build|lint|typecheck|test|format|format:check`), `pnpm-workspace.yaml`, `turbo.json`, `.prettierrc`, `.env.example`, `Makefile` with `setup lint format typecheck test test-core hooks-test ci` (wrapping pnpm and the two `uv run … pytest tests/harness` lines; `make lint` also runs `uvx ruff check .claude/hooks tests/harness` and `uvx mypy --python-version 3.10 --strict .claude/hooks`). `packages/typescript-config`, `packages/eslint-config`. `packages/gse-core` with Zod schemas for the GSE3 model from `docs/GSE_FORMAT.md` §2 (passthrough, `Type`/`type` distinct, integer-keyed `Map`s), `src/index.ts` exporting `decode`, `encode`, `compile`, `validate`, `simulate`, `scanDependencies`, `contentHash` as `NotImplementedError("M1-xx")` stubs, one passing schema test, `tests/review/README.md`, `fixtures/README.md` with the index table header. `packages/wow-data` with `src/specs.ts` (the 40-entry spec → class table) and a test. `packages/rotations` with the template schema (Zod) and one placeholder. `packages/ui-tokens` with class colours and a contrast test. `apps/web` Next.js App Router, Tailwind 4, dark tokens, a landing page rendering the spec table from `@gse/wow-data`, one Vitest test, one Playwright smoke test. `.github/workflows/ci.yml` jobs named exactly as `.github/rulesets/main.json` requires. Vitest/ESLint/tsc exclude `.claude/worktrees`.

**Acceptance:** fresh clone → `make setup && make ci` green; `pnpm --filter web build` succeeds; `pnpm --filter web dev` serves the landing page listing 40 specs; CI shows the six named checks green on the PR; `pnpm exec playwright test` passes headless.

---

## [x] M0-03 — Repository settings, required checks, secrets
**Size:** S · **Depends on:** M0-02 · **owner** (repo admin, API key)

Run `scripts/bootstrap-github.sh` (squash-only, ruleset from `.github/rulesets/main.json`, secret scanning and push protection, Dependabot, labels). Add the `ANTHROPIC_API_KEY` repository secret so `claude.yml` (the `@claude` responder) runs.

**Acceptance:** `gh api repos/sandgraal/GSE-Architect/rulesets` shows `main` active with six required checks; a test PR shows all six as required; an `@claude` mention in a PR comment gets a reply.

---

## [x] M0-04 — Real GSE export captures
**Size:** S · **Depends on:** M0-01 · **owner** (in-game captures)

From a current GSE (3.3.x) client: export at least one Sequence containing every block type (Action, Repeat, Pause in MS and in Clicks, Loop with each step function, If, Embed), one Collection with a sequence + variable + macro, one standalone Variable, one standalone Macro, and one legacy pre-3.2.28 string from a public forum post (URL recorded). Add each with `/fixture` (author rewrite allowed). Record GSE version and WoW build.

**Acceptance:** ≥ 5 fixtures under `packages/gse-core/fixtures/` with index rows; every `!GSE3!` fixture decodes with the Python reference in `docs/GSE_FORMAT.md` §1.4; the **verify** items in `docs/GSE_FORMAT.md` §8 that a capture can settle are updated with dates.

**Note (2026-09-16):** Done — 5+ real fixtures landed (PR #94), the real Collection via M1-12 (PR #95), and §8 verify items settled with dates (Checksum-on-export, block grammar, GSE 3.3.33 / WoW build 12.1.0.69814). The **legacy pre-3.2.28 string is a documented opportunistic gap**: a real legacy export is not reasonably sourceable today — the format was retired in April 2025 (GSE 3.2.28), it has no searchable prefix (anonymous AceSerializer→LibCompress→base64 blob), and the macro-sharing forums that carried them are login-walled or discussion-only. The legacy decode path stays proven by M1-04 + M1-04T graders + §1.6; add a real capture if one ever surfaces.

---

## [x] M0-07 — Pages workflow hygiene
**Size:** S · **Depends on:** M0-06

Follow-ups from the M0-06 review that were not in the merged PR (Pages is live, so none is urgent): drop `enablement: true` and the `pages: write` grant from the `build` job of `.github/workflows/pages.yml` (the site exists now, and `configure-pages` documents that enablement needs a token other than `GITHUB_TOKEN`); add `include-hidden-files: true` to `upload-pages-artifact` so the tracked `apps/web/public/.nojekyll` actually ships, or delete that file and say why in `docs/SETUP.md`; derive the base path from `configure-pages`' `base_path` output instead of repeating `/GSE-Architect` in three places; add `out` to `apps/web/tsconfig.json` `exclude`. Keep `workflow_dispatch` removed (owner decision, PR #10). Reword the `scripts/bootstrap-github.sh` Pages comment so the script is the primary enable path.

**Acceptance:** `actionlint` clean; `GITHUB_PAGES=true pnpm --filter web build` unchanged; the next push to `main` deploys green and `https://sandgraal.github.io/GSE-Architect/.nojekyll` returns 200.

---

## [x] M0-06 — GitHub Pages static preview of the web app
**Size:** S · **Depends on:** M0-02

Publish `apps/web` as a static export to GitHub Pages on every push to `main`, so the landing page (and, through M4, the whole local-first app) can be viewed without a server. `next.config.ts`: `output: "export"`, `images.unoptimized`, and `basePath`/`assetPrefix` `/GSE-Architect` **only when** `GITHUB_PAGES=true` (local dev, Playwright and Vercel stay unaffected); `trailingSlash: true` so nested routes resolve on Pages. `.github/workflows/pages.yml`: trigger on `push` to `main` and `workflow_dispatch`; job permissions `contents: read`, `pages: write`, `id-token: write`; steps: checkout (SHA-pinned), pnpm + node from `.nvmrc`, `pnpm install --frozen-lockfile`, `GITHUB_PAGES=true pnpm --filter web build`, `actions/configure-pages` with `enablement: true`, `actions/upload-pages-artifact` from `apps/web/out`, `actions/deploy-pages`; `concurrency: pages` with `cancel-in-progress: false`. Add a Pages-enable call (`build_type: workflow`) to `scripts/bootstrap-github.sh` as the owner fallback if `enablement: true` lacks permission. `.nojekyll` in the export. README gains the preview URL and a one-line note that Pages hosts the static preview only (AI routes from M5 need Vercel). `docs/SETUP.md` notes the private-repo plan requirement.

**Acceptance:** `GITHUB_PAGES=true pnpm --filter web build` produces `apps/web/out/index.html` referencing assets under `/GSE-Architect/`; the plain `pnpm --filter web build` and `pnpm --filter web exec playwright test` still pass unchanged; `actionlint` clean; after merge the `Deploy to GitHub Pages` run is green and `https://sandgraal.github.io/GSE-Architect/` renders the landing page with 40 spec rows (or the run reports the plan/enablement error verbatim for the owner).

---

## [x] M0-05 — Competitive look: WLM GSE Builder and gse.tools
**Size:** S · **Depends on:** M0-01

Open `tools.wowlazymacros.com/gse-builder` and `gse.tools` in a browser; record what each validates, previews, stores and exports; what they get wrong against `docs/GSE_FORMAT.md`; and what we must match to be credible. Output `docs/COMPETITIVE_LANDSCAPE.md` and any additions to the `docs/PRODUCT.md` "Later, on purpose" list. No scraping; screenshots described, not committed.

**Acceptance:** the document exists with a feature matrix, three "must match" items and three "we do better" items, each tied to a ticket or a plan section.

---

# M1 — gse-core (load-bearing)

## [x] M1-01T — Graders: schema and lossless round-trip [TEST]
**Size:** M · **Depends on:** M0-02

Vitest `it.fails` graders for `packages/gse-core/src/schema/`: every object in `docs/GSE_FORMAT.md` §2–4 parses from the documented Lua shapes; unknown keys at every level survive parse → serialise; `Type`/`type` distinct; `Versions` sparse-map preserved; block union discriminates on `Type`; MetaData context keys typed as version numbers; invalid `SpecID` rejected with `E_SPECID_INVALID`.

**Acceptance:** `make test-core` shows the new file's tests as expected failures, 0 errors; report lists stubs.

## [x] H-01 — Shell guard tripwire gaps and harness review boundary
**Size:** S · **Depends on:** M0-03 (owner)

The shell guard is a tripwire, not a security boundary (owner decision, 2026-09-14, PR #25). The PR #25 security review found these gaps; main has them too:
- `python -c`, `node -e`, `perl -e` and heredoc-fed interpreters can write any path;
- `awk 'BEGIN{print > "AGENTS.md"}'` redirections are not inspected;
- `xargs -I{} cp {} AGENTS.md` puts the write target in the replacement string.

For each, either refuse the known interpreters when their script names a protected path, or document the gap as accepted.

**Owner steps (the real boundary):**
- apply the branch ruleset (`scripts/bootstrap-github.sh`, M0-03);
- add CODEOWNERS entries requiring owner review on `.claude/**`, `AGENTS.md`, `CLAUDE.md`, `docs/DECISIONS.md` and `docs/BACKLOG.md`;
- enable "require review from Code Owners" in the ruleset.

**Acceptance:** each gap has a test or a documented decision in `CLAUDE.md` "Known hook gaps"; the ruleset and CODEOWNERS are applied by the owner.

## [x] M1-01 — Schema and lossless model [IMPL]
**Size:** M · **Depends on:** M1-01T (graders merged)

Implement the schemas and model helpers to flip every M1-01T grader.

**Hardening notes** (non-blocking; from the M1-01T security re-review, PR #14, findings L-B and L-C; formerly M1-01T2). `code-reviewer` probes these once against the implementation:
1. A seam that pollutes `Object.prototype` with any key and then throws is still caught: compare a full `Object.getOwnPropertyNames(Object.prototype)` snapshot before and after.
2. `W_PROTO_KEY_DROPPED` through `parseWithFindings` for a catch-all key holding an array whose element owns `__proto__` (`MetaData.Arr.0.__proto__`), and in a Collection at `Sequences.<name>.MetaData.TOC.__proto__`, `Variables.<name>.FutureKey.__proto__`, `Macros.<name>.FutureKey.__proto__` and an If false branch (`Versions.1.Actions.<n>.2.0.__proto__`).
3. ADR-0011 third amendment: `@gse/core` exports `cloneModel` and `mergeModel`. With both polluting payloads (`__proto__` and `constructor.prototype`) their results are ordinary objects, the `Object.prototype` snapshot is unchanged, and a model keeping a `constructor` member round-trips.

**Acceptance:** all M1-01T graders flipped to `it(`; `make test-core` green; no other test file changed; `@gse/core` exports `cloneModel` and `mergeModel` (ADR-0011 third amendment).

---

## [x] M1-02T — Graders: CBOR codec [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/cbor.ts`: integer map keys encoded as major-0 (byte inspection); JS arrays encode as CBOR arrays and `Map`s always as maps, including gapless integer keys (array normalisation is M1-03's job, `docs/GSE_FORMAT.md` §8); strings as major-2 byte strings; decoder accepts major-3; depth limit 100 rejects deeper with a typed error; size caps; the §9 decode rules (item cap, trailing bytes, duplicate and invalid keys, forbidden items, truncation, views, encoder refusals); round-trips of hand-authored synthetic payloads. GSE's own `spec/seqdelta_cbor_fixtures.lua` is cited as structural evidence only and never copied (the repository is All Rights Reserved). *Text corrected 2026-09-14 to match the rulings in #18 and #28.*

**Acceptance:** as M1-01T.

## [x] M1-02 — CBOR codec [IMPL]
**Size:** M · **Depends on:** M1-02T (graders merged), M1-01

**Hardening notes** (non-blocking; from the M1-02T security re-review, PR #16; formerly M1-02T2). The security review of this ticket probes these once against the implementation:
1. Duplicate-key detection is not quadratic: `ba 00 01 ff ff` + 131,071 distinct uint32 keys (`1a …` + `f6`), and the same with five-character ASCII hex byte-string keys (`45 …` + `f6`), each decode to `size === 131071` in under 500 ms.
2. The item cap is counted during decode: `9a 00 04 00 10` + 262,145×`f6` + `f7` + 14×`f6` → `CborItemLimitError { limit: 262144 }`.
3. No 32-bit shift in the length reader: `5b 00 00 00 01 00 00 00 02 61 62 63`, `9b 00 00 00 01 00 00 00 01 01` and `bb 00 00 00 01 00 00 00 01 01 01` → `CborDecodeError`; `5b 00 00 00 00 00 00 00 02 61 62` → `"ab"`.
4. The encoder never writes what the decoder refuses: `encodeCbor(2**53)`, `encodeCbor(-(2**53))`, a Map key `2**53` or `Infinity` → `CborError`; `new Array(262_144).fill(null)` → `CborItemLimitError` (262,143 encodes); `maxBytes`/`maxItems` of `Infinity` → `TypeError`.
5. `docs/GSE_FORMAT.md` §9 allows comparing a huge declared count (`9a ff ff ff ff`, `ba ff ff ff ff`, `9b 00 1f …`) with `maxItems` up front. If a merged grader in `cbor.test.ts` refuses `CborItemLimitError` there, report it as `BLOCKED:`; do not edit the grader.

**Acceptance:** all M1-02T graders flipped; `make test-core` green.

---

## [x] M1-03T — Graders: `!GSE3!` codec [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/gse3.ts`: `decode` strips exactly six prefix chars; raw DEFLATE (no zlib header) accepted and produced; standard padded Base64; every fixture in `fixtures/` (real and synthetic) decodes → encodes → decodes to structural equality; `!GSE3!+` throws `ProtectedContentError` and is never re-emitted; `!GSE9!` throws `UnknownPrefixError` naming the prefix; a legacy-looking string with no prefix routes to the legacy decoder or throws when that is not yet implemented; emitted `GSEVersion` is numeric `> 3200`; `Checksum` never emitted; `Dependencies` populated and sorted; input size and inflated size caps.

**Acceptance:** as M1-01T.

## [x] M1-03 — `!GSE3!` codec [IMPL]
**Size:** M · **Depends on:** M1-03T (graders merged), M1-02, M1-07 (encode populates `Dependencies` with the scanner)

**Hardening notes** (non-blocking; from the M1-03T security re-review, PR #17; formerly M1-03T2). The security review of this ticket probes these once through `decode()`:
1. CBOR depth: 98 nested arrays under an unknown key decode; 99 and 1,000 throw `CborDepthError { limit: 100 }` in under 1 s.
2. The `__proto__` and `constructor` → `prototype` payloads in MetaData, `Versions.1`, a Loop child, `MetaData.TOC` and `ArchitectList.items.1` leave the `Object.prototype` snapshot unchanged; `constructor` stays own data; JSON and `structuredClone` copies have `Object.prototype` as prototype.
3. `W_PROTO_KEY_DROPPED`, with the exact path and sibling keys kept, at every depth (ADR-0011 second amendment): Loop and If blocks, the If false branch, `KeyPress.0`, `KeyRelease.0`, `InbuiltVariables`, version and MetaData catch-alls and arrays in them, `EnforceCompatability`, `ManualIntervention`, `Dependencies`, an unknown block `Type` and its payload, Collection members (MetaData, TOC, Loop child), Variable and Macro members, standalone Variable and Macro exports, the Collection envelope (`$envelope.__proto__`, `docs/GSE_FORMAT.md` §9), and a text-string (major 3) `__proto__` key.
4. Item cap boundary: exactly 262,144 items decode; 262,145 throw `CborItemLimitError { limit: 262144 }`.
5. `UnknownPrefixError` for `!GSEzzz!` with a near-1 MiB body and for `!GSE3x!`: `prefix` exact, message under 200 characters.
6. `!gse3!`, `!Gse3!`, `!GSe3!`, `!gse3!+…`, a space-led `!gse3!`, `!GSE3`, `!GSE!` and `!GSE1234!` are `MalformedExportError`, never `LegacyDecodeError`, `UnknownPrefixError` or `ProtectedContentError`.
7. `!GSE3!` + 10 MiB throws `SizeLimitError` in under 50 ms and 1 MiB hostile inputs fail in under 500 ms; protected content nested in a member's `MetaData.Help` is refused; a duplicate text-string `Name` key is refused.

**Acceptance:** all M1-03T graders flipped; `make test-core` green; the example string in `docs/GSE_FORMAT.md` §1.4 round-trips.

---

## [x] M1-04T — Graders: legacy decoder [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/legacy/`: 6-bit alphabet decode (index 0 = `a`, `(`/`)` at 62/63 **verify**); LibCompress method byte dispatch (`\001` store, `\002` LZW, `\003` Huffman) with output caps; AceSerializer-3.0 token parser (`^1`, `^S`, `^N`, `^T`, `^t`, `^B`, `^b`, `^Z`, `^^`) round-tripping the GSE2 sample macros' structure; a GSE2 `MacroVersions` record decodes and is reported as `legacy-gse2` with a conversion hint, not silently promoted.

**Acceptance:** as M1-01T.

## [x] M1-04 — Legacy decoder [IMPL]
**Size:** L · **Depends on:** M1-04T (graders merged), M1-01

**Hardening notes** (non-blocking; from the M1-04T round-2 re-reviews, PR #24; formerly M1-04T2). The security review of this ticket probes these once against the implementation:
1. **`__proto__` at every depth of the legacy-gse3 conversion.** No converted node has an own `__proto__` and the `Object.prototype` snapshot is unchanged. `W_PROTO_KEY_DROPPED` at `MetaData.TOC.__proto__`, `WeakAuras.__proto__`, `Versions.1.KeyPress.0.__proto__` and `MetaData.Talents.__proto__`. A `Versions` key `^S__proto__` is a typed `LegacyDecodeError` with no warning.
2. **The item cap counts keys, during the parse.** `^1^T` + 131,072 `^N<k>^B` pairs + `^t^^` throws naming 262144, and 131,071 pairs decode. `"^1" + "^T^t".repeat(262_145) + "^X^^"` names 262144, not `^X`.
3. **§9 numbers and escapes.** `^N1e+20`, `^N-1e+20`, `^N9.007199254740993e15`, `^Sa~` at the end and `^Sa~^N1` throw `AceSerializerError`; `^N1.5e-3` gives 0.0015.
4. **`^F` grammar and uppercase radix prefixes.** `^F^f`, `^F1^f`, `^F^f1`, `^F0x10^f0`, `^F1^f0x10`, `^FNaN^f0`, `^F1^fInfinity`, `^F1^f60` (outside the safe range), `^N0X10`, `^N0B11` and `^N0O7` throw.
5. **Conversion never drops a table entry silently.** An `Actions` key gap (`^N1`, `^N3`), a string key inside `Actions`, `Actions` keys `^N0` or `^N1.5`, and a `Versions` key `^S1` are each a typed `LegacyDecodeError`.
6. **Cap ordering without crashing.** `[...kwkwk(2895), 0xff, 0x00]` and `[...kwkwk(2895), 0xfe, 0x02]` both throw `LegacyOutputCapError`, not the malformed-code error.
7. **Size check before alphabet check.** `"!" + "a".repeat(1_048_576)` and `"-" + "a".repeat(1_048_576)` throw `LegacyInputSizeError`.
8. **Hint length.** A GSE2 record named `"N".repeat(100_000)` gives `conversionHint.length < 200`.
9. The §9 rules recorded on 2026-09-14 for the one-table payload, mixed-key or boolean-key MetaData, and a first LZW code of 256 apply.

**Acceptance:** all M1-04T graders flipped; a real legacy fixture from M0-04 decodes.

---

## [x] M1-05T — Graders: compiler simulator [TEST]
**Size:** M · **Depends on:** M0-02

Hand-written expected step lists (not computed), mirroring current GSE `Storage.lua@942d137` (except Pause `MS`, where the primary result is `ceil(MS / clickRate)` and the upstream result is reported alongside): Sequential 4 children × Repeat 2; Priority 4 children = 10 steps in the documented order; ReversePriority; Random yields a permutation per cycle (Repeat > 1 emits nothing after the first repetition, `W_RANDOM_REPEAT`); Repeat Interval 3 injected every `Interval + 1` compiled steps (positions 1, 5, 9) and into a child Loop but not the parent; Pause 2000 ms at 250 ms = 8 click steps, at 100 ms = 20; `Clicks` honoured, a one-click Pause emits nothing (`W_PAUSE_NOOP`); `GCD` at 0 haste = 6 clicks at 250 ms, fractional clicks floored; `Disabled` blocks take no step and no slot; nested Loop expansion; If reports both branches statically; Embed resolves via a provided lookup and fails with a typed error when missing; implicit outer Loop; block character lengths; `E_STEPS_255` at 256 and not at 255; Priority over [A, Pause{Clicks=4}, B, C, D] = 27 steps (the maintainer's "38" in discussion #1466 does not reproduce from current source). *Text corrected 2026-09-14 to match the rulings in #26.*

**Acceptance:** as M1-01T.

## [x] M1-05 — Compiler simulator [IMPL]
**Size:** L · **Depends on:** M1-05T (graders merged), M1-01

**Acceptance:** all M1-05T graders flipped; `make test-core` green.

---

## [x] M1-06T — Graders: validator rule catalogue [TEST]
**Size:** M · **Depends on:** M0-02

One `it.each` row per rule id in `docs/MACRO_CONVENTIONS.md` §4 with a minimal failing model and a passing control; findings carry `ruleId`, `severity`, `blockPath`, `message`, `fix`; unknown-level context yields no `E_CASTSEQ_UNKNOWN_SPELL` but a warning that level context is missing; the report's `stepCount` and `blockLengths` come from the compiler.

**Acceptance:** as M1-01T.

## [x] M1-06 — Validator [IMPL]
**Size:** L · **Depends on:** M1-06T (graders merged), M1-05

**Acceptance:** all M1-06T graders flipped; every rule id in the doc is implemented and no undocumented id exists (a test greps the doc).

---

## [x] M1-07 — Spell resolver interface and dependency scanner
**Size:** S · **Depends on:** M1-01

`translate/SpellResolver` interface (`nameOf`, `idOf`, `iconOf`, `knownAt(specId, level)`) with an in-memory test implementation; `scanDependencies` with the three GSE patterns and Embed collection; `contentHash` over canonical CBOR.

**Acceptance:** unit tests for each pattern from `docs/GSE_FORMAT.md` §4.1; hash stable across key order.

---

## [x] M1-08 — Collection encode/decode and `inspect` CLI
**Size:** M · **Depends on:** M1-03, M1-07

Collections per `docs/GSE_FORMAT.md` §3 (name-keyed raw tables, `ElementCount`, transitive variable inclusion, refusal of protected members); `scripts/inspect.ts` used by `/fixture` to print kind, GSE version, block types and step functions.

**Acceptance:** collection fixture round-trips; `pnpm --filter gse-core exec tsx scripts/inspect.ts <fixture>` prints the summary.

---

## [x] M1-09 — Lint guardrails against prototype-pollution copy patterns
**Size:** S · **Depends on:** M0-02

ADR-0011 consequence. Add ESLint rules (in `packages/eslint-config`, applied to `apps/web` and `packages/**`) that forbid, for GSE model objects, the copy patterns the M1-01T security review showed replace a prototype or pollute `Object.prototype`: `Object.assign` with a `{}` target, `for…in` key copies into a fresh object, deep-merge libraries (`lodash.merge`, `deepmerge`, `merge-deep` via `no-restricted-imports`), and JSX spread of a whole model object. Also forbid hand-written recursive copies or merges of model objects that assign keys by bracket (`t[k] = …` inside recursion over `Object.keys`/`Object.entries`/`for…of` entries), which pollute through a kept `constructor.prototype` payload (ADR-0011 third amendment); the safe alternative is `@gse/core`'s `cloneModel`/`mergeModel` (M1-01, hardening note 3). Allow object spread, `Object.fromEntries`, `structuredClone`, and `Object.defineProperty`. Each rule message cites ADR-0011 and names the safe alternative.

**Acceptance:** a fixture file under `packages/eslint-config/tests/` containing each forbidden pattern produces exactly one error per pattern and the allowed patterns produce none (`pnpm exec eslint` on the fixture, output pasted); `make lint` green on the whole workspace.

---

## [x] M1-10 — Simulate: per-click attempted/dormant walk
**Size:** M · **Depends on:** M1-05

`@gse/core` `simulate(compiled, { level, knownSpells, clicks }) → SimulationResult`: per click, the `attempted` line(s) and the `dormant` subset (a `/cast <id>` whose spell is not known at the chosen level, silently skipped — the levelling contract), plus a fixed `notModelled` disclosure (cooldowns/buffs/health/resources/enemy count — the honest "what it cannot see" surface, never a claim it reacts). Mirrors `Storage.lua`'s per-click button walk; the Pause walk uses the compiler's clicks (no time from `MS`). Two-author (test-writer graders + a different implementer). Unblocks M2-06, M5-04 and the AI `simulate` tool.

**Acceptance:** graders green; `make test-core` green; the per-click walk cited to the GSE source; no combat-state claim; no timing field.

---

## [x] M1-11 — Accept CBOR-array `MetaData.Talents` from real captures
**Size:** S · **Depends on:** M1-03

A real owner GSE capture serialises an empty `MetaData.Talents` table as a CBOR array, which the `string | record` union rejected — our decoder was refusing a string the game produced (a stop-and-ask, hard invariant). Widen the union to also accept an array (`z.array(z.unknown())`), preserved verbatim and re-emitted as CBOR major 4; the ADR-0011 proto-scrub still covers array items. Two-author. The protected capture itself is not committed (`noExport`); graders use synthetic empty-table inputs.

**Acceptance:** the widened schema decodes the real-shape capture; graders green; `make ci` green; no protected content committed.

## [x] M1-12 — Decode real GSE 3.3.33 collection envelopes (empty groups as CBOR arrays)
**Size:** S · **Depends on:** M1-03, M1-11

Real GSE 3.3.33 collection exports serialise an empty `Variables`/`Macros`/`Sequences` group as an empty CBOR array, which the record schema rejected — our decoder refused a string the game produced (stop-and-ask, hard invariant). Normalise an empty array at those group positions to an empty record (same class as M1-11 Talents), preserving integer keys, unknown fields and a game `Checksum` (preserved on decode, dropped on encode). Two-author. Lands a real owner collection capture as a fixture.

**Acceptance:** genuine 3.3.33 collection captures decode + validate + round-trip; empty groups normalise to `{}`; a non-empty array at a group position is still rejected; graders green; `make ci` green.

## [x] M1-13 — Validator command whitelist: `/script` and `/stopspelltarget`
**Size:** XS · **Depends on:** M1-06

The validator raised `E_UNKNOWN_COMMAND` on `/script` (the `/run` Lua alias) and `/stopspelltarget`, both valid WoW macro commands surfaced by real captures. Add them to the command whitelist and document them in `docs/MACRO_CONVENTIONS.md` §1. Two-author. (A proposed GSEVersion-stamp change was dropped by conductor ruling: stamping 3333 would hard-block clients older than 3.3.33 per §1.8; the 3300 lowest-compatible stamp stays.)

**Acceptance:** `/script` + `/stopspelltarget` no longer raise `E_UNKNOWN_COMMAND`; an unknown command still does; graders green; `make ci` green.

---

# M2 — Editor

## [x] M2-01 — Local-first store and Revision model
**Size:** M · **Depends on:** M1-03, M1-07

Dexie schema per `docs/IMPLEMENTATION_PLAN.md` §9; `saveRevision` deduplicates by `[creationId+contentHash]`; workspace export/import as JSON; no Supabase import anywhere under `apps/web`.

**Acceptance:** unit tests for dedupe, parent linkage, soft delete; an eslint rule or test forbids `@supabase/*` imports in `apps/web` until M6.

## [x] M2-02 — Workspace UI: collections tree and creation CRUD
**Size:** L · **Depends on:** M2-01

## [x] M2-03 — Block editor
**Size:** L · **Depends on:** M2-02, M1-06

All six block types, four step functions, version tabs with routing keys, per-block validation and length, live step count.

## [x] M2-04 — Import box and export panel
**Size:** M · **Depends on:** M2-02, M1-08

Any supported format in; `!GSE3!` out; length vs Discord limits; human-readable wrapper; activation guide; copy disabled while errors exist.

## [x] M2-05 — Revision history and structural diff
**Size:** M · **Depends on:** M2-02

## [x] M2-06 — Click simulator view
**Size:** M · **Depends on:** M2-03

Per-click attempted lines at a chosen level and click rate, dormant lines highlighted, with the model-limits disclosure.

---

# M3 — Game data and rotation templates

## [x] M3-00 — Data-source research: DB2 derivation, Blizzard spell/media endpoints, licensing
**Size:** S · **Depends on:** M0-01

Resolve every **verify** tag in `docs/DATA_SOURCES.md` and the column/join details for "spells for spec S at level N". Output: updated doc with dated evidence, and a sample derivation for one spec checked against known unlock levels.

## [x] M3-01 — wago.tools pipeline
**Size:** L · **Depends on:** M3-00, M0-02

`scripts/build-from-wago.ts` → `data/12.1.0/`; explicit cached fetch; committed output; generator tests.

## [x] M3-02 — Spells-by-spec-by-level and resolver implementation
**Size:** M · **Depends on:** M3-01, M1-07

## [x] M3-03 — Template schema and three hand-authored specs
**Size:** M · **Depends on:** M0-02

Retribution (70), Fury (72), Fire (63) from the GSE sample macros with provenance per line.

## [x] M3-03F — Rotation template follow-ups from the M3-03 reviews
**Size:** S · **Depends on:** M3-03

Non-blocking follow-ups from the final M3-03 reviews (PR #27), trimmed on 2026-09-14 to what a player would notice:

1. **Gated cooldown latency.** Alt-gated cooldowns sit at the lowest Priority weight, so a player may hold Alt for up to 45 clicks (about 11 s) before Avenging Wrath or Avatar casts. Either print "hold Alt for up to N clicks" in the activation guide (from the simulator), or move off-GCD gated cooldowns into the Repeat block. `W_GCD_IN_REPEAT` must keep GCD spells out.
2. **Totals the player sees.** With Repeat injection, M1-05 and M4-02 must show the compiled total, not the Priority-loop count.
3. **Hammer of Wrath grant** (**owner**, M0-04). Confirm with an in-game capture that node 81510 grants 24275; the link is inferred from name and icon.

Nits, folded into whichever template PR comes next: confirm `TraitCurrency` 2800 is spec points and 2801 class points, then drop **verify** from `traitCurrencyId`; stop the levelling-order test depending on the exact `<DB2 name> (level n)` note wording.

Dropped on 2026-09-14: the macro-line scanner and combat-claim regex edge cases (whitespace in `[known: …]`, name-taking pet and equip commands, malformed slash, `=` and `--` lines, `#show` variants, non-Cf blanks in gates, tripwire false positives and misses). Templates are hand-authored and must pass the M1-06 validator export gate (`E_UNKNOWN_COMMAND`, `E_UNKNOWN_CONDITIONAL`), and `domain-reviewer` reads all template prose; the regexes stay tripwires.

**Acceptance:** items 1 and 2 each have a test or a documented decision; `make ci` green.

## [x] M3-04 — Template drafts for remaining specs from SimC APLs (verify)
**Size:** L · **Depends on:** M3-03, M3-02

## [x] M3-05 — Icon resolution and Wowhead tooltip attribution
**Size:** S · **Depends on:** M3-01

## [ ] M3-06 — Real-world macro corpus and wizard/AI benchmark
**Size:** L · **Depends on:** M3-05, M5-04, ADR-0012

Curate a small corpus of real, publicly shared GSE macros (ADR-0012: attributed, provenance rows, no bulk-mirror; protected content excluded) across the templated specs, and use it to (a) benchmark the wizard's output against how strong authors actually build — structure, block usage, conventions, never a DPS or performance claim — and (b) seed a regression/quality harness for the AI refine/critique routes. Every entry decodes + validates via `@gse/core`; record/replay, no live calls in tests. The benchmark reports structural deltas (what the corpus does that our generator does not, and the reverse) to drive template improvements; it never asserts combat performance or reactivity.

**Acceptance:** ≥ 1 attributed real macro per templated spec with provenance rows (author, source URL, date); a benchmark that decodes + validates every entry and reports structural comparisons against wizard output; ≥ 3 concrete template/AI improvements identified and linked to tickets or plan sections; no combat-state or performance claim in any output; no bulk-mirroring; `make ci` green. May be split into corpus-curation and benchmark-harness tickets if it proves too large for one pass.

---

# M4 — AIO Wizard

## [x] M4-01 — Modal wizard flow
**Size:** L · **Depends on:** M2-02, M3-03

## [x] M4-02 — Deterministic generator → bundle
**Size:** L · **Depends on:** M3-02, M3-03, M1-06

## [x] M4-03 — Validator gate and step-budget UI
**Size:** S · **Depends on:** M4-02

## [x] M4-04 — Version routing matrix
**Size:** M · **Depends on:** M4-02

## [x] M4-05 — "Grows with you" level slider
**Size:** M · **Depends on:** M4-02, M2-06

---

# M5 — AI assist

## [x] M5-01 — AI server route foundation
**Size:** M · **Depends on:** M0-02

Env validation, rate limiting, prompt caching, model constant, request caps, no-PII logging; a health route.

## [x] M5-02 — Explain and refine with tool-use
**Size:** L · **Depends on:** M5-01, M4-02

## [x] M5-03 — Critique against the rule catalogue
**Size:** M · **Depends on:** M5-02

## [x] M5-04 — Feedback loop: in-game report → proposed revision
**Size:** L · **Depends on:** M5-02, M2-05

## [x] M5-05 — Model-drafted templates with citations (verify)
**Size:** M · **Depends on:** M5-02, M3-04

## [x] M5-06 — Import and critique your own macro library
**Size:** M · **Depends on:** M5-02, M5-04, M1-03

Let the player paste or import macros they already run and have the tool critique them: decode + validate via `@gse/core`, run the validator catalogue + the M5-02 honesty lint, `simulate()` (M1-10) to surface dormant lines at the player's level, then offer a grounded AI critique and an optional proposed revision reusing the M5-04 revise gate (proposal-only, `applied:false`, immutable accept). Third-party macros the player has rights to are fine for private analysis (ADR-0012/0013); protected (`noExport` / `!GSE3!+`) content is refused with an honest message, never decoded-and-stored. The critique is grounded on `compile()` + `simulate()`, not memory; AI output is untrusted (validated, proposal-only, never `eval`/URL/path/write).

**Acceptance:** a valid `!GSE3!` macro yields a grounded critique (validator findings + dormant-at-level + honest summary) and, on request, a validated proposed revision acceptable as a new immutable revision; a protected string is refused honestly, not decoded-and-stored; hostile or malformed input is rejected as data; no combat-state claim; `make ci` green.

---

# M6 — Cloud

## [ ] M6-01 — Supabase schema and migrations
**Size:** M · **Depends on:** M2-01

Load-bearing: a `test-writer` pushes the graders (schema, RLS, revision immutability) as the first commits on the branch, then a different implementer builds on them in the same PR (ADR-0001, amendment 2026-09-14).

## [ ] M6-02 — Auth and claim workspace
**Size:** M · **Depends on:** M6-01

## [ ] M6-03 — Sync by content hash
**Size:** L · **Depends on:** M6-02

## [ ] M6-04 — Public share pages and OG cards
**Size:** M · **Depends on:** M6-03

---

# M7 — Character import and distribution

## [x] M7-01 — Blizzard API client with fixtures
**Size:** M · **Depends on:** M0-02 · **owner** (client credentials)

## [x] M7-02 — Wizard pre-fill from a character
**Size:** S · **Depends on:** M7-01, M4-01

## [x] M7-03 — Addon-pack generator
**Size:** M · **Depends on:** M2-04

## [x] M7-04 — Deeper Blizzard character pre-fill (talents & loadout)
**Size:** M · **Depends on:** M7-01, M7-02

Extend character import (M7-02) beyond class/spec/level to pre-fill the wizard from the player's own Blizzard profile: the active talent loadout (class + spec + hero talents), read via the Blizzard API as convenience only (ADR-0007 — never a game-data source). The wizard derives this character's known-spell set from it, so the generated sequence and the M4-05 level-slider timeline reflect this character, not just the spec baseline. Stays a pre-fill the player can edit; habits untouched. Talent spell-id → name resolution comes from `@gse/wow-data` (closing the talent-name gap M4-05 flagged), not the API. No combat-state claim — talents change which `/cast` lines are in range, never mid-fight reactivity. Secret boundary unchanged (server-only, no live calls in tests). Absent or unsupported loadout falls back honestly to the spec baseline.

**Acceptance:** with a recorded profile fixture, import pre-fills the talent loadout and the known-spell set derives from it; the player can still edit; an empty or unsupported loadout falls back honestly; the secret never reaches the client bundle or any response or log; no live API call in tests/CI; no combat-state claim in copy; `make ci` green.

---

# M8 — Ship the AI cockpit + server deployment

The AI engine (`app/api/ai/*`, `lib/ai/*`, `lib/workspace/accept-ai-revision.ts`) is built and unit-tested but no component calls it, and it cannot run on the static export. This milestone makes it real. ADR-0014.

## [ ] M8-01 — Vercel deployment with server-side secrets
**Size:** M · **Depends on:** nothing · **owner** (Vercel project, env vars)

Deploy `apps/web` to Vercel so the AI routes and `/api/character/import` run. `ANTHROPIC_API_KEY` and the Blizzard client secret stay server-side (never in the client bundle, a response or a log — ADR-0013). Keep the static/local build as a supported fallback; the GitHub Pages preview copy must state the AI and character import need the server. Rate limiting and prompt caching (already built) active in production.

**Acceptance:** a deployed URL serves the app; an AI route returns a validated proposal end-to-end against a real key; the secret is absent from the client bundle and from every response/log; the static export still builds and runs offline; `make ci` green.

## [ ] M8-02 — AI panel wired into the editor and workspace
**Size:** L · **Depends on:** M8-01

Add the front-end surface the AI has never had: explain / critique / refine / revise / library entry points in the editor and workspace, calling the existing routes via `lib/ai/pipeline.ts` and turning an accepted proposal into a stored revision via the existing `lib/workspace/accept-ai-revision.ts`. Proposals are shown for accept/reject, never applied silently (ADR-0018 / hard invariant: AI output is untrusted). Loading, error, rate-limited and "AI unavailable on this build" states. No combat-state claims in any AI-facing copy.

**Acceptance:** from the editor a player can explain, critique, and accept a refine/revise proposal that becomes a new revision; a rejected proposal changes nothing; unavailable-AI (static build) degrades honestly; the honesty lint passes on all new copy; e2e covers the accept path (M9-06); `make ci` green.

---

# M9 — Editor & UX quick wins

The everyday-friction fixes the 2026-09-16 QA sweep found. Independent of each other; parallelisable.

## [ ] M9-01 — Spell-name search in the block editor
**Size:** M · **Depends on:** nothing

The Action block payload is a bare numeric spell-id input (`components/editor/BlockList.tsx`) with no name/icon feedback, though `@gse/wow-data` resolves 1,027 names everywhere else. Add name search/autocomplete that writes the spell id and shows the resolved name + icon; typing a raw id still works and resolves to a name where known.

**Acceptance:** a player can find a spell by name and the block stores its id; the resolved name/icon shows for known ids; an unknown id is accepted and flagged as unresolved, not lost; `make ci` green.

## [ ] M9-02 — Revision restore
**Size:** M · **Depends on:** nothing

`components/workspace/RevisionHistoryPanel.tsx` is view-only. Add a restore that creates a **new** revision from an older one (immutability held — never mutate or delete a revision; `parentRevisionId` already exists in the schema), plus export-this-revision. "History you can come back to" becomes true.

**Acceptance:** restoring an older revision produces a new current revision with the old content and correct parent linkage; no existing revision is mutated or removed; the dedupe-by-content-hash path still holds; `make ci` green.

## [ ] M9-03 — File and addon-pack export from the export panel
**Size:** S · **Depends on:** nothing

`components/workspace/ExportPanel.tsx` copy promises "share it as a file or an addon pack" but offers no button; `lib/addon-pack/*` is built and unwired, and there is no plain file download for over-Nitro strings. Wire both, satisfying `.claude/rules/web.md`.

**Acceptance:** the panel offers a file download and an addon-pack download that produce valid artifacts from the current creation/workspace; an over-limit string offers the file path; copy and buttons agree; `make ci` green.

## [ ] M9-04 — Global navigation shell and honest landing copy
**Size:** S · **Depends on:** nothing

`app/layout.tsx` has no header/nav and `/workspace` has no link home. Add a persistent shell. Fix the stale, now-false copy in `app/page.tsx` (footer claims the editor/validator/wizard "arrive with M1–M4" — all shipped — and that nothing talks to your Blizzard account — character import does).

**Acceptance:** a persistent nav links landing ↔ workspace; no landing copy asserts an unshipped or contradicted fact; `make ci` green.

## [ ] M9-05 — Preferences and character persistence
**Size:** M · **Depends on:** nothing

Nothing player-chosen persists: the wizard resets to Paladin/Ret/70 each open and there is no saved character roster or defaults. Add a local (IndexedDB/Dexie) preferences store for last spec/level, click-rate, habits and a character roster. Local-first (ADR-0006); no account.

**Acceptance:** reopening the wizard restores the last spec/level/habits and offers saved characters; clearing storage resets cleanly; no Supabase import; `make ci` green.

## [ ] M9-06 — Expand the Playwright suite
**Size:** M · **Depends on:** M8-02 (for the AI path)

E2E covers only the landing page and basic CRUD. Add end-to-end coverage of the wizard generate→save flow, block editing, import→validate→export, and the AI accept path (against a recorded fixture, not a live key — ADR-0009).

**Acceptance:** `make e2e` covers wizard, editor, import/export and one AI accept path; no live external call; green.

---

# M10 — Full coverage

Templates today: 13 of 40 specs, all DPS, all `status: "draft"`, none `verified`; 5 classes (Hunter, Priest, Monk, Druid, Evoker) have none. Only Sequences are generated. ADR (coverage) + the honesty invariant.

## [ ] M10-01 — Templates for every class and spec
**Size:** L · **Depends on:** nothing · **owner** (real captures for verification)

Author rotation templates for the remaining specs, including tanks and healers, with an honest in-UI scope note where a one-button rotation is a poor fit for a spec. Provenance per line as today (`packages/rotations`).

**Acceptance:** every playable spec has a template or an explicit, honest "not a good fit" note; each new template validates and compiles under budget; provenance present; `make test-core`/`make ci` green.

## [ ] M10-02 — Promote templates from draft to verified
**Size:** L · **Depends on:** M10-01 · **owner** (in-game verification)

Move templates from `draft` toward `verified` against real captures and in-game checks, per the template status enum.

**Acceptance:** promoted templates cite the evidence and date; no `verify:`-tagged claim remains unverified in a `verified` template; `make ci` green.

## [ ] M10-03 — Collection / Variable / Macro generation ("all combos")
**Size:** L · **Depends on:** M10-01

The wizard and editor currently do Sequences only; opening a Collection/Variable/Macro says "coming later". Add generation and editing for all four creation kinds so a player can build a full combo set for a character.

**Acceptance:** a player can generate/edit a Collection, Variable and Macro (not just a Sequence); each emitted artifact decodes and validates via `@gse/core`; integer keys intact; `make ci` green.

---

# M11 — Rotation quality scoring

ADR-0017. Map a GSE sequence to a SimulationCraft APL and score it; borrow `gse-makrowerkstatt`'s method (MIT, attributed). Depends on the M3-06 corpus.

## [ ] M11-01 — SimC-APL mapping and scoring harness
**Size:** L · **Depends on:** M3-06

Reconstruct a sequence's step advancement as a SimC APL and produce a quality score vs. a theoretical optimum, plus the DPS-penalty lint heuristics. SimC runs off-browser (backend job or companion — record where in the ADR); never a live SimC binary in tests/CI (ADR-0009). Score is labelled an estimate.

**Acceptance:** a sequence yields a reproducible score against a recorded SimC result fixture; the score is presented as an estimate; attribution to `gse-makrowerkstatt` present; no live SimC in tests; `make ci` green.

---

# M12 — General macro builder

ADR-0016. Plain (non-GSE) WoW macros as a first-class creation type.

## [ ] M12-01 — Plain macro builder (create/edit/delete)
**Size:** L · **Depends on:** nothing

Add a builder for plain character/account macros with helpers for conditionals, modifiers, `/castsequence`, `#showtooltip` and target lines, reusing macro-line validation where it applies. A distinct creation type, not routed through the GSE codec. Honesty: macro-time `[conditions]` are not combat-state reactivity and copy must not imply otherwise.

**Acceptance:** a player can create, edit and delete a plain macro; validation flags syntax and 255-char limits; no copy implies combat-state reactivity; `make ci` green.

---

# M13 — Local companion app

ADR-0015. A desktop companion that reads/writes the owner's WoW folder and syncs with the web app, under strict trust rules.

## [ ] M13-01 — Companion foundation: read/write WoW folder + sync
**Size:** L · **Depends on:** M8-01 · **owner** (signing, distribution)

A Tauri/Electron companion that reads/writes WTF SavedVariables and the macro store and syncs creations with the app. Hard rules (ADR-0015): user's own files only; every write transparent/user-initiated; no telemetry; no file contents leave the machine; never modify another addon's data without an explicit action; never produce/strip `!GSE3!+`.

**Acceptance:** the companion imports the user's existing GSE + macros and writes a creation back into the game folder; all ADR-0015 trust rules hold and are covered by tests; nothing is written outside the user's own files without an explicit action; documented plainly for the user.

---

# M14 — Deeper AI coach

ADR-0018. A coaching layer that learns across the player's own revisions and in-game feedback and proactively guides improvement — still bound by no-combat-state.

## [ ] M14-01 — Cross-revision coaching layer
**Size:** L · **Depends on:** M8-02

Over the existing AI, read a creation's revision graph and feedback and proactively propose the next improvement, grounded in `@gse/core` validation and the rule catalogue (never inventing rules). Proposals only, accept/reject, never silent, never `eval`/URL/path/write. "Learning" = using the player's own stored revisions as context, not training on their data. Never claims mid-fight reactivity.

**Acceptance:** the coach cites a creation's own history/feedback and proposes a validated next revision the player accepts or rejects; no proposal is applied silently; no combat-state claim; no-PII logging on the server holds; `make ci` green.

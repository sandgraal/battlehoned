# Backlog — M0 to M7

Agent-sized tickets. Each is independently reviewable and has a verifiable acceptance criterion. Dependencies are explicit; anything with no unmet dependency can be worked in parallel.

Estimates assume one agent per ticket. `S` = under half a day, `M` = about a day, `L` = multiple days.

**Status lives in the heading:** `## [ ] M1-03 — …` is open, `## [x] …` is done. A ticket also counts as done when a merged PR title carries its id in parentheses. Implementers never edit this file; the conductor ticks headings in a batched `docs(backlog)` PR. A grader ticket carries a `T` suffix (`M1-03T`, **[TEST]**, test-writer) and lands before its implementation twin (`M1-03`, **[IMPL]**, implementer) — see ADR-0001. Tickets marked **owner** need the repository owner for credentials, real captures, or a decision.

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

## [ ] M0-03 — Repository settings, required checks, secrets
**Size:** S · **Depends on:** M0-02 · **owner** (repo admin, API key)

Run `scripts/bootstrap-github.sh` (squash-only, ruleset from `.github/rulesets/main.json`, secret scanning and push protection, Dependabot, labels). Add the `ANTHROPIC_API_KEY` repository secret so `claude.yml` and `claude-review.yml` run.

**Acceptance:** `gh api repos/sandgraal/GSE-Architect/rulesets` shows `main` active with six required checks; a test PR shows all six as required; `claude-review` posts on a ready PR.

---

## [ ] M0-04 — Real GSE export captures
**Size:** S · **Depends on:** M0-01 · **owner** (in-game captures)

From a current GSE (3.3.x) client: export at least one Sequence containing every block type (Action, Repeat, Pause in MS and in Clicks, Loop with each step function, If, Embed), one Collection with a sequence + variable + macro, one standalone Variable, one standalone Macro, and one legacy pre-3.2.28 string from a public forum post (URL recorded). Add each with `/fixture` (author rewrite allowed). Record GSE version and WoW build.

**Acceptance:** ≥ 5 fixtures under `packages/gse-core/fixtures/` with index rows; every `!GSE3!` fixture decodes with the Python reference in `docs/GSE_FORMAT.md` §1.4; the **verify** items in `docs/GSE_FORMAT.md` §8 that a capture can settle are updated with dates.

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

## [ ] M1-01T — Graders: schema and lossless round-trip [TEST]
**Size:** M · **Depends on:** M0-02

Vitest `it.fails` graders for `packages/gse-core/src/schema/`: every object in `docs/GSE_FORMAT.md` §2–4 parses from the documented Lua shapes; unknown keys at every level survive parse → serialise; `Type`/`type` distinct; `Versions` sparse-map preserved; block union discriminates on `Type`; MetaData context keys typed as version numbers; invalid `SpecID` rejected with `E_SPECID_INVALID`.

**Acceptance:** `make test-core` shows the new file's tests as expected failures, 0 errors; report lists stubs.

## [ ] M1-01T2 — Graders: prototype snapshots and remaining depth shapes [TEST]
**Size:** S · **Depends on:** M1-01T (graders merged)

Follow-up graders from the M1-01T security re-review (PR #14, findings L-B and L-C), kept out of that PR because it had used both fix rounds. (1) The reserved-name rows and the `expectOrdinaryAndClean` guardrail compare a full `Object.getOwnPropertyNames(Object.prototype)` snapshot before and after, so a seam that pollutes with any key and then throws still fails; file-scope `afterEach` deletes every name not present in a snapshot taken at file load. (2) Depth rows through `parseWithFindings` for a catch-all key holding an array whose element owns `__proto__` (`MetaData.Arr.0.__proto__`), and a Collection-rooted everywhere grader covering `Sequences.<name>.MetaData.TOC.__proto__`, `Variables.<name>.FutureKey.__proto__`, `Macros.<name>.FutureKey.__proto__` and an If false branch (`Versions.1.Actions.<n>.2.0.__proto__`). (3) `cloneModel` and `mergeModel` seams (stubbed in `src/schema/`) graded with both polluting payloads (`__proto__` and `constructor.prototype`): results are ordinary, `Object.prototype` snapshot unchanged, and a model keeping a `constructor` member round-trips (ADR-0011 third amendment).

**Acceptance:** `make test-core` shows the new graders as expected failures, 0 errors; report lists stubs.

## [ ] H-01 — Shell guard tripwire gaps and harness review boundary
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

## [ ] M1-01 — Schema and lossless model [IMPL]
**Size:** M · **Depends on:** M1-01T (graders merged), M1-01T2 (graders merged)

Implement the schemas and model helpers to flip every M1-01T grader.

**Acceptance:** all M1-01T graders flipped to `it(`; `make test-core` green; no other test file changed.

---

## [ ] M1-02T — Graders: CBOR codec [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/cbor.ts`: integer map keys encoded as major-0 (byte inspection); JS arrays encode as CBOR arrays and `Map`s always as maps, including gapless integer keys (array normalisation is M1-03's job, `docs/GSE_FORMAT.md` §8); strings as major-2 byte strings; decoder accepts major-3; depth limit 100 rejects deeper with a typed error; size caps; the §9 decode rules (item cap, trailing bytes, duplicate and invalid keys, forbidden items, truncation, views, encoder refusals); round-trips of hand-authored synthetic payloads. GSE's own `spec/seqdelta_cbor_fixtures.lua` is cited as structural evidence only and never copied (the repository is All Rights Reserved). *Text corrected 2026-09-14 to match the rulings in #18 and #28.*

**Acceptance:** as M1-01T.

## [ ] M1-02T2 — Graders: CBOR timing, ordering and encoder round-trip safety [TEST]
**Size:** S · **Depends on:** M1-02T (graders merged)

Follow-up graders from the M1-02T security re-review (PR #16), kept out of that PR because it had used both fix rounds. (1) Duplicate-key timing that a quadratic scan fails: the largest map the item cap allows, `ba 00 01 ff ff` + 131,071 distinct uint32 keys (`1a …` + `f6`), and the same with 131,071 five-character ASCII hex byte-string keys (`45 …` + `f6`), each decoding to `size === 131071` in under 500 ms. (2) An ordering grader that proves the item cap is counted during decode, not afterwards, without relying on time: `9a 00 04 00 10` + 262,145×`f6` + `f7` + 14×`f6` → `CborItemLimitError { limit: 262144 }`. (3) A 32-bit shift in the length reader: `5b 00 00 00 01 00 00 00 02 61 62 63`, `9b 00 00 00 01 00 00 00 01 01` and `bb 00 00 00 01 00 00 00 01 01 01` → `CborDecodeError`; control `5b 00 00 00 00 00 00 00 02 61 62` → `"ab"`. (4) The encoder never writes what the decoder refuses: `encodeCbor(2**53)`, `encodeCbor(-(2**53))`, a Map with key `2**53` or `Infinity` → `CborError`; `new Array(262_144).fill(null)` → `CborItemLimitError`, 262,143 encodes; `maxBytes`/`maxItems` of `Infinity` on both functions → `TypeError`. (5) The header rows at `cbor.test.ts` that accept `CborSizeError` or `CborDecodeError` for huge declared counts (`9a ff ff ff ff`, `ba ff ff ff ff`, `9b 00 1f …`) also accept `CborItemLimitError`, so an implementation that compares a declared count with `maxItems` up front is not failed (`docs/GSE_FORMAT.md` §9 documents both orders as acceptable).

**Acceptance:** `make test-core` shows the new graders as expected failures, 0 errors; report lists stubs.

## [ ] M1-02 — CBOR codec [IMPL]
**Size:** M · **Depends on:** M1-02T (graders merged), M1-02T2 (graders merged), M1-01

**Acceptance:** all M1-02T graders flipped; `make test-core` green.

---

## [ ] M1-03T — Graders: `!GSE3!` codec [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/gse3.ts`: `decode` strips exactly six prefix chars; raw DEFLATE (no zlib header) accepted and produced; standard padded Base64; every fixture in `fixtures/` (real and synthetic) decodes → encodes → decodes to structural equality; `!GSE3!+` throws `ProtectedContentError` and is never re-emitted; `!GSE9!` throws `UnknownPrefixError` naming the prefix; a legacy-looking string with no prefix routes to the legacy decoder or throws when that is not yet implemented; emitted `GSEVersion` is numeric `> 3200`; `Checksum` never emitted; `Dependencies` populated and sorted; input size and inflated size caps.

**Acceptance:** as M1-01T.

## [ ] M1-03T2 — Graders: GSE3 decode bounds and ADR-0011 depths through `decode()` [TEST]
**Size:** M · **Depends on:** M1-03T (graders merged)

Follow-up graders from the M1-03T security re-review (PR #17, round 3), kept out of that PR because it had used its fix rounds. Every grader goes through `decode()`. (1) CBOR depth: 98 nested arrays under an unknown key decode; 99 and 1,000 throw `CborDepthError { limit: 100 }` in under 1 s. (2) Full `Object.prototype` property-name snapshots (the M1-01T2 standard) in every `__proto__`, `E_RESERVED_NAME` and `Versions.__proto__` row, plus a table crossing the `__proto__` and `constructor` → `prototype` payloads with MetaData, `Versions.1`, a Loop child, `MetaData.TOC` and `ArchitectList.items.1`: `constructor` is kept as own data, and JSON and `structuredClone` copies have `Object.prototype` as prototype. (3) `W_PROTO_KEY_DROPPED` at the depths not yet graded: the Loop and If blocks themselves, the If false branch, `KeyPress.0`, `KeyRelease.0`, `InbuiltVariables`, the version and MetaData catchalls and arrays inside them, `EnforceCompatability`, `ManualIntervention`, `Dependencies`, an unknown block `Type` and its payload, Collection member tables with their MetaData, TOC and Loop child, Variable and Macro members and their unknown keys, standalone Variable and Macro exports, the Collection envelope (path `$envelope.__proto__`, `docs/GSE_FORMAT.md` §9), and one row asserting the exact sorted path list for a payload with `__proto__` everywhere. (4) Item cap boundary: a tree of exactly 262,144 items decodes; 262,145 throws `CborItemLimitError { limit: 262144 }`; the existing 4 MiB row asserts that class. (5) `UnknownPrefixError` for `!GSEzzz!` with a near-1 MiB body and for `!GSE3x!` with the fixture body: `prefix` exact, message under 200 characters. (6) `!gse3!`, `!Gse3!`, `!GSe3!`, `!gse3!+…`, a space-led `!gse3!`, `!GSE3`, `!GSE!` and `!GSE1234!` are `MalformedExportError` and never `LegacyDecodeError`, `UnknownPrefixError` or `ProtectedContentError`. (7) Drop findings asserted exactly (`toEqual([path])`) with sibling keys kept; a text-string (major 3) `__proto__` key row; time bounds (`!GSE3!` + 10 MiB throws `SizeLimitError` in under 50 ms, the existing 1 MiB hostile rows in under 500 ms); protected content nested in a member's `MetaData.Help`; a duplicate text-string `Name` key refused.

**Acceptance:** `make test-core` shows the new graders as expected failures, 0 errors; report lists stubs.

## [ ] M1-03 — `!GSE3!` codec [IMPL]
**Size:** M · **Depends on:** M1-03T (graders merged), M1-02, M1-07 (encode populates `Dependencies` with the scanner), M1-03T2 (graders merged)

**Acceptance:** all M1-03T graders flipped; `make test-core` green; the example string in `docs/GSE_FORMAT.md` §1.4 round-trips.

---

## [ ] M1-04T — Graders: legacy decoder [TEST]
**Size:** M · **Depends on:** M0-02

Graders for `codec/legacy/`: 6-bit alphabet decode (index 0 = `a`, `(`/`)` at 62/63 **verify**); LibCompress method byte dispatch (`\001` store, `\002` LZW, `\003` Huffman) with output caps; AceSerializer-3.0 token parser (`^1`, `^S`, `^N`, `^T`, `^t`, `^B`, `^b`, `^Z`, `^^`) round-tripping the GSE2 sample macros' structure; a GSE2 `MacroVersions` record decodes and is reported as `legacy-gse2` with a conversion hint, not silently promoted.

**Acceptance:** as M1-01T.

## [ ] M1-04T2 — Graders: legacy conversion depths, item counting, number grammar [TEST]
**Size:** M · **Depends on:** M1-04T (graders merged)

Follow-up graders from the M1-04T round-2 re-reviews (PR #24). They were kept out of that PR because it had used its fix rounds.

1. **`__proto__` at every depth of the legacy-gse3 conversion.** Each row checks prototype snapshots and that no converted node has an own `__proto__`. Drop `W_PROTO_KEY_DROPPED` at `MetaData.TOC.__proto__`, `WeakAuras.__proto__`, `Versions.1.KeyPress.0.__proto__` and `MetaData.Talents.__proto__`. A `Versions` key `^S__proto__` is a typed `LegacyDecodeError` with no warning.
2. **Item cap counts keys, during the parse.**
   - `^1^T` + 131,072 `^N<k>^B` pairs + `^t^^` throws naming 262144; 131,071 pairs decode.
   - `"^1" + "^T^t".repeat(262_145) + "^X^^"` names 262144, not `^X`. The `decodeLegacy` pipeline item row carries the same trailing poison.
3. **The §9 number and escape rulings.**
   - These throw `AceSerializerError`: `^N1e+20`, `^N-1e+20`, `^N9.007199254740993e15`, `^Sa~` at the end, `^Sa~^N1`.
   - `^N1.5e-3` gives 0.0015.
   - The stale "open" comment in `legacy-decoder.test.ts` is updated.
4. **`^F` grammar and uppercase radix prefixes.**
   - These throw: `^F^f`, `^F1^f`, `^F^f1`, `^F0x10^f0`, `^F1^f0x10`, `^FNaN^f0`, `^F1^fInfinity`, `^N0X10`, `^N0B11`, `^N0O7`.
   - `^F1^f60` (an integer outside the safe range) throws.
5. **Conversion never drops a table entry silently.** An `Actions` key gap (`^N1`, `^N3`), a string key inside `Actions`, `Actions` keys `^N0` or `^N1.5`, and a `Versions` key `^S1` are each a typed `LegacyDecodeError`.
6. **Cap ordering without crashing.** `[...kwkwk(2895), 0xff, 0x00]` and `[...kwkwk(2895), 0xfe, 0x02]` both throw `LegacyOutputCapError`, not the malformed-code error.
7. **Size check before alphabet check.** `"!" + "a".repeat(1_048_576)` and `"-" + "a".repeat(1_048_576)` throw `LegacyInputSizeError`.
8. **Hint length.** A GSE2 record named `"N".repeat(100_000)` gives `conversionHint.length < 200`.
9. **Citations.** Rows for the one-table payload, the mixed-key or boolean-key MetaData, and a first LZW code of 256 cite the §9 rules recorded on 2026-09-14.

**Acceptance:** `make test-core` shows the new graders as expected failures, 0 errors; report lists stubs.

## [ ] M1-04 — Legacy decoder [IMPL]
**Size:** L · **Depends on:** M1-04T (graders merged), M1-01, M1-04T2 (graders merged)

**Acceptance:** all M1-04T graders flipped; a real legacy fixture from M0-04 decodes.

---

## [ ] M1-05T — Graders: compiler simulator [TEST]
**Size:** M · **Depends on:** M0-02

Hand-written expected step lists (not computed), mirroring current GSE `Storage.lua@942d137` (except Pause `MS`, where the primary result is `ceil(MS / clickRate)` and the upstream result is reported alongside): Sequential 4 children × Repeat 2; Priority 4 children = 10 steps in the documented order; ReversePriority; Random yields a permutation per cycle (Repeat > 1 emits nothing after the first repetition, `W_RANDOM_REPEAT`); Repeat Interval 3 injected every `Interval + 1` compiled steps (positions 1, 5, 9) and into a child Loop but not the parent; Pause 2000 ms at 250 ms = 8 click steps, at 100 ms = 20; `Clicks` honoured, a one-click Pause emits nothing (`W_PAUSE_NOOP`); `GCD` at 0 haste = 6 clicks at 250 ms, fractional clicks floored; `Disabled` blocks take no step and no slot; nested Loop expansion; If reports both branches statically; Embed resolves via a provided lookup and fails with a typed error when missing; implicit outer Loop; block character lengths; `E_STEPS_255` at 256 and not at 255; Priority over [A, Pause{Clicks=4}, B, C, D] = 27 steps (the maintainer's "38" in discussion #1466 does not reproduce from current source). *Text corrected 2026-09-14 to match the rulings in #26.*

**Acceptance:** as M1-01T.

## [ ] M1-05 — Compiler simulator [IMPL]
**Size:** L · **Depends on:** M1-05T (graders merged), M1-01

**Acceptance:** all M1-05T graders flipped; `make test-core` green.

---

## [ ] M1-06T — Graders: validator rule catalogue [TEST]
**Size:** M · **Depends on:** M0-02

One `it.each` row per rule id in `docs/MACRO_CONVENTIONS.md` §4 with a minimal failing model and a passing control; findings carry `ruleId`, `severity`, `blockPath`, `message`, `fix`; unknown-level context yields no `E_CASTSEQ_UNKNOWN_SPELL` but a warning that level context is missing; the report's `stepCount` and `blockLengths` come from the compiler.

**Acceptance:** as M1-01T.

## [ ] M1-06 — Validator [IMPL]
**Size:** L · **Depends on:** M1-06T (graders merged), M1-05

**Acceptance:** all M1-06T graders flipped; every rule id in the doc is implemented and no undocumented id exists (a test greps the doc).

---

## [ ] M1-07 — Spell resolver interface and dependency scanner
**Size:** S · **Depends on:** M1-01

`translate/SpellResolver` interface (`nameOf`, `idOf`, `iconOf`, `knownAt(specId, level)`) with an in-memory test implementation; `scanDependencies` with the three GSE patterns and Embed collection; `contentHash` over canonical CBOR.

**Acceptance:** unit tests for each pattern from `docs/GSE_FORMAT.md` §4.1; hash stable across key order.

---

## [ ] M1-08 — Collection encode/decode and `inspect` CLI
**Size:** M · **Depends on:** M1-03, M1-07

Collections per `docs/GSE_FORMAT.md` §3 (name-keyed raw tables, `ElementCount`, transitive variable inclusion, refusal of protected members); `scripts/inspect.ts` used by `/fixture` to print kind, GSE version, block types and step functions.

**Acceptance:** collection fixture round-trips; `pnpm --filter gse-core exec tsx scripts/inspect.ts <fixture>` prints the summary.

---

## [ ] M1-09 — Lint guardrails against prototype-pollution copy patterns
**Size:** S · **Depends on:** M0-02

ADR-0011 consequence. Add ESLint rules (in `packages/eslint-config`, applied to `apps/web` and `packages/**`) that forbid, for GSE model objects, the copy patterns the M1-01T security review showed replace a prototype or pollute `Object.prototype`: `Object.assign` with a `{}` target, `for…in` key copies into a fresh object, deep-merge libraries (`lodash.merge`, `deepmerge`, `merge-deep` via `no-restricted-imports`), and JSX spread of a whole model object. Also forbid hand-written recursive copies or merges of model objects that assign keys by bracket (`t[k] = …` inside recursion over `Object.keys`/`Object.entries`/`for…of` entries), which pollute through a kept `constructor.prototype` payload (ADR-0011 third amendment); the safe alternative is `@gse/core`'s `cloneModel`/`mergeModel` (graded in M1-01T2). Allow object spread, `Object.fromEntries`, `structuredClone`, and `Object.defineProperty`. Each rule message cites ADR-0011 and names the safe alternative.

**Acceptance:** a fixture file under `packages/eslint-config/tests/` containing each forbidden pattern produces exactly one error per pattern and the allowed patterns produce none (`pnpm exec eslint` on the fixture, output pasted); `make lint` green on the whole workspace.

---

# M2 — Editor

## [ ] M2-01 — Local-first store and Revision model
**Size:** M · **Depends on:** M1-03, M1-07

Dexie schema per `docs/IMPLEMENTATION_PLAN.md` §9; `saveRevision` deduplicates by `[creationId+contentHash]`; workspace export/import as JSON; no Supabase import anywhere under `apps/web`.

**Acceptance:** unit tests for dedupe, parent linkage, soft delete; an eslint rule or test forbids `@supabase/*` imports in `apps/web` until M6.

## [ ] M2-02 — Workspace UI: collections tree and creation CRUD
**Size:** L · **Depends on:** M2-01

## [ ] M2-03 — Block editor
**Size:** L · **Depends on:** M2-02, M1-06

All six block types, four step functions, version tabs with routing keys, per-block validation and length, live step count.

## [ ] M2-04 — Import box and export panel
**Size:** M · **Depends on:** M2-02, M1-08

Any supported format in; `!GSE3!` out; length vs Discord limits; human-readable wrapper; activation guide; copy disabled while errors exist.

## [ ] M2-05 — Revision history and structural diff
**Size:** M · **Depends on:** M2-02

## [ ] M2-06 — Click simulator view
**Size:** M · **Depends on:** M2-03

Per-click attempted lines at a chosen level and click rate, dormant lines highlighted, with the model-limits disclosure.

---

# M3 — Game data and rotation templates

## [x] M3-00 — Data-source research: DB2 derivation, Blizzard spell/media endpoints, licensing
**Size:** S · **Depends on:** M0-01

Resolve every **verify** tag in `docs/DATA_SOURCES.md` and the column/join details for "spells for spec S at level N". Output: updated doc with dated evidence, and a sample derivation for one spec checked against known unlock levels.

## [ ] M3-01 — wago.tools pipeline
**Size:** L · **Depends on:** M3-00, M0-02

`scripts/build-from-wago.ts` → `data/12.1.0/`; explicit cached fetch; committed output; generator tests.

## [ ] M3-02 — Spells-by-spec-by-level and resolver implementation
**Size:** M · **Depends on:** M3-01, M1-07

## [ ] M3-03 — Template schema and three hand-authored specs
**Size:** M · **Depends on:** M0-02

Retribution (70), Fury (72), Fire (63) from the GSE sample macros with provenance per line.

## [ ] M3-03F — Rotation template follow-ups from the M3-03 reviews
**Size:** S · **Depends on:** M3-03

Non-blocking findings from the final M3-03 reviews (PR #27):

1. **Gated cooldown latency.** Alt-gated cooldowns sit at the lowest Priority weight, so a player may hold Alt for up to 45 clicks (about 11 s) before Avenging Wrath or Avatar casts. Either print "hold Alt for up to N clicks" in the activation guide (from the simulator), or move off-GCD gated cooldowns into the Repeat block. `W_GCD_IN_REPEAT` must keep GCD spells out.
2. **Totals the player sees.** With Repeat injection, M1-05 and M4-02 must show the compiled total, not the Priority-loop count.
3. **Point currency.** Cache `TraitCurrency` and confirm that 2800 is spec points and 2801 class points. Then drop **verify** from `traitCurrencyId`.
4. **Hammer of Wrath grant.** Confirm with an in-game capture (M0-04) that node 81510 grants 24275; the link is inferred from name and icon.
5. **Macro scanner.**
   - `[known: 31884 ]` and `mod:alt,known: 31884` are wrongly refused (whitespace backtracking).
   - `/petautocaston`, `/petautocastoff`, `/equip` and `/equipslot` accept names.
   - `#showtooltipAvenging Wrath` passes.
6. **Combat-claim tripwire.**
   - False positives: curly apostrophes, "never ever reacts", "unable to see whether", "Nothing here reacts", "No line reacts".
   - Misses: "during the execute phase", "Only casts Pyroblast with Hot Streak", "on multiple targets automatically", "waits for … to come back", "Never casts … without Holy Power", "until the target is in execute range", "Saves Rampage for Enrage windows".

   It remains a tripwire; human review reads all prose.
7. **Levelling-order test.** Stop depending on the exact `<DB2 name> (level n)` note wording, so a DB2 rename cannot break it.
8. **Macro-line scanner edge cases** (M3-03 final code verification). These pass the schema without a name check:
   - malformed slash lines: `/ cast <name>`, `//cast <name>`
   - `=` variable lines: `=<name>`, `=/cast <name>`
   - `--` comment lines that contain `/cast <name>`
   - `#show1003` and `#show_<name>`
   - gates holding blank characters that are not Cf (U+3164, NBSP)

   Check the command word against the §1 whitelist, or confirm and test that the validator's export gate (`E_UNKNOWN_COMMAND`, `E_UNKNOWN_CONDITIONAL`) refuses each one.

**Acceptance:** each item has a test or a documented decision; `make ci` green.

## [ ] M3-04 — Template drafts for remaining specs from SimC APLs (verify)
**Size:** L · **Depends on:** M3-03, M3-02

## [ ] M3-05 — Icon resolution and Wowhead tooltip attribution
**Size:** S · **Depends on:** M3-01

---

# M4 — AIO Wizard

## [ ] M4-01 — Modal wizard flow
**Size:** L · **Depends on:** M2-02, M3-03

## [ ] M4-02 — Deterministic generator → bundle
**Size:** L · **Depends on:** M3-02, M3-03, M1-06

## [ ] M4-03 — Validator gate and step-budget UI
**Size:** S · **Depends on:** M4-02

## [ ] M4-04 — Version routing matrix
**Size:** M · **Depends on:** M4-02

## [ ] M4-05 — "Grows with you" level slider
**Size:** M · **Depends on:** M4-02, M2-06

---

# M5 — AI assist

## [ ] M5-01 — AI server route foundation
**Size:** M · **Depends on:** M0-02

Env validation, rate limiting, prompt caching, model constant, request caps, no-PII logging; a health route.

## [ ] M5-02 — Explain and refine with tool-use
**Size:** L · **Depends on:** M5-01, M4-02

## [ ] M5-03 — Critique against the rule catalogue
**Size:** M · **Depends on:** M5-02

## [ ] M5-04 — Feedback loop: in-game report → proposed revision
**Size:** L · **Depends on:** M5-02, M2-05

## [ ] M5-05 — Model-drafted templates with citations (verify)
**Size:** M · **Depends on:** M5-02, M3-04

---

# M6 — Cloud

## [ ] M6-01T — Graders: schema, RLS, revision immutability [TEST]
**Size:** M · **Depends on:** M2-01

## [ ] M6-01 — Supabase schema and migrations [IMPL]
**Size:** M · **Depends on:** M6-01T (graders merged)

## [ ] M6-02 — Auth and claim workspace
**Size:** M · **Depends on:** M6-01

## [ ] M6-03 — Sync by content hash
**Size:** L · **Depends on:** M6-02

## [ ] M6-04 — Public share pages and OG cards
**Size:** M · **Depends on:** M6-03

---

# M7 — Character import and distribution

## [ ] M7-01 — Blizzard API client with fixtures
**Size:** M · **Depends on:** M0-02 · **owner** (client credentials)

## [ ] M7-02 — Wizard pre-fill from a character
**Size:** S · **Depends on:** M7-01, M4-01

## [ ] M7-03 — Addon-pack generator
**Size:** M · **Depends on:** M2-04

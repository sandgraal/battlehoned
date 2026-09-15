# GSE-Architect — Implementation Plan

**Status:** Pre-implementation specification. Written 2026-09-13 against WoW: Midnight, patch 12.1, level cap 90; GSE 3.3.x (`!GSE3!` wire format).

**Audience:** Development agents building this repository from zero. `AGENTS.md` is the constitution; this is the spec.

---

## 1. Purpose

GSE-Architect is a web tool for World of Warcraft players who use Gnome Sequencer Enhanced. It does four things:

1. **Builds and validates** GSE Collections, Sequences, Variables and Macros with a block editor that knows the real limits (255 characters per block, 255 compiled steps, integer keys, dead conditionals) and exports strings that import into GSE first time.
2. **Generates** an All-In-One rotation sequence from class, spec, level and play habits — deterministically, from templates with provenance and per-patch unlock data — so a level 23 character gets a sequence that works today and grows as they level.
3. **Keeps history.** Every creation is an immutable revision; players come back, diff, and revise.
4. **Refines with AI.** Claude explains, adapts to how the player plays, critiques against the rule catalogue, and turns in-game feedback into a proposed next revision. It never bypasses the validator and never claims what GSE cannot do.

The honest frame, stated everywhere: GSE cannot read combat state. We win on macros that always import, always compile, never stall, and on the revise loop.

---

## 2. Landscape

| Tool | What it does well | What it does not do |
|---|---|---|
| In-game GSE editor | Authoritative; compiles live; keybinds, overrides | Cramped; no step-count preview; no history; no level awareness |
| gse.tools | Cloud sync, sharing, protected content, Companion app | Closed format details; sealed content we cannot and should not touch |
| WoW Lazy Macros forum + `tools.wowlazymacros.com/gse-builder` | Community macros; a visual builder with rotation preview (**verify** feature set, M0-05) | Unknown validation depth; no revision history; no level-aware generation |
| Wowhead / Icy Veins guides | Rotation priorities per spec | Not GSE-shaped; max-level only |
| SimulationCraft APLs | Real priority lists per spec, versioned in git | Not level-aware; assumes state GSE cannot read |

The gap: nobody combines format-exact validation, step math, level-aware generation, immutable revisions, and an AI revise loop. The competitive review is ticket M0-05.

---

## 3. Product definition

### In scope
- Block editor for the six GSE3 block types, four step functions, version routing, inbuilt variables.
- Import of `!GSE3!` strings (sequence, collection, variable, macro) and legacy pre-3.2.28 strings; export of `!GSE3!` only.
- Validator with rule ids; compiler simulator; click simulator.
- Local-first workspace (IndexedDB) with immutable revisions and structural diff; workspace export/import as a file.
- AIO wizard (modal): class, spec, level, content type, play habits, click rate, AoE strategy, cooldown mode → bundle (sequence, stub macro, activation guide, validation report).
- AI assist: explain, refine, critique, feedback → proposed revision; template drafting for uncovered specs (marked verify).
- Later: Supabase sync, auth, public share pages; Blizzard character import; addon-pack generation.

### Explicitly out of scope
- Anything that reads or reacts to combat state. Not possible in GSE; not claimed.
- Producing or storing `!GSE3!+` protected content; any interaction with gse.tools accounts or sync.
- Emitting legacy strings; Classic-era spec-less content in M0–M5.
- In-game addon development; key-repeater software.
- Scraping Wowhead, wowlazymacros or gse.tools; committing Blizzard image assets.

---

## 4. Architecture

```
apps/web (Next.js, App Router)
  ├─ / .............. landing: paste box (import) + "Build a rotation" (wizard)
  ├─ /workspace ..... collections tree · creation editor · revision history · simulator
  ├─ /wizard ........ modal flow (also openable from any sequence)
  ├─ /share/[id] .... (M6) public read-only revision page + OG card
  └─ /api/ai/* ...... (M5) server routes: explain · refine · critique · revise
        │  tool-use against the packages below; rate limited; prompt cached
        ▼
packages/gse-core ..... schema · codec · legacy · compiler · validator · analysis · translate
packages/wow-data ..... data/<game_version>/ (classes, specs, spells, unlock levels, icons) · specs.ts
packages/rotations .... templates/<specId>.json with per-line provenance; template schema
packages/ui-tokens .... class colours, quality colours, dark theme tokens (AA-checked)
packages/shared ....... (M6) database.types.ts, zod env, revision model shared by local + cloud
supabase/ ............. (M6) migrations, RLS tests
```

Data flow, editor: UI state → `@gse/core` model (Zod) → `compile()` → `validate()` → `encode()` → export panel. Import is the mirror; unknown fields ride along in the model.

Data flow, wizard: inputs → `@gse/rotations` template for spec → filter by `@gse/wow-data` unlock levels at the chosen level → apply habits (auto-target, cooldown mode, AoE strategy, pet) → build Versions + routing → `compile()` + `validate()` → bundle → optional AI refine loop (M5) → save as revision.

---

## 5. Domain model

```
Workspace        id, kind: local|claimed, createdAt
Creation         id, workspaceId, kind: sequence|collection|variable|macro, name, latestRevisionId, deletedAt?
Revision         id, creationId, parentRevisionId?, contentHash (sha256 of canonical CBOR), body (decoded model incl. unknown keys),
                 gameVersion, gseVersionEmitted, note, source: editor|wizard|ai|import, createdAt
Bundle           (wizard output, not stored as such) sequence: Revision, stubMacro?: string, guide: string[], report: ValidationReport
ValidationReport errors: Finding[], warnings: Finding[], stepCount per version, blockLengths, exportLength
Finding          ruleId, severity, blockPath?, message, fix?
```

The GSE model itself (`Sequence`, `MetaData`, `Version`, `Block` union, `Variable`, `Macro`, `Collection`) is specified in `docs/GSE_FORMAT.md` and lives as Zod schemas in `@gse/core`. Every schema is `passthrough()` so unknown keys survive.

---

## 6. `@gse/core` module map

| Module | Responsibility | Load-bearing rules |
|---|---|---|
| `schema/` | Zod schemas for every object (`looseObject`, unknown keys pass through); `Type`/`type` kept distinct; integer-keyed maps (`Versions`, Loop/If children) modelled as records keyed by the canonical decimal string (`"1"`, `"10"`; `"01"`/`"1.0"` rejected) with `toIntegerKeyMap`/`fromIntegerKeyMap`/`integerKeys` at the codec boundary, so the model survives `structuredClone`/JSON for IndexedDB, Postgres and AI proposals (decided 2026-09-13, M0-02 review); unknown block `Type`, secure-button `type` and `StepFunction` values round-trip verbatim via a catch-all `UnknownBlock` member and string-typed enums with exported known lists, and the validator warns on them | lossless; never normalise case; never reject what the game produced |
| `codec/cbor.ts` | Encode/decode RFC 8949 subset: integer map keys, byte strings, arrays vs maps per `docs/GSE_FORMAT.md` §1.1 | integer keys; depth ≤ 100; size caps |
| `codec/deflate.ts` | raw DEFLATE via `pako` (zlib port, browser-safe), driven through its low-level `zlibInflate` so the inflate cap is enforced while inflating; `CompressionStream('deflate-raw')` is asynchronous and unusable behind the synchronous `decode()` the graders fix (corrected 2026-09-14, M1-03) | inflate size cap; `packages/gse-core/src` compiles with `lib: ["ES2023"]` and `types: []` (no DOM, no Node globals); tests use `tsconfig.test.json` with Node types (decided 2026-09-13, M1-03T) |
| `codec/base64.ts` | RFC 4648 standard with padding | — |
| `codec/gse3.ts` | `encode(kind, value) → "!GSE3!…"`, `decode(string) → {kind, value, findings}`; typed `UnknownPrefixError`, `ProtectedContentError` | never emits `!GSE3!+`; strips 6 chars |
| `codec/legacy/` | AceSerializer parser; LibCompress store/LZW/Huffman; 6-bit b64 | decode only; output caps |
| `compiler/` | `compile(version, {clickRate, versionKey?}) → Step[]` mirroring `Storage.lua processAction`: implicit outer loop, step functions, Repeat injection, Pause expansion, Embed resolution (by lookup), If evaluation (static: both branches reported) | step math per `docs/GSE_FORMAT.md` §2.4 |
| `validator/` | `validate(model, ctx) → ValidationReport` with the rule ids in `docs/MACRO_CONVENTIONS.md` §4; `ctx` carries game version, level, known spells, click rate | every rule id documented |
| `analysis/` | `simulate(compiled, {level, knownSpells, clicks}) → per-click attempted lines`; export length vs Discord limits | says what it does not model |
| `translate/` | `SpellResolver` interface (id ↔ name ↔ icon at a game version), implemented by `@gse/wow-data` | ids in emitted lines |
| `dependencies.ts` | The three GSE dependency-scanner patterns + Embed collection | populated on export |
| `canonical.ts` | Canonical CBOR bytes for `contentHash` | deterministic |

Public API (stable from M1): `decode`, `encode`, `compile`, `validate`, `simulate`, `scanDependencies`, `contentHash`, the schema types, `NotImplementedError` during scaffolding.

---

## 7. Game data and rotation templates

`@gse/wow-data` (ADR-0007): `scripts/build-from-wago.ts` downloads named DB2 CSVs into a gitignored cache and writes `data/<game_version>/{classes,specs,spells,spell-levels,icons}.json`. Derivation of "spells for spec S at level N": class spells from `SkillLineAbility` joined to `SpellLevels` (learn level), spec spells from `SpecializationSpells`, names from `SpellName`, icons from `SpellMisc`. Exact column names are **verify** until M3-00. `specs.ts` mirrors GSE's spec → class table and is tested against the 40 known ids.

`@gse/rotations`: one JSON per spec, `templates/<specId>.json`:

```json
{ "specId": 70, "gameVersion": "12.1.0", "author": "…", "sources": ["simc-apl: engine/class_modules/apl/apl_paladin.cpp@<sha>"],
  "clickRate": 250,
  "minTemplateLevel": 10,
  "everyClick": [ { "line": "/startattack", "provenance": "author" } ],
  "priority": [
    { "spellId": 85256, "role": "spender", "tags": ["st"], "provenance": "simc-apl", "unlock": { "kind": "level", "level": 12 } },
    { "spellId": 255937, "role": "burst", "provenance": "simc-apl", "unlock": { "kind": "talent", "traitNodeId": 81525, "spentRequired": 20 } } ],
  "aoe": [ { "spellId": 53385, "role": "spender", "swapFor": 85256 } ],
  "cooldowns": [ { "spellId": 31884, "gate": "mod:alt", "behindCooldownSetting": true, "reason": "…" } ],
  "stub": [],
  "activationNotes": [ "…" ],
  "excluded": [ { "spellId": 96231, "why": "interrupt" } ],
  "opener": null }
```

Every line carries an `unlock` taken from DB2 evidence (`docs/DATA_SOURCES.md` step 9): a learn level, or a talent node with its spent-point gate or a `granted` flag. The generator drops level lines above the chosen level and labels talent lines "talent: skipped until you learn it", never emits `/castsequence` below max level, and records every drop in the bundle's report so the UI can show "unlocks at 34". A character below `minTemplateLevel` (an Initial spec) gets no bundle. Lines a player presses deliberately, such as proc-gated spenders and `@cursor` spells, go in the ordered `stub` section as modifier lines of the stub macro, never in the body. `RotationTemplateSchema` is the format; `ShippableTemplateSchema` additionally requires `unlock` and `minTemplateLevel` (decided 2026-09-14, M3-03 review). M3-03 hand-authors Retribution, Fury and Fire from the GSE sample macros; M3-04 drafts the rest from SimC APLs marked `verify`; M5-05 lets the model draft with citations for review.

---

## 8. AI architecture (M5)

- Server routes under `apps/web/app/api/ai/{explain,refine,critique,revise}`. Model: the current Claude family default (`claude-fable-5-1` when available, else `claude-opus-5`); pinned in one env-validated constant.
- System prompt = `docs/MACRO_CONVENTIONS.md` §0 verbatim + the rule catalogue + the player's stated habits; static prefix cached.
- Tools exposed to the model: `validate`, `compile`, `simulate` from `@gse/core`; `lookupSpell`, `spellsForSpecAtLevel` from `@gse/wow-data`; `getTemplate` from `@gse/rotations`. No filesystem, no network, no eval.
- Output contract: a JSON proposal `{revision: SequenceModel, rationale, findingsAddressed[]}` parsed with Zod, run through `validate()`, and rendered as a diff against the current revision. Accept → new Revision with `source: "ai"`.
- Feedback loop: the player attaches a structured in-game report (level, what happened, at which step); `revise` gets the report, the compiled steps and the simulator trace.
- Limits: per-IP and per-user rate limits (Upstash), request size caps, `max_tokens`, no PII in prompts or logs (hash the body), and a visible "AI-proposed" badge on every revision it authored.

---

## 9. Storage

Local (M2): Dexie tables `workspaces`, `creations`, `revisions` mirroring §5; `revisions` has a unique index on `[creationId+contentHash]`. Export/import of the whole workspace as a JSON file.

Cloud (M6): Supabase tables with the same shape plus `owner_id`; RLS forced; `revisions` insert-only for users; partial unique index on `(creation_id, content_hash)`; sync uploads local revisions absent on the server by hash and pulls newer ones; public share pages read a `shares` table with per-share field opt-ins.

---

## 10. Milestones

| Milestone | Exit criterion |
|---|---|
| **M0 Foundation** | Harness, docs, backlog, scaffold with green CI on `main`; owner steps listed |
| **M1 gse-core** | Every real fixture round-trips losslessly; compiler matches hand-written step lists; validator implements the catalogue; `pnpm --filter gse-core test` green |
| **M2 Editor** | Import any format → edit blocks → see validation and step count → export `!GSE3!` that imports in game; revisions and diff; workspace file export |
| **M3 Game data + templates** | `data/12.1.0/` generated and tested; Ret/Fury/Fire templates; remaining specs drafted (verify) |
| **M4 AIO Wizard** | Modal flow produces a validated bundle for any spec at any level in under a minute; level slider shows what unlocks |
| **M5 AI assist** | Explain/refine/critique/revise routes live behind rate limits; proposals always validated; feedback loop stores revisions |
| **M6 Cloud** | Optional claim; sync by hash; public share pages with OG cards; RLS proven live |
| **M7 Character import** | Blizzard client with fixtures; wizard pre-fills level/spec; addon-pack zip |

Tickets and dependencies: `docs/BACKLOG.md`.

---

## 11. Repository layout

```
.claude/            agents · skills · rules · hooks · settings.json · launch.json
.github/            ci.yml · claude.yml · pages.yml · templates · rulesets/main.json
apps/web/           Next.js app
packages/gse-core/  src/{schema,codec,compiler,validator,analysis,translate} · fixtures/ · tests/ · tests/review/
packages/wow-data/  src/specs.ts · scripts/build-from-wago.ts · data/<version>/ · tests/
packages/rotations/ templates/ · src/ · tests/
packages/ui-tokens/ tokens + contrast test
packages/{typescript-config,eslint-config}
supabase/           (M6) migrations · tests
docs/               this plan · GSE_FORMAT · MACRO_CONVENTIONS · PRODUCT · GLOSSARY · DECISIONS · BACKLOG · DATA_SOURCES · AGENT_WORKFLOW · SETUP · handoffs/
scripts/            bootstrap-github.sh · check_frontmatter.py
tests/harness/      hook tests (pytest, Python 3.9 and 3.12)
Makefile            setup · lint · format · typecheck · test · test-core · hooks-test · ci
```

---

## 12. Quality gates

`make ci` = prettier check, eslint, `tsc --noEmit` per package, vitest, the gse-core suite, hook tests on 3.9 and 3.12. CI adds gitleaks (full history), semgrep (`p/typescript p/secrets p/github-actions`), trivy (fs: vuln, misconfig, secret; CRITICAL/HIGH), and the frontmatter check. Required checks are named in `.github/rulesets/main.json`. Playwright smoke runs in the web job.

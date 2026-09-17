# Architecture Decision Records

Decisions already made. Read before proposing an alternative. If you believe
one is wrong, open a new ADR superseding it rather than quietly deviating.

Format: Status / Context / Decision / Consequences. Status is `Proposed`
until the repository owner flips it to `Accepted`; no agent does.

---

## ADR-0001 — Agent operating model: conductor, roles, independent review, autonomous merge

**Status:** Accepted (2026-09-14)

**Context:** The owner runs the same model in two sibling repositories. The main Claude session has the most context and the least isolation; feature code written there is neither reviewed independently nor reproducible. Tickets are small and parallelisable.

**Decision:** The main session orchestrates only. `implementer` and `test-writer` build in isolated worktrees; `code-reviewer` grades every branch spec-first, `domain-reviewer` and `security-reviewer` by area; `pr-shepherd` opens the PR, resolves every thread, and squash-merges autonomously when required checks are green, threads are resolved, and reviewer verdicts are clean. Test-writer / implementer separation is mandatory for `packages/gse-core/src/**` and migrations. Subagents cannot edit the harness, ADRs or the backlog; hooks enforce it.

**Consequences:** Throughput scales with independent tickets. The backlog must be written as agent-sized units with verifiable acceptance. The owner's role is credentials, real fixtures, ADR acceptance, and product calls. A hook gap (deletion of harness files) is handled by allowing the conductor, not subagents, to delete from the shell.

**Amendment (2026-09-14):** Graders and implementation share one branch and one PR. For `packages/gse-core/src/**` and migrations a `test-writer` instance pushes the graders (`it.fails`) as the first commits on the ticket's branch; a different `implementer` instance builds on them and activates each by the `it.fails` → `it` flip only, which `code-reviewer` checks against the last grader commit. A review verdict counts blockers only — a broken hard invariant or acceptance criterion, or a defect a probe reproduces with a realistic input — and a re-review reads only the fix diff; everything else is a non-blocking follow-up in the PR body, not a new ticket or another round unless the conductor promotes it. `security-reviewer` reviews running code where the threat model puts risk (server routes, auth, RLS, secrets, workflow permissions, the import decoders' implementations), not grader-only branches or the shell-guard tripwire. Evidence (`scripts/dispatch_stats.py` over the 2026-09-13/14 transcripts): review took 40% of subagent output tokens, grader writing 37% and building 20%, while no `gse-core` implementation merged; the six separate grader PRs (M1-01T…M1-06T) took 5–10 h each from open to merge; security re-reviews of test-only branches produced the M1-01T2…M1-04T2 grader tickets that then blocked every M1 implementation ticket; PR #25 spent six security rounds on the tripwire. Those T2 tickets, including the M1-01T2 named in ADR-0011's third amendment, are retired into non-blocking hardening notes under M1-01…M1-04 in `docs/BACKLOG.md`. Status unchanged.

---

## ADR-0002 — Stack: pnpm + Turborepo workspace, Next.js App Router, Supabase, Vercel, Anthropic SDK server-side

**Status:** Accepted (2026-09-16)

**Context:** The owner's other TypeScript products use this exact stack; conventions, hooks and CI patterns transfer. The app is a client-heavy editor with a small server surface (AI routes, later sync).

**Decision:** `apps/web` is Next.js (App Router, React 19, TS strict, Tailwind 4). Packages are pure TS. Vitest + Playwright. Supabase (Postgres, Auth, RLS) for optional cloud features from M6; no separate API service. Vercel hosting. `@anthropic-ai/sdk` only in server routes with rate limiting and prompt caching.

**Consequences:** No backend to run for M1–M5. Supabase-specific rules (RLS, migrations) apply only from M6. Anything that needs long-running compute (none foreseen) would need a new ADR.

---

## ADR-0003 — `packages/gse-core` is the load-bearing, framework-free package

**Status:** Accepted (2026-09-16)

**Context:** The schema, codec, compiler simulator and validator are the correctness core; the editor, wizard, AI routes and future companion tools all need the same logic.

**Decision:** `@gse/core` is pure TypeScript with no React, DOM or network dependency. It owns: Zod schema (lossless), CBOR/deflate/base64 codec, legacy decoder, compiler simulator mirroring `Storage.lua processAction`, validator with rule ids, click simulator, spell name↔id translation interface. Everything else consumes it and never re-implements its math. Its graders are written by `test-writer`.

**Consequences:** UI work can proceed against the package API while the package is still being built; the API surface is a contract documented in the plan. Node-only adapters (Buffer) are isolated so the package runs in the browser.

---

## ADR-0004 — Emit `!GSE3!` only; decode legacy for import; never emit `!GSE3!+`; omit `Checksum`; populate `Dependencies`

**Status:** Accepted (2026-09-16)

**Context:** Source-verified facts in `docs/GSE_FORMAT.md`: current GSE imports only the CBOR/DEFLATE/Base64 `!GSE3!` format; the legacy encoder was deleted in 3.3.00; `!GSE3!+` is a DRM envelope for paid content; the v1 checksum is salted with client-only values; a missing `Dependencies` table makes GSE load every variable at login.

**Decision:** As titled. `GSEVersion` is emitted as the lowest numeric version that accepts our output (initially `3300`, verify). Unknown prefixes throw a typed error and are a stop-and-ask.

**Consequences:** Pre-3.2.28 Classic users cannot import our output; they can import into a current GSE and re-export. Old forum macros remain importable via the legacy decoder. We never touch protected content.

---

## ADR-0005 — Creations are immutable revisions

**Status:** Accepted (2026-09-16)

**Context:** "Come back and revise" and an AI feedback loop both need history; a mutable row loses the state the player reported on.

**Decision:** Every save inserts a `revision` (content hash of canonical CBOR bytes, parent revision, author, note, game version). Creations are pointers to their latest revision. Diffs are structural over the decoded model. No update or delete of revisions; creations are soft-deleted.

**Consequences:** Storage grows; lists paginate. Deduplication by content hash makes repeated saves free. The local (IndexedDB) and cloud (Postgres) schemas share the same shape.

---

## ADR-0006 — Local-first; cloud is an optional later claim

**Status:** Accepted (2026-09-16)

**Context:** The owner's product principle: no account to get an answer. A macro author expects to paste and go.

**Decision:** The editor, wizard, simulator and export work entirely offline against IndexedDB (Dexie). Supabase sync, auth and sharing arrive in M6 as an opt-in claim that uploads local revisions by content hash. No M1–M5 page imports a Supabase client.

**Consequences:** Cross-device continuity is absent until M6. Export/import of a whole workspace as a file ships with M2 as the interim backup path.

---

## ADR-0007 — Game data is generated from DB2 exports, versioned by patch; the Blizzard API is a convenience only

**Status:** Accepted (2026-09-16)

**Context:** "Which spells does spec S have at level N" is not exposed by the Blizzard Game Data API; it derives from DB2 tables (`SkillLineAbility`, `SpellLevels`, `SpecializationSpells`, …) available as CSV from wago.tools. The sibling project's rule stands: no core feature may depend on the Blizzard API being up.

**Decision:** `packages/wow-data/scripts/build-from-wago.ts` generates `data/<game_version>/` from named wago.tools builds; generated files are committed and never hand-edited; old versions are never deleted. The Blizzard API is used only for M7 character import (level/spec) with fixtures for tests. Icons are referenced by name and served from the public CDN; no Blizzard image assets are committed (licensing is a stop-and-ask).

**Consequences:** Patch day is a generator run plus template review (`/patch-day`). Data-source details are `verify` until M3-00 confirms them.

---

## ADR-0008 — The AIO wizard is a deterministic generator with AI refinement on top

**Status:** Accepted (2026-09-16)

**Context:** GSE cannot react to combat state, and a language model cannot be trusted to count compiled steps or remember which spell unlocks at level 23. The value is correctness plus adaptation to the player's habits.

**Decision:** Templates (`packages/rotations`, with per-line provenance) + unlock data (`@gse/wow-data`) + the compiler simulator and validator (`@gse/core`) produce the bundle. Claude, via server routes with tool-use against those same packages, explains the output, adapts it to stated habits (auto-target, cooldown mode, AoE strategy), critiques against the rule catalogue, and proposes revisions from in-game feedback. Every proposal is validated and shown as a diff the player accepts; nothing is applied silently. Prompts state GSE's limits verbatim.

**Consequences:** The AI can never produce an export the validator would reject. Specs without curated templates get model-drafted templates marked `verify` with citations (M5-05), reviewed before promotion.

---

## ADR-0009 — No live external API calls from tests or CI; fixtures are real captures with provenance

**Status:** Accepted (2026-09-16)

**Context:** Rate limits are shared; wire-format claims must be proven against strings the game produced; the format has changed twice in eighteen months.

**Decision:** Tests replay fixtures. GSE fixtures are added only through `/fixture` with consent and an index row; off-client strings are labelled `synthetic` and never stand alone for a wire-format claim. wago.tools downloads happen in an explicit, cached fetch step, never in CI.

**Consequences:** M0-04 (owner captures) gates the codec's final acceptance; codec tickets can land against synthetic fixtures first with the round-trip test marked accordingly.

---

## ADR-0010 — Spell ids, never names, in emitted macro lines

**Status:** Accepted (2026-09-16)

**Context:** Names differ by locale and change with talent renames; the GSE editor itself stores ids and translates for display.

**Decision:** Generated and edited lines use spell ids; the editor shows the name and icon from `@gse/wow-data` at the creation's game version and offers the `$$` absolute-reference form when a base-spell substitution would be wrong. Imported name-based lines are kept as-is and flagged `W_SPELL_NAME`.

**Consequences:** The name↔id table must exist per game version before the editor can display names (M1-07 interface, M3-01 data).

---

## ADR-0011 — Prototype-pollution keys are dropped visibly or rejected, never preserved

**Status:** Accepted (2026-09-16)

**Context:** The lossless invariant ("unknown fields are preserved, not dropped") was first read to require keeping an own `__proto__` key at every level of the model (conductor ruling on M1-01T). The security review of PR #14 showed that zod 4 strips `__proto__` on purpose, that no real GSE export has been shown to carry such a key at a structural level (the only source is a crafted string), and that a model carrying one is a working prototype-pollution payload for downstream code: `Object.assign`, for-in copies and JSX prop spreads replace the copy's prototype, and a hand-written recursive merge pollutes the global `Object.prototype`. The model flows into IndexedDB (M2), AI proposals and their accept/diff (M5), and shared revisions (M6).

**Decision:** At structural levels (MetaData, Version, every block kind including Loop/If children, Variable, Macro, Collection payload) an own `__proto__` key is dropped from the parsed model and reported as `W_PROTO_KEY_DROPPED` with its path; it is never dropped silently. In name-keyed records, a Collection member named `__proto__`, `constructor` or `prototype` is rejected with `E_RESERVED_NAME`; a `Versions` key that is not a canonical integer (including `__proto__`) is rejected as today. `constructor` and `prototype` keys at structural levels remain own data properties (zod keeps them). Parsed models are ordinary objects whose prototype is `Object.prototype`; Loop and If children are rebuilt from parsed output, never returned as references to the caller's input. `packages/gse-core` carries pollution guardrail tests (JSON and `structuredClone` round trips leave `Object.prototype` untouched), and ticket M1-09 adds a lint ban on unsafe copy patterns for model objects across `apps/web` and `packages/**`.

**Consequences:** A crafted string with a `__proto__` field still imports, minus that key, with a visible warning. A player who names a sequence `__proto__`, `constructor` or `prototype` gets a clear import error; no such name has been observed. Every future clone, merge or diff helper in `@gse/core` inherits the guardrail tests. The lossless invariant now explicitly excludes these three reserved names.

**Supersedes:** the 2026-09-13 conductor ruling on M1-01T that `__proto__` be preserved as an own data property (never an ADR).

**Amendment (2026-09-13):** `E_RESERVED_NAME` applies to a Collection member named `__proto__` only. GSE lets a player name a sequence, variable or macro `constructor` or `prototype`, so refusing those would refuse strings the game produced (AGENTS.md stop-and-ask); as own data properties on an ordinary object they carry no pollution by themselves, and the pollution guardrail tests cover the merge risk. Members named `constructor` or `prototype` are kept.

**Amendment (2026-09-13, second):** "Structural levels" means every depth of the imported value, not only the modelled objects. An own `__proto__` key is dropped and reported as `W_PROTO_KEY_DROPPED` at its exact dotted path wherever it appears: inside unknown or catchall keys, inside `z.unknown()` fields (`MetaData.TOC`, `Version.KeyPress`, `Sequence.WeakAuras` and the like), inside arrays within those, and as a record key (`MetaData.Talents`). Evidence: the M1-01T security re-review showed a `__proto__` nested in an unmodelled subtree survives schema parsing and pollutes `Object.prototype` through a naive deep merge. The pollution guardrail tests run through `parseWithFindings`, the seam that performs the drop, not only through the schema.

**Amendment (2026-09-14, third):** The first amendment's claim that the pollution guardrail tests "cover the merge risk" was too strong. Those tests prove that parsing does not pollute; they do not stop downstream code from polluting while copying a model that legitimately keeps a `constructor` key with a `prototype` value inside it. A hand-written recursive merge over `Object.keys` with bracket assignment pollutes `Object.prototype` (M1-01T security re-review, probe ii). Consequences: `@gse/core` exports a single `cloneModel`/`mergeModel` pair graded against both polluting payloads, M1-09's lint bans hand-written recursive copies or merges of model objects that assign keys by bracket, and grader ticket M1-01T2 tightens the guardrail checks to full prototype snapshots.

---

## ADR-0012 — Third-party GSE macro sources: open to research and reuse for private use; attribute for traceability; never bulk-republish

**Status:** Accepted (2026-09-16)

**Context:** GSE-Architect is currently the owner's personal, non-published tool, and the owner has permission from the macro authors/owners they work with. Publicly shared GSE macros (wowlazymacros.com, gse.tools, forum posts) are needed for two honest purposes: researching the wire format and competitive landscape, and seeding a real fixture corpus and wizard/AI benchmarks. The original AGENTS.md "stop and ask" conflated *reading* with *scraping*, and DATA_SOURCES' "we cite, we do not republish bodies" conflicted with committing an attributed fixture. This ADR sets the sourcing posture for private use.

**Decision:** For this private, non-published, permissioned tool, reading, researching and reusing publicly shared macros is open — read them, analyse them, and incorporate specific strings as fixtures or corpus without a per-use escalation. Every incorporated third-party string carries a provenance row (author as published, source URL, capture date) for traceability; attribution is good practice, not a gate. We do not bulk-mirror or republish another site's macro catalogue wholesale, and we never present another author's macro as ours. Protected content is unchanged (ADR-0013): a plain `!GSE3!` string the owner has rights to may be decoded for private analysis; the `!GSE3!+` DRM envelope is never produced or stripped, and protected content is not redistributed. Blizzard image assets are still never committed.

**Consequences:** Elfyau's publicly shared Devastation collection is a valid attributed fixture (author + source URL recorded); a crawler that mirrors dozens of macros is not. Supersedes the blanket "scrape Wowhead, wowlazymacros or gse.tools" prohibition in AGENTS.md "Stop and ask"; `docs/DATA_SOURCES.md` "WoW Lazy Macros" carries the operational specifics. **Revisit before any public or distributed release:** the redistribution and licensing calculus changes the moment this stops being a private tool, and this decision must be re-argued then.

---

## ADR-0013 — Personal-use posture: what holds regardless of who uses the tool

**Status:** Accepted (2026-09-16)

**Context:** The tool is currently for the owner's personal use, which relaxes the sourcing and redistribution posture (ADR-0012). That relaxation is deliberately scoped: it does not touch the invariants that make an export work in-game, and it does not move a small set of honesty, secrets and DRM lines. This ADR records what "personal use" does *not* change, so future "expand and improve" work aims at the sourcing and feature tier and not at these.

**Decision:** Independent of who uses the tool, these hold. **Correctness (why a macro imports and runs in WoW at all):** every emitted export decodes and validates via `@gse/core`; CBOR integer keys stay integers; unknown fields are preserved on decode, including a game-emitted `Checksum`; revisions are immutable; game data is versioned, never overwritten. **Honesty:** no code path, string, prompt or generated comment may claim or imply a sequence reacts to combat state (buffs, cooldowns, resources, health, enemy count) — GSE cannot read it, and the tool must not imply otherwise even to a single user. **Secrets:** credentials are never committed and stay server-side; the Blizzard client secret leaked into a session transcript must be rotated. **DRM:** we never produce or strip the `!GSE3!+` envelope, and never bypass a protection flag in order to redistribute.

**Consequences:** "Expand and improve" work targets the sourcing and feature tier (ADR-0012, a richer corpus, deeper Blizzard character pre-fill, library critique), not these lines. Relaxing any line here requires a superseding ADR that argues the specific case on its own merits, not a blanket appeal to personal use.

---

## ADR-0014 — Server deployment (Vercel) for the AI and Blizzard import

**Status:** Accepted (2026-09-16)

**Context:** The AI routes (M5) and the Blizzard character import (M7) need a server: an API key and a client secret that must stay server-side, and a request path a static export cannot provide. The app currently ships as a static GitHub Pages export (`output: "export"`), so both features are dead on the live URL — a finished, tested AI engine with nowhere to run. ADR-0002 already names Vercel as the intended host and ADR-0006 makes the editor local-first.

**Decision:** Deploy `apps/web` to Vercel so the AI routes and character import run for real, with `ANTHROPIC_API_KEY` and the Blizzard client secret held server-side only, rate limiting and prompt caching as already built. The editor, wizard, simulator, store and export stay fully functional offline against IndexedDB (ADR-0006 unchanged); the static/local build remains a supported fallback that simply lacks the server-backed features. This amends ADR-0006's "cloud is a later claim" only for the compute surface (AI + import), not for storage — storage stays local until M6.

**Consequences:** A hosted surface exists to secure and monitor; the secrets boundary (ADR-0013) applies in production, not just in tests. The GitHub Pages preview stays as a no-server demo and its copy must say the AI and import need the server. No long-running compute is introduced; anything that needs it (e.g. hosted SimC for scoring) is a separate decision (ADR-0017).

---

## ADR-0015 — Local companion app for direct WoW-folder integration

**Status:** Accepted (2026-09-16)

**Context:** The owner wants to push macros straight into WoW and pull existing ones back — genuine addon integration a browser sandbox cannot do. This is exactly the capability that, in the wrong hands, produced the `gse-companion-disclosure` incident: a companion app that scanned `SavedVariables` on a schedule and could delete a competitor's data. Direct filesystem access reverses the browser-only, no-filesystem posture the web app has held.

**Decision:** Build a small desktop companion (Tauri or Electron) that reads and writes the owner's WoW folder — WTF SavedVariables and the macro store — and syncs with the web app. The reversal is scoped to the companion component only: the web app stays browser-only. The companion operates under strict, disclosure-informed trust rules that are hard invariants for it: it touches **only the user's own files**; every read and write is **transparent and user-initiated or clearly disclosed**; it sends **no telemetry** and **never transmits file contents off the machine**; it **never modifies another addon's data** without an explicit action the user takes; and it honours the DRM line (ADR-0013) — never producing or stripping `!GSE3!+`. It is opt-in, not required to use the tool.

**Consequences:** A new packaged artifact to build, sign and update, plus a filesystem trust surface to design carefully and document plainly (the trust stance becomes a feature, in direct contrast to the disclosure). Correctness and honesty invariants (ADR-0013) apply to whatever it writes into the game exactly as they apply to an export string. The web app's browser-only guarantee is unchanged.

---

## ADR-0016 — A general (plain) WoW macro builder as a first-class pillar

**Status:** Accepted (2026-09-16)

**Context:** GSE is one kind of macro; players also write plain WoW macros (conditionals, modifiers, `/castsequence`, `#showtooltip`, targeting). The tool already understands macro syntax through the validator catalogue. `docs/PRODUCT.md` "Later, on purpose" anticipated importing and decomposing plain macros; the owner now wants a full builder, not just import.

**Decision:** Add a general macro builder alongside the GSE tooling: create, edit and delete plain character and account macros, with helpers for conditionals, modifiers, `/castsequence`, `#showtooltip` and target lines, under the same validate-before-you-save discipline. Plain macros reuse the existing macro-line validation where it applies; they are a distinct creation type, not forced through the GSE codec. The honesty invariant holds — a plain macro's conditionals are macro-time `[…]` conditions, which is not combat-state reactivity and must not be described as if it were.

**Consequences:** A second authoring surface and creation type to model, store and (via ADR-0015) sync into the game. The distinction between what a macro `[condition]` can and cannot do becomes copy we must get right. Broadens the tool from "GSE editor" toward "macro workbench" per `docs/ROADMAP.md`.

---

## ADR-0017 — Rotation quality scoring via SimulationCraft APL mapping

**Status:** Accepted (2026-09-16)

**Context:** Players cannot easily tell whether a GSE rotation is good. The MIT-licensed `gse-makrowerkstatt` demonstrates a method: reconstruct a GSE sequence's step advancement as a SimulationCraft APL and sim it, scoring the sequence against a theoretical optimum. This aligns with the existing `packages/rotations/corpus` benchmark work (M3-06).

**Decision:** Add a rotation quality score that maps a sequence to a SimC APL and reports how close to optimal it runs, plus targeted lint (the DPS-penalty heuristics — precombat summons, auto-attack requirements, cooldown timing — are reusable as validator-adjacent advice). We may study and reimplement `gse-makrowerkstatt`'s approach with attribution (MIT permits it); we do not vendor GSE addon Lua. SimC is a heavy local dependency, so where it runs — a backend job on the Vercel deployment (ADR-0014) or the local companion (ADR-0015) — is decided at implementation time and recorded here as an amendment; scoring is never claimed to be exact where it is an estimate.

**Consequences:** A compute dependency (SimC) that does not belong in the browser and must not run in tests or CI against a live binary (ADR-0009 — record and replay). The score is advisory and must be labelled as an estimate, not a guarantee, consistent with the honesty posture. Attribution to `gse-makrowerkstatt` is required wherever its method is used.

---

## ADR-0018 — Deeper AI coaching with a cross-revision learning loop

**Status:** Accepted (2026-09-16)

**Context:** The AI today is one-off: explain, critique, revise on request. The owner wants it integral — an assistant that learns from the player's revisions and in-game feedback and proactively guides improvement. The immutable-revision history (ADR-0005/M2-05) and the feedback loop (M5-04) already capture the raw material.

**Decision:** Build a coaching layer over the existing AI that reads the player's own revision history and in-game feedback for a creation and proactively proposes the next improvement, grounded — as today — in `@gse/core` validation and the rule catalogue, never inventing rules. It coaches how the player *builds and revises* the macro; it never claims, and must never imply, that the macro reacts to combat state mid-fight (ADR-0013, hard invariant). All AI output remains untrusted input: parsed as data, validated, and shown as a proposal the player accepts — never applied silently, never reaching `eval`, a URL, a path or a write. "Learning" means using the player's own stored revisions as context, not training a model on their data.

**Consequences:** The coach needs read access to a creation's revision graph and feedback, which the local store already holds; on the server (ADR-0014) the no-PII logging line (ADR-0013 secrets/honesty) still applies. The honesty invariant is the sharpest constraint here and is restated deliberately: a more proactive, more fluent coach is exactly where an over-claim about combat-state reactivity would be most tempting and most damaging.

# Real-world macro corpus and wizard benchmark (M3-06)

A small, attributed corpus of real, publicly shared GSE3 macros, and a
**structural** comparison against the AIO wizard's generated output. This is
never a DPS, throughput or performance claim, and it never asserts that any
macro — real or generated — reacts to combat state. GSE cannot read combat
state; a "priority" is statistical weighting compiled out of combat
(`AGENTS.md`). The comparison measures structure only: block usage, command
mix, gating conditionals, spell-reference style, compiled step count and block
lengths.

Regenerate the figures below with the graders in
`packages/rotations/tests/corpus.test.ts` and
`packages/rotations/tests/corpus-benchmark.test.ts`.

## What is shareable, and what we refuse

Shareable GSE content on GitHub is the **RegisterAddon Lua plugin package**
(`loaded.lua` + `sequences_manifest.lua`, or per-spec `gse/*.lua`), whose
sequences are plain Lua `MacroVersions` tables — the same format M7-03's
addon-pack generates. We ingest those tables.

The raw `!GSE3!` export strings people post are overwhelmingly `!GSE3!+`
ChaCha20-DRM envelopes (confirmed by the `JesperLive/gse-companion-disclosure`
and `ylt/azerite` disclosures). We **refuse** `!GSE3!+`: it is never produced,
never stripped, never added to the corpus (`AGENTS.md`; ADR-0012/0013). One
source (the warlock plugin manifest) embeds *plain* `!GSE3!` strings, but they
carry `Checksum: null`, which `@gse/core` rejects — a marker of tool
generation rather than an in-game export — so we ingest that author's Lua
tables instead. See `docs/DATA_SOURCES.md`.

## Corpus provenance

Machine-readable rows are in `provenance.json`. Pulled 2026-09-16.

| Spec (SpecID) | Sequence | Author | Source | Templated? |
| --- | --- | --- | --- | --- |
| Havoc DH (577) | `DemonHunter_Havoc_Leveling_Smart` | Bussyblastr Bargain Bin | [GSE3-DemonHunter-Midnight](https://github.com/jordanellis8686-wq/GSE3-DemonHunter-Midnight) | yes |
| Vengeance DH (581) | `DemonHunter_Vengeance_Leveling_Smart` | Bussyblastr Bargain Bin | [GSE3-DemonHunter-Midnight](https://github.com/jordanellis8686-wq/GSE3-DemonHunter-Midnight) | no |
| Demonology Warlock (266) | `WL_Demo_Leveling_Adaptive` | Bussyblastr Bargain Bin | [warlock-gse3-midnight](https://github.com/jordanellis8686-wq/warlock-gse3-midnight) | no |
| Destruction Warlock (267) | `Warlock_Destruction_Hellcaller_Leveling_Optimized` | Bussyblastr Bargain Bin | [warlock-gse3-midnight](https://github.com/jordanellis8686-wq/warlock-gse3-midnight) | yes |
| Affliction Warlock (265) | `Warlock_Affliction_Leveling_Optimized` | Bussyblastr Bargain Bin | [warlock-gse3-midnight](https://github.com/jordanellis8686-wq/warlock-gse3-midnight) | no |

**Coverage note.** The acceptance target of "≥ 1 attributed real macro per
templated spec" is bounded by what exists publicly and non-DRM. The only
author publishing non-DRM GSE3 RegisterAddon packages at pull time covers five
specs, two of which are templated in `@gse/rotations` (Destruction 267, Havoc
577). Those two are benchmarked against wizard output below; the other three
broaden the corpus and exercise both ingestion sub-patterns. Broadening to the
remaining templated specs is blocked on source availability, not on this
harness — every additional non-DRM Lua table drops straight into
`provenance.json` and the graders pick it up. (Reported as the M3-06 coverage
gap; a follow-up split can add specs as sources appear.)

## Structural measurements

Compiled step count is `compileVersion(...).stepCount` (GSE's implicit outer
`Loop{Repeat=1}` over `[PreMacro…, Priority-Loop, PostMacro…]`); the limits are
255 compiled steps and 255 characters per block.

| Spec | Versions | Body lines | Compiled steps | > 255 steps? | `/cast` | `/castsequence` | `[known:]` | `[mod:]` | `/run` | combat-state Lua probes | cast-by-name | structured spell-id blocks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Havoc 577 (corpus) | 1 | 23 | **280** | **yes** | 31 | 0 | 31 | 4 | 0 | 0 | 31 | 0 |
| Havoc 577 (wizard) | 1 | 4 | 41 | no | 3 | 0 | 0 | 3 | 0 | 0 | 0 | 4 |
| Destruction 267 (corpus) | 1 | 5 | 16 | no | 13 | 0 | 1 | 8 | 1 | 2 | 13 | 0 |
| Destruction 267 (wizard) | 1 | 5 | 21 | no | 1 | 0 | 0 | 1 | 0 | 0 | 0 | 5 |
| Vengeance 581 (corpus) | 1 | 16 | 140 | no | 24 | 0 | 24 | 4 | 0 | 0 | 24 | 0 |
| Demonology 266 (corpus) | 1 | 11 | 66 | no | 18 | 0 | 0 | 7 | 0 | 0 | 18 | 0 |
| Affliction 265 (corpus) | 1 | 8 | 37 | no | 16 | 0 | 0 | 8 | 1 | 2 | 16 | 0 |

### Deltas — what the real authors do that our generator does not

- **They overrun the step budget.** The Havoc macro compiles to **280 steps**
  (a 23-line Priority loop of 276, plus its PreMacro/PostMacro lines), past
  GSE's 255-step ceiling — it throws a Lua error in game that the player cannot
  read. The wizard compiles the same spec to 41 steps and is gated by
  `E_STEPS_255` (M4-03) before it can ship one.
- **They cast by spell name.** Every corpus body line is `/cast <Name>` (102
  bare-name `/cast` references across the five entries, the `nameInCastText`
  metric: 31 + 24 + 16 + 18 + 13); the wizard emits structured
  `spell`-id blocks (locale- and rename-proof, and what the GSE editor stores).
- **They gate every line with `[known:<Name>]`** (Demon Hunter package) — a
  belt-and-suspenders levelling guard on top of the secure button's own
  skip-when-unlearned behaviour. The wizard relies on the secure button alone.
- **They embed combat-state-reading Lua.** The warlock package prepends a
  `/run … GSEStore[…]` hero-talent probe and a ~1.9 KB `PreMacro` block that
  reads `UnitPower`, `GetPlayerAuraBySpellID` and `GetSpellCooldown` into
  `GSEStore`. **No priority line consumes any of it** — the body is plain
  `/cast [nochanneling] <Name>` lines. GSE compiles the priority out of combat,
  so the stored state cannot change which spell the button fires: it is dead
  weight. The wizard emits none of it.
- **They pack utility into `KeyPress`/`KeyRelease`.** Targeting, `/startattack`,
  `/use 13/14` trinkets and modifier-gated cooldowns live in the inert
  `KeyPress` block (8–11 lines per entry). These are GSE2 carry-over that GSE3
  never compiles; the wizard keeps interrupts/defensives/burst out of the body
  by design and gates burst with `[mod:*]`.

### Deltas — what our generator does that the corpus does not

- Models the body as **structured spell-id steps** that the secure button skips
  when unlearned, rather than macro-text `/cast` lines.
- Ships **single-target and AoE routes** (multiple `Versions`) where every
  corpus entry ships one.
- Keeps every output **inside the step and block budgets** with the compiled
  totals printed in the activation guide.

## Improvements identified

### Improvement 1 — Offer explicit `[known:<id>]` gating in the generator

Real authors gate every levelling line with `[known:<Name>]`; our generator
relies on the secure button skipping an unlearned `spell`-type step. Both are
valid, but explicit `[known:<id>]` gating (by id, not name) is a
belt-and-suspenders guard that also documents intent and survives a step being
promoted out of a Loop. Add it as an option to the deterministic generator
(`packages/rotations/src/generate.ts`, M4-02) using ids from `@gse/wow-data`,
per the levelling rule in `.claude/rules/wizard.md`. Never emit `[talent:x/y]`
(removed in 10.0) — the corpus confirms real authors already avoid it (0 uses).

### Improvement 2 — An honesty lint for combat-state Lua in imported macros

The warlock entries embed `/run` probes and `PreMacro` Lua that read auras,
resources and cooldowns into `GSEStore`, yet no priority line consumes them.
The import-and-critique route (M5-06) and the critique-against-the-catalogue
route (M5-03) should detect this pattern — `/run` plus `UnitPower` /
`GetPlayerAuraBySpellID` / `GetSpellCooldown` / `GSEStore` with no consuming
conditional — and warn, honestly, that GSE compiles the priority out of combat
so the stored state cannot branch the rotation. This is exactly the
misconception the tool exists to correct (`AGENTS.md`; `docs/MACRO_CONVENTIONS.md`
honesty lint). It is a warning, not a rejection: the macro still imports.

### Improvement 3 — Surface the compiled step budget on import, not just on generate

The Havoc corpus macro compiles to 280 steps and Lua-errors in game. The
generator already gates its own output with `E_STEPS_255` and a step-budget UI
(M4-03), but an *imported* third-party macro (M5-06) needs the same compiled
step count and block lengths shown up front, with the `E_STEPS_255` finding
explained in words ("this macro is 25 steps over GSE's limit and will error in
game"). Wire the M4-03 step-budget surface into the M5-06 import flow.

### Improvement 4 — A `KeyPress` utility bundle in the wizard output

Real authors consistently pack targeting, `/startattack`, trinket `/use 13/14`
and modifier-gated cooldowns into the inert `KeyPress` block. The wizard could
offer the same as an optional utility bundle in the generated output
(`docs/IMPLEMENTATION_PLAN.md` §5 "Bundle"; M4-01 modal), clearly labelled as
GSE2 carry-over that GSE3 does not compile, so players who expect that layout
find it without hand-editing.

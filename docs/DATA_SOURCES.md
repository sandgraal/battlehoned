# Data sources

Per source: what we use it for, auth, limits, where the fixtures live, terms,
and a dated breakage log. ADR-0009: nothing under `packages/*/tests/` calls
any of these live; CI replays fixtures. Items tagged **verify** are pending
ticket M3-00 (the research agent covering them was cut off by a rate limit
on 2026-09-13).

## GSE addon source (format authority)

- **Use:** the wire format, block model, compiler semantics, spec table.
  `docs/GSE_FORMAT.md` cites it by file and line.
- **Where:** `https://github.com/TimothyLuke/GSE-Advanced-Macro-Compiler`.
  Reference commit `81c48f17` (2026-09-10). Clone it locally to settle
  questions; `WebFetch` on `raw.githubusercontent.com` is allowed.
- **Licence:** unconfirmed in the repository as of the reference commit
  (**verify**). We read it as a reference and never vendor or copy code;
  the sample macros under `Deprecated/OldSampleMacros/` are cited as
  structure, not shipped.
- **Also useful in the repo:** `spec/*_spec.lua` and
  `spec/seqdelta_cbor_fixtures.lua` (busted tests with CBOR fixtures —
  label `synthetic` if used), `GSE/Localization/ModL_enUS.lua` (UI strings
  that double as the step-function spec).
- **Wiki:** `…/wiki/GSE-3.3-Block-Specification`, `…/wiki/Useful-Variables`,
  `…/wiki/Editing-Sequences`, `…/wiki/Understanding--castsequence`,
  `…/wiki/GSE-3.2-and-The-War-Within-%E2%80%90-Catchup`,
  `…/wiki/KeyBinding-and-Actionbar-Overrides`.

## wago.tools DB2 exports (game data)

- **Use:** classes, specs, spells, learn levels, icons per patch (ADR-0007).
- **Tables:** `ChrClasses`, `ChrSpecialization`, `SkillLineAbility`,
  `SpellLevels`, `SpecializationSpells`, `SpellName`, `SpellMisc` (icon
  file data id), `Spell`. Exact CSV column names and the join keys for
  "spells for spec S at level N" are **verify** (M3-00).
- **Access:** CSV download per table per build from `https://wago.tools/db2/<Table>?build=<x.y.z.nnnnn>`
  (**verify** the exact URL shape and whether an API key or rate limit
  applies). Downloads go to `packages/wow-data/.cache/` (gitignored) in an
  explicit fetch step; CI never fetches.
- **Terms:** wago.tools is a community mirror of Blizzard client data; the
  data is Blizzard's. We store derived facts (ids, names, levels), not
  binary assets. **verify** attribution wording.

## Blizzard Battle.net API (convenience only)

- **Use:** M7 character import (level, active spec) for characters the
  player names. Never a dependency for any M1–M6 feature.
- **Auth:** OAuth 2.0 client credentials at `https://oauth.battle.net/token`;
  app token suffices for Game Data and public Profile endpoints;
  `wow.profile` scope only for account-scoped endpoints.
- **Limits:** documented 36,000 requests/hour and 100/second per client.
  **verify** on the developer portal before launch.
- **Endpoints:** `/profile/wow/character/{realm}/{name}` and
  `…/specializations` (namespace `profile-{region}`);
  `/data/wow/playable-specialization/{id}`, `/data/wow/spell/{id}` and
  `/data/wow/media/spell/{id}` (namespace `static-{region}`). Spells-by-level
  is **not** exposed. Talent loadouts vanished from the specializations
  endpoint in 11.2 (Aug 2025) per the sibling project; not needed here.
- **Fixtures:** `packages/wow-data/fixtures/blizzard/`, bearer token and
  `Authorization` header stripped at capture.
- **Terms:** non-commercial restriction and attribution requirements.
- **Regions:** `us`, `eu`, `kr`, `tw`; `cn` uses a separate gateway and is
  out of scope.

## Wowhead tooltips

- **Use:** hover tooltips for spells by id via the official script
  (`https://wow.zamimg.com/js/tooltips.js`) with the required attribution.
  No scraping of pages or data. Icons via the public icon CDN
  (`https://wow.zamimg.com/images/wow/icons/large/<icon>.jpg`) referenced
  by name, never committed. **verify** current attribution wording.

## SimulationCraft action priority lists

- **Use:** seed data for rotation templates (M3-04): the per-spec APLs in
  `engine/class_modules/apl/*.cpp` on `github.com/simulationcraft/simc`
  (12.x work lives on the `midnight` branch as of 2026-09).
- **Licence:** GPL. Read as data with a cited path and commit; never vendor
  code. Templates record `simc-apl: <path>@<sha>` per line.
- **Caveat:** APLs assume state GSE cannot read; only the ordering is
  reused, and the template author decides what survives.

## WoW Lazy Macros

- **Use:** community conventions and real-world example macros cited in
  `docs/MACRO_CONVENTIONS.md`; public-post fixtures with the URL recorded.
  `tools.wowlazymacros.com/gse-builder` is a competitor to review (M0-05).
- **Terms:** posts are their authors'; we cite, we do not republish bodies.

## warcraft.wiki.gg

- **Use:** WoW macro command and conditional reference (`Macro_commands`,
  `Macro_conditionals`, `MACRO_castsequence`, `API_C_EncodingUtil.*`).
  CC BY-SA; we cite, we do not copy.

## Breakage log

| Date | Source | What changed | Evidence | Decision |
|---|---|---|---|---|
| 2025-04-22 | GSE 3.2.28 | `!GSE3!` CBOR/DEFLATE/Base64 export format shipped for WoW 11.1.5 | commit `98ee2c10`; Patreon post "11.1.5 – New Export Format" | ADR-0004: emit `!GSE3!` only |
| 2025-12-01 | GSE 3.3.00 | Legacy encode and decode deleted; AceSerializer/LibCompress no longer loaded | commit `ee7bc6e0` | Legacy decoder is import-only convenience |
| 2026-03-13 | GSE | `MetaData.Talents` no longer written | commit `f7b3c452` (#1883) | Field is legacy/display-only in our model |
| 2026-09-13 | Research | Data-source research agent (wago.tools derivation, Blizzard spell/media endpoints, licensing) terminated by an API rate limit | this file's **verify** tags | Ticket M3-00 before M3-01 |

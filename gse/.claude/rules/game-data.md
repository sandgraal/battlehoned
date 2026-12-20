---
paths:
  - "packages/wow-data/**"
---

# Game data

- Data under `packages/wow-data/data/<game_version>/` is **generated** by `scripts/build-from-wago.ts` from wago.tools DB2 CSV exports (`SkillLineAbility`, `SkillLine`, `SkillRaceClassInfo`, `SpellLevels`, `SpecializationSpells`, `ChrSpecialization`, `ChrClasses`, `SpellName`, `SpellMisc` for icons). Which skill lines belong to a class is derived from the authoritative `SkillRaceClassInfo` × `SkillLine` join (CategoryID 7, class-named `DisplayName_lang`), not a `SkillLineAbility` `ClassMask` majority vote — the vote was wrong for Hunter/Priest/Druid and Evoker at 12.1.0 (M3-01, PR #55). Never hand-edit a generated file; fix the script and regenerate. The commit message names the wago.tools build.
- **Versioned, never overwritten.** A new patch is a new directory; old directories stay so old revisions still resolve names and icons. Never delete a prior `game_version`.
- The spec → class table (`specs.ts`) is hand-maintained and mirrors GSE `Statics.lua` `SpecIDClassList` (40 specs, class ids 1–13, `0` = Global). A change there cites the GSE commit.
- Tests assert known facts per version (spell X is learned at level N for spec S; every spec has a non-empty spell list; no spell id appears with two different names in one version). Facts marked `verify` in `docs/DATA_SOURCES.md` are not asserted until verified.
- No network at build or test time except the explicit `pnpm --filter wow-data fetch` step, which downloads CSVs into a gitignored cache; CI runs from committed data only.
- Icons: store the icon file name / id, resolve to the CDN URL at render time. Do not commit Blizzard image assets (licensing is a stop-and-ask).

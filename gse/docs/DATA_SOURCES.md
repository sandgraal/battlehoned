# Data sources

Per source: what we use it for, auth, limits, where the fixtures live, terms,
and a dated breakage log. ADR-0009: nothing under `packages/*/tests/` calls
any of these live; CI replays fixtures. Ticket M3-00 (2026-09-13) resolved
every **verify** tag below with dated evidence; a handful that could not be
independently confirmed in one session are still tagged **verify** with a
sentence on what blocked confirmation.

## GSE addon source (format authority)

- **Use:** the wire format, block model, compiler semantics, spec table.
  `docs/GSE_FORMAT.md` cites it by file and line.
- **Where:** `https://github.com/TimothyLuke/GSE-Advanced-Macro-Compiler`.
  Reference commit `81c48f17` (2026-09-10). Clone it locally to settle
  questions; `WebFetch` on `raw.githubusercontent.com` is allowed.
- **Licence:** confirmed 2026-09-13 at commit `942d1377` (2026-09-12,
  current `master` HEAD): `LICENSE` reads "Copyright (c) 2026 Timothy
  Minahan / All Rights Reserved", followed by an MIT-style disclaimer
  paragraph only (no grant of copy/modify/distribute rights). GitHub's own
  license detector agrees: `license.key = "other"`, `spdx_id = "NOASSERTION"`.
  This is **more restrictive than a permissive licence, not merely
  unconfirmed** — it strengthens the existing policy rather than changing
  it: we read the repository as a reference and cite it by file:line, and
  never vendor, copy, or redistribute its code, including the sample
  macros under `Deprecated/OldSampleMacros/` (cited as structure, not
  shipped). Source: `https://github.com/TimothyLuke/GSE-Advanced-Macro-Compiler/blob/master/LICENSE`.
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
- **Tables used:** `ChrClasses`, `ChrSpecialization`, `SkillLineAbility`,
  `SpellLevels`, `SpecializationSpells`, `SpellName`, `SpellMisc` (icon
  file data id), `SkillLine` and `SkillRaceClassInfo` (to identify each
  class's kit `SkillLine` authoritatively — added by M3-01, 2026-09-14,
  see step 2 and the breakage log), and `ManifestInterfaceData` (file id →
  file name, for icons; not read by M3-01, which stores the icon file id
  and resolves the name at render time). Column names and the join for
  "spells for spec S at level N" are confirmed below (2026-09-13, build
  `12.1.0.69814`).
- **Current live retail build (2026-09-13):** `12.1.0.69814` (Midnight).
  Confirmed two ways: `https://wago.tools/builds` lists per-product builds
  (`product: "wow"` = live retail, `"wowt"` = PTR, `"wowxptr"` = experimental
  PTR — as of today the newest `wow` row is `12.1.0.69814` from
  `2026-09-12`, while `12.1.5.x` builds on the same page are all `wowt`,
  matching the "12.1.5 is on PTR" status from Blizzard's 2026-09-03 patch
  notes); and a plain, no-auth JSON call:
  `curl https://wago.tools/api/builds/wow/latest` →
  `{"product":"wow","version":"12.1.0.69814",...}`. The pipeline script
  should call the latter rather than scrape the HTML page.
- **Access — CSV export:** `GET https://wago.tools/db2/<Table>/csv?build=<x.y.z.nnnnn>`
  (e.g. `.../db2/SkillLineAbility/csv?build=12.1.0.69814`) returns
  `Content-Type: text/csv` with a `Content-Disposition: attachment;
  filename="<Table>.<build>.csv"`. No API key, no auth header, and no rate
  limiting was observed downloading all 7 tables listed above sequentially
  with plain `curl` (a `Mozilla/5.0` `User-Agent` was used out of caution;
  the CSV endpoint itself returned 200 even without one in a spot check —
  it is Cloudflare-fronted like the rest of the site but not bot-gated for
  this route). Downloads go to `packages/wow-data/.cache/<build>/` (gitignored)
  in an explicit fetch step, one file per table; CI never fetches.
- **Access — small JSON API, no key, no HTML parsing needed:**
  `GET /api/builds` (every build wago.tools has processed, most recent
  first), `GET /api/builds/latest` (latest build per product), `GET
  /api/builds/{product}/latest` (e.g. `wow`, `wowt`, `wow_classic_era`),
  `GET /api/info/{fdid}` (file name for a FileDataID — see Icons below),
  `GET /api/files?version=<build>&format=csv|json` (every file in a
  build), `GET /api/casc/{fdid}` (raw file bytes by FileDataID). Listed on
  `https://wago.tools/apis`.
- **The DB2 web viewer itself** (`https://wago.tools/db2/<Table>`, no
  `/csv`) is an Inertia.js app; it returned HTTP 403 to `WebFetch` (likely
  a bot-detection rule keyed to that tool's request signature — the same
  block hit `wowdev.wiki`) but HTTP 200 to `curl` with a normal browser
  `User-Agent`. Its embedded page JSON (`data-page` attribute on `#app`)
  is a convenient way to read a table's current column list and default
  build without downloading the CSV, if ever scripted:
  `currentVersion`, `currentTable`, and `headers` keys.
- **Terms:** wago.tools is a community mirror of Blizzard client data; the
  data is Blizzard's. We store derived facts (ids, names, levels), not
  binary assets. No separate written Terms of Service page was found on
  the site (checked 2026-09-13: the Ziggy route table on every page lists
  no `terms`/`tos` route). `https://wago.tools/branding` publishes only
  logo-usage guidelines for wago.tools' own logo if we choose to credit
  the site visually (optional — do/don't-distort rules, no mandated
  attribution string); the footer copyright ("© 2021–2026 Wago Tools. All
  rights reserved.") covers the site itself, not the Blizzard game data it
  mirrors. No attribution string is required for using the CSV exports;
  citing the table name, build, and `wago.tools` as the source (as this
  file does) is our own convention, not a stated requirement.

### DB2 table columns (build `12.1.0.69814`, verbatim CSV header row)

```
ChrClasses:          Name_lang, Filename, Name_male_lang, Name_female_lang, PetNameToken,
                      Description_lang, RoleInfoString_lang, DisabledString_lang,
                      Hyphenated_name_male_lang, Hyphenated_name_female_lang,
                      CreateScreenFileDataID, SelectScreenFileDataID, IconFileDataID,
                      LowResScreenFileDataID, Flags, StartingLevel, SpellTextureBlobFileDataID,
                      ArmorTypeMask, Field_9_0_1_34490_018, MaleCharacterCreationVisualFallback,
                      MaleCharacterCreationIdleVisualFallback, FemaleCharacterCreationVisualFallback,
                      FemaleCharacterCreationIdleVisualFallback, CharacterCreationIdleGroundVisualFallback,
                      CharacterCreationGroundVisualFallback, AlteredFormCharacterCreationIdleVisualFallback,
                      CharacterCreationAnimLoopWaitTimeMsFallback, CinematicSequenceID, DefaultSpec, ID,
                      HasStrengthAttackBonus, PrimaryStatPriority, DisplayPower,
                      RangedAttackPowerPerAgility, AttackPowerPerAgility, AttackPowerPerStrength,
                      SpellClassSet, ClassColorR, ClassColorG, ClassColorB, RolesMask,
                      DamageBonusStat, HasRelicSlot

ChrSpecialization:   Name_lang, FemaleName_lang, Description_lang, ID, ClassID, OrderIndex,
                      PetTalentType, Role, Flags, SpellIconFileID, PrimaryStatPriority,
                      AnimReplacements, MasterySpellID_0, MasterySpellID_1

SkillLineAbility:    AbilityVerb_lang, AbilityAllVerb_lang, ID, SkillLine, Spell,
                      MinSkillLineRank, ClassMask, SupercedesSpell, AcquireMethod,
                      TrivialSkillLineRankHigh, TrivialSkillLineRankLow, Flags, NumSkillUps,
                      UniqueBit, TradeSkillCategoryID, SkillupSkillLineID, RaceMasks_0, RaceMasks_1

SpellLevels:         ID, DifficultyID, MaxLevel, MaxPassiveAuraLevel, BaseLevel, SpellLevel, SpellID

SpecializationSpells: Description_lang, ID, SpecID, SpellID, OverridesSpellID, DisplayOrder

SpellName:           ID, Name_lang

SpellMisc:           ID, Attributes_0..Attributes_16 (17 columns), DifficultyID, CastingTimeIndex,
                      DurationIndex, PvPDurationIndex, RangeIndex, SchoolMask, Speed, LaunchDelay,
                      MinDuration, SpellIconFileDataID, ActiveIconFileDataID, ContentTuningID,
                      ShowFutureSpellPlayerConditionID, SpellVisualScript, ActiveSpellVisualScript,
                      SpellID   [417,612 rows / ~44 MB at this build — large but usable; not
                      downloaded unless icon resolution is in scope for the run]

ManifestInterfaceData: ID, FilePath, FileName   [142,843 rows — file id → path/name, used only
                      to resolve SpellMisc.SpellIconFileDataID to an icon file name]
```

### Recipe: "spells for spec S at level N"

Given `SpecID` S (e.g. `70` = Retribution):

1. **Resolve the class.** `ChrSpecialization` row with `ID == S` gives
   `ClassID`. `ChrClasses` row with `ID == ClassID` gives the class name
   (only needed for logging/labels).
2. **Find the class's SkillLine.** Neither `ChrClasses` nor
   `ChrSpecialization` has a column pointing at the class's "kit"
   `SkillLine` id — it must be inferred. Compute `classBit = 1 <<
   (ClassID - 1)` (`SkillLineAbility.ClassMask` is a classic class
   bitmask: Warrior=1, Paladin=2, Hunter=4, Rogue=8, Priest=16, Death
   Knight=32, Shaman=64, Mage=128, Warlock=256, Monk=512, Druid=1024,
   Demon Hunter=2048, Evoker=4096). Group `SkillLineAbility` rows whose
   `ClassMask` **equals** `classBit` exactly (not just has the bit set —
   see ambiguity below) by `SkillLine` and take the `SkillLine` with the
   most rows. For Paladin (`ClassID=2`, `classBit=2`) this gives
   `SkillLine 800` with 47 rows against a next-highest of 16 — an
   unambiguous majority. Verified by inspecting the resulting spell names
   (Lay on Hands, Crusader Strike, Divine Shield, Judgment, Holy Shock,
   Consecration, …) — all genuine Paladin abilities. **Superseded for M3-01
   (2026-09-14):** the exact-`ClassMask` majority vote is only decisive for a
   few classes and picks the wrong line for others (Hunter/Priest/Druid get
   the shared placeholder line 810, Evoker the Dracthyr racial line 2808 —
   see the 2026-09-14 breakage-log entry). The M3-01 generator
   (`scripts/build-from-wago.ts`) instead reads the kit line authoritatively:
   `SkillRaceClassInfo` rows with `ClassMask == classBit` joined to
   `SkillLine`, keeping the one whose `CategoryID == 7` ("Class Skills") and
   whose `DisplayName_lang` equals the class name (which also separates Death
   Knight's kit 796 from its Runeforging line 960, both category 7). This adds
   two DB2 tables to the pipeline: `SkillLine` and `SkillRaceClassInfo`.
3. **Class-baseline spells.** Every `SkillLineAbility` row with `SkillLine
   == that class SkillLine` — **do not also filter by `ClassMask ==
   classBit`** here (see ambiguity below; several core leveling spells
   carry `ClassMask = 0` on this table). `Spell` is the spell id.
4. **Spec-specific spells.** Every `SpecializationSpells` row with
   `SpecID == S`. `SpellID` is the spell id; `OverridesSpellID`, when
   nonzero, names a class-baseline spell this one visually/functionally
   replaces for the spec (see ambiguity below — it was `0` for every
   Retribution row in this build even where an override relationship
   clearly exists in-game).
5. **Learn level.** For a spell id, find its `SpellLevels` row(s) with
   `DifficultyID == "0"` (other `DifficultyID` values are
   encounter/instance-scaling rows unrelated to character level — 34,351
   of 34,488 `SpellLevels` rows in this build are `DifficultyID 0`; the
   rest are 2, 4, 5, 7, 14, 18, 23, 149, 151). Effective level =
   `SpellLevel` if `SpellLevel > 0`, else `BaseLevel` if `BaseLevel > 0`,
   else "no fixed level" (talent-gated or a passive component with no
   independent unlock moment — do not treat this as level 0).
6. **Name.** `SpellName` row with `ID == spellId` → `Name_lang`.
7. **Icon.** See "Icons" below.
8. **Union and sort.** Combine the class-baseline and spec-specific lists,
   sort by effective level, and filter by `level <= N` for "spells
   available at level N". Spells with no fixed level are a separate
   bucket (talent choices), not part of a strict by-level list.
9. **Talent-tree join (found 2026-09-14, M3-03, PR #27).** Steps 1–8 miss
   most rotational spells. In build 12.1.0.69814, Blade of Justice, Divine
   Storm, Bloodthirst, Rampage, Recklessness, Pyroblast, Combustion and
   Scorch have no `SkillLineAbility` or `SpecializationSpells` row: they
   are nodes of the class TraitTree. Join `SkillLineXTraitTree` →
   `TraitNode` → node entry → `TraitDefinition.SpellID`, and read spec
   visibility from `TraitCond` with `CondType 1` through `SpecSetMember`.
   Talent rows have no learn level (`level: null`). "No learn level" does
   not mean "talent": some class-baseline rows also have none (Hammer of
   Wrath 24275, Avenging Wrath 31884, Blessing of Protection 1022), so
   fixtures record the row's origin (`class-baseline`, `spec`, `talent`,
   `hero-talent`). Reference implementation:
   `packages/rotations/scripts/extract_spell_fixture.py`, which imports the
   step 1–6 functions unchanged. The talent-tree join is **M3-02's** scope,
   not M3-01's (conductor ruling 2026-09-15, PR #55 review): the M3-01
   five-file layout (plan §7, `packages/wow-data/data/README.md`) has no
   home for per-node evidence, so M3-01 built the class-baseline/spec
   derivation and left the join to M3-02.
10. **Talent unlock evidence (found 2026-09-14, M3-03 review, build
    12.1.0.69814).** Keep it; do not null it. `SpellLevels` rows exist for many
    talent spells, but they are talent-UI preview values, not level gates
    (Pyroblast 12, Scorch 13, Combustion 29, Fire Blast 108853 32, Blade of
    Justice 19, Wake of Ashes 10). `TraitCond` carries three gate kinds:
    - **CondType 0, spent points.** Wake of Ashes 255937 (node 81525), Execution
      Sentence 343527 (109373), Odyn's Fury 385059 (110203) and Avatar /
      Bladestorm (90415) have gates at 8 and 20 in currency 2800. Divine Toll
      375576 for Retribution (109368) has 8 in 2801. Rampage 184367 (90408),
      Recklessness 1719 (90412) and Scorch 2948 (110322) have 8 in 2800.
      Dragon's Breath and Greater Invisibility have 8 in 2801. That 2800 is
      spec points and 2801 class points is **verify** (`TraitCurrency` was not
      downloaded). A node with several gates records the largest.
    - **CondType 2, granted.** Hammer of Wrath 1241288 is granted to Retribution
      on node 81510 (TraitCond 20156, SpecSet 29, GrantedRanks 1); 24275 and
      326730 have neither a learn level nor a node.
    - **RequiredLevel.** It appears only on hero (71) and apex (81, 84, 90) nodes
      in trees 790, 850 and 658.

    Choice nodes (`TraitNode.Type 2`, more than one entry; a player has one):
    90415 Avatar 107574 / Bladestorm 227847 (Fury), 90441 Bladestorm / Ravager
    228920 (Arms), 109409 Flamestrike 2120 / 1254851 (Fire), 101883 Dragon's
    Breath 31661 / 157980 (Mage), 81584 Avenging Wrath / Avenging Crusader
    394088 (Holy), 81496 Divine Toll / Holy Prism 114165 (Holy). Overrides:
    Fire Blast 108853 replaces class-baseline 319836 (level 2; TraitDefinition
    129588, node 100989); Final Verdict 383328 replaces Templar's Verdict 85256
    (definition 107509, node 81532); Rampage replaces Slam 1464 (definition
    117282). Templates use the base id where one exists, because GSE compiles
    to the current override. Warrior SkillLine 840 maps only to TraitTree 850;
    tree 880's duplicate Fury nodes are outside the join. `ChrSpecialization`
    Initial specs 1446, 1449 and 1451 cover levels 1–9, so templates start at
    level 10.

    **Active versus passive (found 2026-09-14, M3-03 review round 3).** A
    granted node can hold only a passive that unlocks the button, so a pressed
    line must use the active spell. The passive flag is `SpellMisc.Attributes_0 &
    0x40`. The column is a signed int32 (Combustion reads -2147155968), so a bit
    test must handle two's complement. Hammer of Wrath:

    | Spell | `Attributes_0` | Icon | Kind |
    |---|---|---|---|
    | 24275 | 327680 | 7439209 | active |
    | 1241288 | 64 | 7439209 | passive, on granted node 81510 |
    | 326730 | — | 613533 | passive |

    No DB2 row links 24275 to node 81510. Templates record the grant as
    `grantedVia: 1241288`, inferred from the same name and icon (**verify**).
    Spec-tree point gates use currency 2800 and class-tree gates 2801; that
    reading is still **verify** until `TraitCurrency` is cached.

A full reference implementation of steps 1–6, reading only from
`packages/wow-data/.cache/`, is
`packages/wow-data/scripts/research/derive_spec_spells.py` (see that file
for the exact one-command cache download and how to run it).

### Ambiguities found while deriving this (2026-09-13, build `12.1.0.69814`)

- **`ClassMask` is not populated on every class-baseline row.** On
  `SkillLine 800` (Paladin), 47 rows carry `ClassMask = 2` and 19 carry
  `ClassMask = 0` — and the `ClassMask = 0` rows include core leveling
  spells (`Judgment` 327977, `Flash of Light` 19750, `Hammer of Justice`
  853, `Consecration` 26573). No row on this `SkillLine` carries any other
  class's bit. Filtering the final spell list on `ClassMask == classBit`
  would silently drop real leveling spells; filter on `SkillLine` alone
  once it has been identified. `ClassMask` remains the right signal for
  *finding* the `SkillLine` in step 2, because that comparison is made
  across every `SkillLine` in the table at once, where the class-exclusive
  one has an overwhelming majority of exact-match rows regardless of the
  `ClassMask = 0` rows sitting alongside it under the same `SkillLine`.
- **Duplicate spell names at different spell ids, same apparent role.**
  Several Retribution-relevant spells exist as two (occasionally three)
  distinct `SpellID`s with the same `Name_lang` and different levels, and
  `SupercedesSpell` is `0` on all of them (no formal supersession
  recorded): `Judgment` (20271 @ level 3, 327977 @ level 8), `Avenging
  Wrath` (31884 no level / 384376 no level, spec passive / 317872 @ level
  43, class-baseline), `Crusader Strike` (35395 @ level 1, class-baseline
  vs. 342348 @ level 11, spec — this pair is a genuine base-vs.-upgraded
  design, see below), `Divine Steed` (190784 no level vs. 317911 @ level
  49), `Blessing of Sacrifice` (6940 @ level 41 vs. 200327 @ level 47),
  `Hammer of Wrath`, `Retribution Aura`, `Holy Shock`, `Holy Prism`,
  `Tyr's Deliverance`, `Jailer's Judgment`. Cross-checking `Judgment`
  against an independent leveling guide (Icy Veins, see below) confirms
  level 3 as the spell a leveling character actually receives; level 8
  (`327977`) looks like a stale/orphaned duplicate left over from a past
  level-squish rather than something currently reachable — **this needs a
  human or a live-character capture to resolve before M3-02 trusts a
  single row per name**, the DB2 columns alone do not disambiguate it.
  Not every duplicate name is an ability variant, either: some are
  unnamed placeholder rows (`SpellID` 226178 and 231018 have no
  `SpellName` row at all, printed above as `'?'`) and some are class-title
  / flavor spells that happen to share the class or spec name rather than
  being a castable ability (`Paladin` 462092, `Retribution Paladin`
  137027/412314/462096/1258011) — M3-02 should filter both categories out
  explicitly rather than treating every same-name group as "which rank is
  current".
- **The class-SkillLine majority-vote heuristic (recipe step 2) is not
  equally decisive for every class.** Re-ran the recipe for Fury Warrior
  (`--spec 72`, 2026-09-13, same build): it still picks the right
  `SkillLine` (840 — 8 of the first 9 levelled spells match Icy Veins'
  Warrior leveling guide,
  `https://www.icy-veins.com/wow/warrior-leveling-guide`, fetched
  2026-09-13, corroborated independently: Charge@2, Hamstring@4, Victory
  Rush@5, Shield Block@6, Pummel@7 all match verbatim), but the margin is
  much thinner than Paladin's: `SkillLine 840` wins with 19 exact-`ClassMask`
  rows against a runner-up of 14 (`SkillLine 810` — a cross-class
  `SkillLine` with one row per class bit, e.g. "Winged Vengeance", "The
  Ursol Chameleon"; looks like class-flavored mount/toy grants, not a
  class kit) — a 1.36× margin, versus Paladin's 47-vs-16 (2.9×) — and 24 of the 43
  total `SkillLine 840` rows carry `ClassMask = 0` (matching the pattern
  above). The recipe also gets `Execute` (163201) wrong by the guide's
  account: `SpellLevels` derives level 10 (`BaseLevel = SpellLevel = 10`),
  but Icy Veins has the baseline ability at level 6 (via a quest, "A
  Warrior's End") with a separate, stronger level-10 spec version — the
  DB2 row we read is the spec-gated one, and there is no lower-level
  `SkillLineAbility`/`SpellLevels` row for the quest-granted version at
  all. **M3-01 recommendation:** do not trust "most rows wins" unconditionally
  — assert a minimum margin (e.g. reject or flag any class where the
  top `SkillLine` doesn't lead the runner-up by some threshold, tuned
  against all 13 classes once M3-01 has all of them) and cross-check the
  chosen `SkillLine`'s spell names against a small allowlist of expected
  class-flavored words as a sanity check, rather than relying on the
  count alone.
- **`SpecializationSpells.OverridesSpellID` is unused in practice for
  this spec.** The design intent (per `docs/IMPLEMENTATION_PLAN.md` §7)
  is that a spec spell can name the class-baseline spell it overrides.
  For every Retribution row in this build the column is `0`, even for
  `Crusader Strike` (342348), which is unambiguously the
  Retribution-upgraded rank of the baseline `Crusader Strike` (35395) —
  Wowhead's tooltip for 342348 reads "Crusader Strike mana cost reduced by
  80%" and "Requires level 11", i.e. a passive modifier riding on the
  same spell name, not a formal override record. The override
  relationship for this pair has to be inferred from matching names plus
  domain knowledge, not read off this column.
- **A learn level from `SpellLevels` is not the same claim as "reachable
  as a leveling character".** Talent-tree nodes (post-Shadowlands class
  and spec trees) carry a `SpellLevels` row that appears to be a nominal
  preview value for the talent UI, not a hard character-level gate; the
  actual unlock moment depends on how many talent points a leveling
  character has banked, which these tables do not model. Treat any
  "no fixed level" result, and any single-digit-off level compared to a
  guide, as expected rather than a bug.

### Sample derivation, checked against known unlock levels

Ran `python3 packages/wow-data/scripts/research/derive_spec_spells.py
--build 12.1.0.69814 --spec 70 --top 25` (Retribution Paladin, spec 70)
against the cache above. First 25 spells by learn level (25 of 35 with a
fixed level; 48 more have no fixed level — talent/passive-gated):

| Level | SpellID | Source | Name |
|---|---|---|---|
| 1 | 115675 | class-baseline | Boundless Conviction |
| 1 | 123830 | class-baseline | Block |
| 1 | 35395 | class-baseline | Crusader Strike |
| 1 | 53652 | class-baseline | Beacon of Light |
| 1 | 82242 | class-baseline | Parry |
| 2 | 53600 | class-baseline | Shield of the Righteous |
| 3 | 20271 | class-baseline | Judgment |
| 4 | 19750 | class-baseline | Flash of Light |
| 5 | 853 | class-baseline | Hammer of Justice |
| 6 | 26573 | class-baseline | Consecration |
| 7 | 85673 | class-baseline | Word of Glory |
| 8 | 327977 | class-baseline | Judgment (duplicate — see ambiguities) |
| 9 | 62124 | class-baseline | Hand of Reckoning |
| 10 | 121183, 267316, 403876, 404752, 5502, 642, 85256 | mixed | Contemplation, Mastery: Highlord's Judgment, Divine Protection, Instrument of Retribution, Sense Undead, Divine Shield, **Templar's Verdict** |
| 11 | 342348, 404834 | spec | Crusader Strike (Ret rank), Consecrated Blade |
| 13 | 7328 | class-baseline | Redemption |
| 14 | 633 | class-baseline | Lay on Hands |
| 19 | 25914 | class-baseline | Holy Shock |

Checked five against independent sources (not just Wowhead's own tooltip
data, which is itself dataminer-sourced and so agrees with our DB2 read
almost by construction):

1. **Crusader Strike, level 1** — Icy Veins, "Retribution Paladin Leveling
   Guide" (`https://www.icy-veins.com/wow/retribution-paladin-leveling-guide`,
   fetched 2026-09-13): "you only have one ability: Crusader Strike" at
   level 1. **Hit.**
2. **Shield of the Righteous, level 2** — same guide, listed under its
   level-2 section as "your first Holy Power spender". **Hit.**
3. **Judgment, level 3** — same guide: "you gain Judgment" at level 3.
   **Hit** for spell id `20271`; the second `Judgment` row (`327977` @
   level 8) is *not* corroborated by this guide and is flagged above as a
   likely stale duplicate — recorded honestly rather than silently
   dropped.
4. **Consecration, level 6** — same guide: "Consecration is unlocked at
   level 6". **Hit.**
5. **Templar's Verdict, level 10** — same guide: "At level 10 you can
   officially spec into Retribution and gain access to Templar's Verdict".
   **Hit**, and cross-checked separately against Wowhead's tooltip data
   for spell 85256 ("Requires level 10",
   `https://nether.wowhead.com/tooltip/spell/85256`, fetched 2026-09-13).

Net: 4 clean hits plus one genuine, disclosed discrepancy (the duplicate
`Judgment` row), which is the kind of result this recipe should expect
until M3-02 adds a resolution rule for duplicate names.

### Icons

- **CDN URL pattern (no API key):**
  `https://wow.zamimg.com/images/wow/icons/large/<icon-name-lowercase>.jpg`
  (also serves `/medium/`, `/small/`; confirmed live 2026-09-13 with
  `spell_paladin_templarsverdict.jpg` → HTTP 200 `image/jpeg`).
- **Getting `<icon-name>` from `SpellMisc.SpellIconFileDataID`:** the
  value is a FileDataID, not a name. Two no-key routes resolve it to a
  file name:
  1. **`ManifestInterfaceData` DB2** (columns `ID, FilePath, FileName`):
     find the row with `ID == SpellIconFileDataID`; `FileName` (minus the
     `.blp` extension, lower-cased) is the icon name. Verified:
     `SpellMisc` row for `SpellID 85256` (Templar's Verdict) has
     `SpellIconFileDataID 461860`; `ManifestInterfaceData` row `461860` →
     `FileName "Spell_Paladin_templarsverdict.blp"` →
     `spell_paladin_templarsverdict` → the CDN URL above, which resolves.
  2. **wago.tools `/api/info/{fdid}`** (no key): `GET
     https://wago.tools/api/info/461860` →
     `{"fdid":461860,"filename":"interface/icons/spell_paladin_templarsverdict.blp",...}`.
     Cheaper than downloading the full `ManifestInterfaceData` CSV
     (142,843 rows) when only a handful of icons are needed; download the
     CSV instead when resolving icons for an entire table in bulk (one
     CSV fetch vs. one API call per spell).
- **Both routes need no API key.** The Blizzard `/data/wow/media/spell/{id}`
  endpoint (see below) also returns an icon URL and needs no *extra*
  permission beyond the standard app-only OAuth token every Blizzard API
  call requires — it is the wago.tools/zamimg routes above that need no
  credential of any kind.

## Blizzard Battle.net API (convenience only)

- **Use:** M7 character import (level, active spec) for characters the
  player names. Never a dependency for any M1–M6 feature.
- **Auth:** OAuth 2.0 client credentials grant at
  `https://oauth.battle.net/token` (US/EU/APAC; China uses
  `https://oauth.battlenet.com.cn/token`) — confirmed 2026-09-13 at
  `https://community.developer.battle.net/documentation/guides/using-oauth`.
  An app-only (client-credentials) token suffices for Game Data endpoints
  and for the account-independent parts of the Profile API; the
  `wow.profile` OAuth scope is only needed for account-scoped endpoints
  (e.g. the player's own account profile) that we do not use for M7's
  named-character import.
- **Namespaces** (confirmed 2026-09-13 at
  `…/documentation/world-of-warcraft/guides/namespaces`): every request
  needs one, as a `Battlenet-Namespace` header or a `?namespace=` query
  param. Three categories: `static-{region}` (per-patch reference data —
  spells, items, playable specializations), `dynamic-{region}` (frequently
  changing, e.g. WoW Token price, leaderboards), `profile-{region}`
  (character/account data, updated on character logout). `{region}` is
  `us | eu | kr | tw` (`cn` uses the separate `gateway.battlenet.com.cn`
  host and is out of scope, per the existing project stance).
- **Limits:** 36,000 requests/hour per client — confirmed via an official
  Blizzard staff reply (forum account "Schiller-1822": "each will have 36k
  request limit") on
  `https://us.forums.blizzard.com/en/blizzard/t/api-access-clients-rate-limits/5602`
  (thread dated April 2020, still the figure Blizzard staff and every
  current third-party client library cite). **A companion 100
  requests/second figure is widely repeated by community wrappers but
  remains verify**: the authoritative per-client number is shown on the
  logged-in API Access dashboard at `develop.battle.net/access/clients`,
  which requires a Battle.net account login this non-interactive session
  cannot perform, and the public developer-portal pages (an Angular SPA at
  `community.developer.battle.net`) do not publish it on any page reachable
  without login. Confirm the per-second figure from the dashboard before
  relying on it for M7 throttling.
- **Endpoints** (confirmed live 2026-09-13 by rendering
  `https://develop.battle.net/documentation/world-of-warcraft/game-data-apis`
  and `…/profile-apis` in a browser — both are client-rendered SPAs that
  return an empty shell to `curl`/`WebFetch`, so this required an actual
  browser render):
  - `GET /data/wow/playable-specialization/index`,
    `GET /data/wow/playable-specialization/{specId}`,
    `GET /data/wow/media/playable-specialization/{specId}` — namespace `static-{region}`.
  - `GET /data/wow/spell/{spellId}`, `GET /data/wow/media/spell/{spellId}`,
    `GET /data/wow/search/spell` — namespace `static-{region}`.
  - `GET /data/wow/playable-class/{classId}`,
    `GET /data/wow/media/playable-class/{playableClassId}` — namespace `static-{region}`.
  - `GET /data/wow/talent-tree/{talentTreeId}/playable-specialization/{specId}`,
    `GET /data/wow/talent/{talentId}` — namespace `static-{region}`.
  - `GET /profile/wow/character/{realmSlug}/{characterName}` (Character
    Profile Summary — level, active spec, race, class, guild, etc.) and
    `GET /profile/wow/character/{realmSlug}/{characterName}/specializations`
    (Character Specializations Summary) — namespace `profile-{region}`.
  - **Spells-by-level is confirmed not exposed**, as expected: neither the
    Spell API nor the Playable Specialization API returns a level-gated
    spell list, and a 2023 community forum thread requesting exactly this
    feature (`https://us.forums.blizzard.com/en/blizzard/t/api-to-get-available-spells-for-a-specialization/12964`)
    got no official response or resolution — confirming the gap is real
    and long-standing, not a documentation oversight on our part.
  - Talent loadouts vanished from the specializations endpoint in 11.2
    (Aug 2025) per the sibling project; not re-verified here since it is
    not needed for M7's level/active-spec import.
- **Terms of use** (confirmed 2026-09-13, full text rendered at
  `https://www.blizzard.com/en-us/legal/a2989b50-5f16-43b1-abec-2ae17cc09dd6/blizzard-developer-api-terms-of-use`,
  "Last updated October 1, 2019"): the license is a limited,
  non-exclusive, revocable grant to use an API Key to access the APIs and
  to distribute the returned Data to end users **for their personal use**
  via a registered Application only. Applications may not charge a
  premium or require payment/donations/ad-viewing to access a feature
  that uses the API; may not contain content unsuitable for WoW's "T for
  Teen" ESRB rating; must not negatively impact Blizzard or its
  players/services; must benefit the Blizzard player community; may not
  use the API or Data for marketing, promotion, or monetization purposes
  of any kind, or sell/license/transfer the Data to any third party
  (including ad networks or data brokers); may not integrate the Data
  into a physical product; and the API/Data/Developer Site are provided
  "as is" with no guaranteed availability and access revocable at any
  time without notice. No blanket "non-commercial" clause was found on
  this page (a prior draft of this doc assumed one) — commercial use of
  an Application is not itself forbidden, but selling the Data or gating
  features behind payment is. **No fixed data-retention/TTL clause was
  found** on this page either (a search-engine summary during this
  research surfaced a claimed "30-day data retention" rule; it does not
  appear anywhere in the rendered page text and is not repeated here).
- **Fixtures:** `packages/wow-data/fixtures/blizzard/`, bearer token and
  `Authorization` header stripped at capture.
- **Regions:** `us`, `eu`, `kr`, `tw`; `cn` uses a separate gateway and is
  out of scope.

## Wowhead tooltips

- **Use:** hover tooltips for spells by id via the official script
  (`https://wow.zamimg.com/js/tooltips.js`). No scraping of pages or data.
  Icons via the public icon CDN
  (`https://wow.zamimg.com/images/wow/icons/large/<icon>.jpg`) referenced
  by name, never committed.
- **Attribution wording (confirmed 2026-09-13** at
  `https://www.wowhead.com/tooltips`, the current official install page):
  the documented install step is exactly
  ```html
  <script>const whTooltips = {colorLinks: true, iconizeLinks: true, renameLinks: true};</script>
  <script src="https://wow.zamimg.com/js/tooltips.js"></script>
  ```
  plus linking spell/item/etc. references as ordinary `<a href="https://www.wowhead.com/spell=...">`
  links (optionally with a `data-wowhead="..."` attribute for extra
  tooltip options). **No separate mandated visible attribution text or
  logo badge is documented** on that page, and `https://www.wowhead.com/tos`
  (End User License Agreement and Terms of Service) does not mention
  "tooltip", "attribution", or "API" at all as of this check. The
  requirement, as far as it is written down anywhere official, is simply:
  use the unmodified script and link to real `wowhead.com` URLs (which
  the widget then intercepts). If a "Powered by Wowhead" convention exists
  it is a courtesy, not a stated requirement — resolve any doubt in favor
  of including a plain text credit near the tooltip-enabled UI.

## SimulationCraft action priority lists

- **Use:** seed data for rotation templates (M3-04): the per-spec APLs in
  `engine/class_modules/apl/*.cpp` on `github.com/simulationcraft/simc`
  (12.x work lives on the `midnight` branch as of 2026-09).
- **Licence:** confirmed 2026-09-13 — `LICENSE` on the `midnight` branch
  (`https://github.com/simulationcraft/simc/blob/midnight/LICENSE`) is the
  GNU General Public License, Version 3, verbatim. Read as data with a
  cited path and commit; never vendor code. Templates record
  `simc-apl: <path>@<sha>` per line.
- **Three specs' APL file paths** (confirmed 2026-09-13, `midnight` HEAD
  `c0157204` from 2026-09-13; naming is inconsistent across classes — some
  are per-spec files, some are one file per class with a per-spec
  function):
  - **Retribution (70):** `engine/class_modules/apl/apl_paladin.cpp`,
    function `void retribution( player_t* p )` at line 12 (marked
    `//retribution_apl_start` line 11 to `//retribution_apl_end` line 66).
  - **Fury (72):** `engine/class_modules/apl/apl_warrior.cpp`, function
    `void fury( player_t* p )` at line 8 (`//fury_apl_start` line 7 to
    `//fury_apl_end` line 151).
  - **Fire (63):** `engine/class_modules/apl/mage.cpp`, function `void
    fire( player_t* p )` at line 145 (`//fire_apl_start` line 144).
  - Citation format for M3-03 lines: `simc-apl:
    engine/class_modules/apl/apl_paladin.cpp@<sha>` (function
    `retribution`), etc. — re-resolve the line numbers at whatever sha is
    actually cited, since these will drift. The M3-03 templates cite
    `midnight` HEAD `f8352efc` (2026-09-14), with line numbers re-resolved
    there and checked by the M3-03 code review; the level cap 90 is
    `engine/config.hpp@f8352efc#L176` (`MAX_LEVEL`).
- **Caveat:** APLs assume state GSE cannot read; only the ordering is
  reused, and the template author decides what survives.
- **Ref alignment with Bronze:** the sibling project Bronze pins SimC by
  full commit SHA (`SIMC_REF` in its `worker/Dockerfile`; SimC has not tagged
  a release since `release-830-01`). On patch day, re-cite template lines
  against that SHA so both projects follow one SimC ref. Existing citations
  stay valid as recorded; they are updated on the next re-cite, not
  retroactively. See `docs/AGENT_WORKFLOW.md` → Sibling project.

## WoW Lazy Macros

- **Use:** research (community conventions, real-world example macros cited
  in `docs/MACRO_CONVENTIONS.md`, competitive review of
  `tools.wowlazymacros.com/gse-builder`) and specific public macros reused as
  fixtures with the URL recorded. For this private tool, read and reuse
  freely; do not bulk-mirror or crawl the catalogue (ADR-0012).
- **Terms:** posts are their authors'. A fixture we incorporate carries the
  author (as published), source URL and capture date in its provenance row;
  we credit, we never rewrite the author out, and we never present a macro as
  ours. Protected (`noExport` / `!GSE3!+`) strings are not redistributed
  (ADR-0013).

## GitHub GSE3 RegisterAddon packages (real-world macro corpus)

- **Use:** the M3-06 real-world corpus and the wizard/AI structural benchmark
  (`packages/rotations/corpus/`). Shareable GSE content on GitHub is the
  **RegisterAddon Lua plugin package** — `loaded.lua` + `sequences_manifest.lua`
  (or per-spec `gse/*.lua`), whose sequences are plain Lua `MacroVersions`
  tables, the same format M7-03's addon-pack generates. We ingest those tables:
  they are plain data, attributable to their author, and decode+validate through
  `@gse/core` after mapping into the model.
- **DRM boundary (2026-09-16):** the curated `!GSE3!` export strings people
  share (gse.tools, forum posts) are overwhelmingly `!GSE3!+` ChaCha20-DRM
  envelopes — confirmed by `github.com/JesperLive/gse-companion-disclosure` and
  `github.com/ylt/azerite`. We **refuse** `!GSE3!+`: never produced, never
  stripped, never added to the corpus (`AGENTS.md`; ADR-0013). So gse.tools's
  curated exports are effectively out of reach as corpus, and the Lua
  RegisterAddon tables are the reachable shareable form.
- **Terms:** ADR-0012 — read and reuse publicly shared macros freely for this
  private tool; do not bulk-mirror a catalogue. Each corpus `.lua` holds one
  verbatim, attributed sequence with a provenance row (author as published,
  source URL, source file, SpecID, game version, pull date). We credit, never
  rewrite the author out, never present a macro as ours. Blizzard assets are
  never committed.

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
| 2026-09-13 | Research | M3-00 completed: no rate limit or CAPTCHA actually hit against wago.tools with a plain `curl` + browser User-Agent (the earlier terminated run may have used a client wago.tools' Cloudflare rules treat differently, e.g. `WebFetch`, which independently returned HTTP 403 against wago.tools and wowdev.wiki in this run too) | this ticket's evidence, `packages/wow-data/scripts/research/derive_spec_spells.py` | Prefer `curl` with a normal User-Agent (or a rendered browser) over `WebFetch` for wago.tools/wowdev.wiki; `WebFetch` works fine for github.com, blizzard.com, and most other sources used here |
| 2026-09-13 | wago.tools | `SkillLineAbility.ClassMask` is `0` (not the class bit) on ~29% of a class's own `SkillLine` rows, including core leveling spells (Judgment, Flash of Light, Hammer of Justice, Consecration for Paladin/SkillLine 800) | `packages/wow-data/scripts/research/derive_spec_spells.py` output against build `12.1.0.69814` | Filter the class-baseline spell list by `SkillLine` only, not by `SkillLine` **and** `ClassMask`; `ClassMask` is still useful for identifying which `SkillLine` is the class's in the first place (majority vote) |
| 2026-09-13 | wago.tools | Several spells relevant to one spec exist as two distinct `SpellID`s with the same name and different (or absent) learn levels, with `SupercedesSpell = 0` on both — the DB2 columns alone do not say which is "the current one" (e.g. `Judgment` 20271@lvl3 vs. 327977@lvl8 for Retribution Paladin; an independent leveling guide corroborates lvl3) | `derive_spec_spells.py` "Duplicate names" output, cross-checked against `icy-veins.com/wow/retribution-paladin-leveling-guide` | M3-02 needs an explicit duplicate-resolution rule (e.g. prefer the row also referenced by `SpecializationSpells`, or the one an independent guide corroborates) before trusting "one row per spell name" |
| 2026-09-14 | wago.tools | The recipe step-2 exact-`ClassMask` majority vote (validated on Paladin/Warrior in M3-00) picks the **wrong** class kit `SkillLine` for four classes at build `12.1.0.69814`: Hunter, Priest and Druid resolve to the shared placeholder line **810** (whose rows are unnamed `?` entries), and Evoker to the Dracthyr racial line **2808** instead of Evoker's **2810** — the real kit lines (795/804/798/2810) carry most rows as `ClassMask = 0`, so they lose the exact-mask count. | M3-01 generator run + `SkillLine`/`SkillRaceClassInfo` inspection (build `12.1.0.69814`) | M3-01 detects the kit line authoritatively from `SkillRaceClassInfo` × `SkillLine` (`CategoryID == 7` "Class Skills", `DisplayName_lang` == class name), not by vote. Adds `SkillLine` + `SkillRaceClassInfo` to the pipeline's tables. Correct for all 13 classes, cross-checked against a known anchor ability per class. |
| 2026-09-16 | Blizzard API | M7-01 recorded the first replay fixtures. The client-credentials flow at `https://oauth.battle.net/token` and `GET /profile/wow/character/{realm}/{name}` (namespace `profile-{region}`) both work with an **app-only** token (no `wow.profile` scope) — confirmed live for `us`. The token response also carries a `sub` account-id field (32-hex) alongside `access_token`; both are redacted in the committed fixture. | `packages/wow-data/scripts/record-blizzard-fixtures.ts` run + `fixtures/blizzard/` | Client + fixtures live in `packages/wow-data` (ADR-0007: convenience only, never a game-data source). Access token, `sub`, and character identity (name/realm/guild/ids) are stripped before commit; `tests/blizzard-fixtures-no-secrets.test.ts` + gitleaks enforce it. |
| 2026-09-16 | GitHub GSE macros (M3-06) | Shareable GSE content on GitHub is the RegisterAddon Lua plugin package (Lua `MacroVersions` tables), **not** `!GSE3!` wire strings. The raw `!GSE3!` exports people curate and share (gse.tools) are overwhelmingly `!GSE3!+` ChaCha20-DRM, which `@gse/core` refuses and we never produce or strip. One source (the warlock plugin manifest) embeds *plain* `!GSE3!` strings, but they carry `Checksum: null`, which `@gse/core` correctly rejects (`MetaData.Checksum` must be a string) — a marker of tool generation, not an in-game export. | `github.com/jordanellis8686-wq/GSE3-DemonHunter-Midnight` and `github.com/jordanellis8686-wq/warlock-gse3-midnight` pulled 2026-09-16; `JesperLive/gse-companion-disclosure`, `ylt/azerite` on the DRM envelope | Corpus ingests the Lua `MacroVersions` tables (`packages/rotations/corpus/`, one attributed sequence per file), mapped into the model and validated. gse.tools curated exports are out of reach (DRM). If `@gse/core` should tolerate `Checksum: null` on decode, that is a separate gse-core (two-author) codec ticket; not done here. |
| 2026-09-16 | GSE 3.3.33 | **`@gse/core` cannot decode a real GSE 3.3.33 collection envelope (M0-04).** The client serialises an empty Lua member table as an empty CBOR array (major 4): in both owner collection exports, populated `Sequences` is a map but empty `Variables`/`Macros` are arrays. `normaliseCollection` skips non-map groups, so `CollectionSchema` rejects the real string with `"expected record, received array"`. | Owner GSE 3.3.33 (build `g942d137`) captures decoded with the §1.4 Python reference pipeline; `docs/GSE_FORMAT.md` §8 | Codec follow-up ticket: `decode()` normalises an empty array at a collection-group position (`Sequences`/`Variables`/`Macros`) to `{}`, as it already does for `Versions`/Loop/If (integer-keyed positions). Until then the raw real collections are held out of the fixture corpus; their PII-free sequence/macro sub-objects are committed re-wrapped standalone (`consent: synthetic`). No combat-state or Checksum-emission rule is affected. |
| 2026-09-16 | wowlazymacros | An Elfyau Devastation collection built with the wowlazymacros GSE builder stores its member sequence's variants under `Macros`, not `Versions` (`GSEVersion` 3300). Current GSE refuses a `!GSE3!` record with `Macros` and no `Versions` on import (`Utils.lua:417`), so the string is not importable by a current client as-is. | `https://tools.wowlazymacros.com/gse-builder?name=EA_DE_v0.1&class=evoker&specid=1467&author=Elfyau` decoded with the §1.4 reference pipeline | Not committed. ADR-0012 permits reusing publicly shared macros with a provenance row, but a fixture must decode+validate via `@gse/core`; a third-party builder's non-current schema does not. Prefer real client exports for the corpus. |

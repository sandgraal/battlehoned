# Macro conventions and the validator rule catalogue

How experienced authors build GSE "All-In-One" sequences, the WoW macro
rules a validator must enforce, and the rule ids `@gse/core` reports.
Tags: **source** (GSE source, GSE wiki, warcraft.wiki.gg, or a cited
community post) / **verify** (community lore not yet checked in game).

## 0. The mental model (put this in the system prompt verbatim)

GSE is a compiler that turns a template into a series of ordinary WoW
macro stacks, one stack per click. Blizzard's rules are unbroken:

| Hard WoW rule | Consequence |
|---|---|
| 255 characters per macro text | every compiled block must fit; GSE does not bypass it |
| one GCD ability per hardware event | a stack may hold many `/cast` lines; only the first castable GCD spell fires, the rest are dropped |
| macros cannot read cooldowns, buffs, health, resources, combo points or enemy count | "priority" is statistical weighting, not decision logic |
| combat lockdown | compilation, If-blocks and variable substitution happen **out of combat**; in combat the template is frozen |

GSE advances its own pointer **every click regardless of success**, so a
GSE sequence never stalls — unlike `/castsequence`, which retries the same
action until it succeeds or resets. **source** GSE wiki *Rules and
Restrictions*, *Understanding castsequence*; warcraft.wiki.gg *Making a macro*.

## 1. Slash command whitelist

Casting and items: `/cast` (`/spell`), `/castsequence`, `/castrandom`,
`/use`, `/userandom`, `/stopcasting`, `/cancelqueuedspell`, `/cancelaura`,
`/cancelform`, `/startattack`, `/stopattack`.
Targeting: `/target`, `/targetenemy`, `/targetfriend`, `/targetlasttarget`,
`/cleartarget`, `/stopspelltarget`, `/focus`, `/clearfocus`, `/assist`.
Pet: `/petattack`, `/petfollow`, `/petstay`, `/petpassive`, `/petdefensive`,
`/petassist`, `/petautocaston`, `/petautocastoff`, `/petmoveto`.
Equipment and movement: `/equip`, `/equipslot`, `/dismount`, `/leavevehicle`.
Flow and UI: `/click`, `/stopmacro`, `/swapactionbar`, `/changeactionbar`,
`/script`.
Added 2026-09-16 (M1-13): `/script` (the `/run` alias, executes Lua) and
`/stopspelltarget` (clears the pending spell-targeting cursor) are valid WoW
macro commands that appeared in a real GSE 3.3.33 export; both were missing
here and so the validator wrongly raised `E_UNKNOWN_COMMAND`. **source**
warcraft.wiki.gg *Macro commands*.
GSE-specific lines: a line starting with `=` (variable call), `--`
(comment, skips translation), `#showtooltip`.
Chat commands (`/say`, `/yell`, …) are restricted in combat and are
warnings inside a sequence body. **source** warcraft.wiki.gg *Macro commands*.

`/cast` resolves a name collision to the **spell**, `/use` to the **item**:
items and trinkets must use `/use`. `!` before a name suppresses toggling
off (`/cast !Avenging Wrath`). `$$Name` in GSE forces an absolute spell
reference. **source** warcraft.wiki.gg *MACRO cast*; GSE wiki *Base Spells*.

## 2. Conditional whitelist

Target-evaluated: `exists`, `help`, `harm`, `dead`, `party`, `raid`,
`unithasvehicleui`.
Player state: `combat`, `channeling[:Spell]`, `stealth`, `mounted`,
`flying`, `flyable`, `advflyable`, `swimming`, `indoors`, `outdoors`,
`resting`, `petbattle`, `pvpcombat`, `canexitvehicle`, `group[:party|raid]`,
`form:n`, `stance:n`, `spec:n`, `known:<name|spellID>`, `pet:<name|family>`,
`equipped:<type>` / `worn:<type>`.
UI and input: `mod` / `modifier` / `mod:shift|ctrl|alt`, `button:n` / `btn:n`,
`actionbar:n` / `bar:n`, `bonusbar:n`, `extrabar`, `overridebar`,
`possessbar`, `shapeshift`, `vehicleui`, `cursor`.
Units: `@player @target @focus @mouseover @pet @none @cursor @party1-4
@raid1-40 @arena1-3 @boss1-5 @targettarget @focustarget`.
Every conditional accepts a `no` prefix. Comma = AND inside one bracket,
adjacent bracket groups = OR, `;` separates alternative clauses.
**`[talent:x/y]` was removed in patch 10.0** and is an error. **source**
warcraft.wiki.gg *Macro conditionals*.

What conditionals cannot express: cooldown remaining, buff/debuff presence
or duration, health, mana, resources, combo points, enemy count, DoT timers.

## 3. Limits and math

- `E_BLOCK_255`: a compiled block's macro text exceeds 255 characters.
- `E_STEPS_255`: compiled step count exceeds 255. Priority loop of n
  children = `n(n+1)/2` steps; a Pause counts as one child of its loop and
  expands to its clicks where it lands; Repeat injection and nested loops
  multiply. Beyond ~220 the in-game error is "function or expression too
  complex". **Correction (2026-09-13, M1-05T):** the maintainer's worked
  example in GSE discussion #1466 ("4-step priority + 4-click pause at step 2 =
  38 steps") does not reproduce from any GSE source version; current
  `Storage.lua@942d137` gives 27 for Priority over [A, Pause{Clicks=4}, B, C, D]
  and 19 when the Pause replaces step 2. The simulator grades the current
  source.
- Pause expansion: `clicks = ceil(MS / clickRate)`; default click rate 250
  ms; the practical band is 100–250 ms; below ~100 ms spells are skipped.
  The GSE "MS Click Rate" must match the player's key repeater or pauses
  are wrong. **source** GSE discussion #1302; wowlazymacros *What is this
  MS Click Rate?* Upstream bug: any non-GCD `MS` currently acts as 1000
  ms (`Storage.lua:2505`); emit `Clicks`.

## 4. Rule catalogue

**Finding shape (decided 2026-09-14, M1-06T review).** A validator finding
that belongs to one version carries `versionKey` (the integer `Versions` key)
alongside its `blockPath`, which stays the 1-based dotted path inside that
version; sequence-level findings omit `versionKey`. `ValidationReport.blockLengths`
and step counts come from the compiler's `compileVersion(version, { versionKey, … })`
result as returned, never recomputed by the validator, and are keyed per
version. Model and decode findings keep the §9 `path` form of
`docs/GSE_FORMAT.md`. A finding about a whole version (the rule ids `E_STEPS_255`,
`E_EMPTY_VERSION`, `W_VERSION_STEPFUNCTION_IGNORED`) carries `versionKey`
and no `blockPath`; for those rule ids only, the validator drops the
compiler's version-level `blockPath`. It never strips a `blockPath` because
its text equals the version key: block `"1"` of version 1 is a real block
path.
`validate()` reports each (rule id, `versionKey`, `blockPath` or `path`) once,
whether the compiler raised it or the validator derived it. Findings passed in
`ValidationContext.importFindings` go into the list that matches their severity.
Pause timing follows the primary `ceil(MS / clickRate)` rule of §3, with the
upstream count shown separately (decided 2026-09-14, M1-06T round 2).

Errors (block export):

| Id | Rule |
|---|---|
| `E_BLOCK_255` | compiled block text > 255 chars |
| `E_STEPS_255` | compiled steps > 255 for the version |
| `E_UNKNOWN_COMMAND` | slash command not in §1 |
| `E_UNKNOWN_CONDITIONAL` | conditional not in §2 |
| `E_TALENT_COND` | `[talent:x/y]` (dead since 10.0) |
| `E_ITEM_VIA_CAST` | `/cast` with an item id, trinket slot 13/14 or item link |
| `E_SPELL_VIA_USE` | `/use` with a spell id |
| `E_CURSOR_ON_STRUCTURED_BLOCK` | `@cursor` on a `spell`/`item` block instead of a `macro` block |
| `E_CASTSEQ_UNKNOWN_SPELL` | `/castsequence` containing a spell not known at the target level |
| `E_CASTSEQ_GEN_SPENDER` | `/castsequence` mixing a resource generator with its spender (template metadata) |
| `E_CLICK_INTO_MACRO_BLOCKS` | `/click <sequence>` from a macro while the sequence contains macro-type blocks (11.0 rule) |
| `E_TYPE_CASE` | block uses `type` where `Type` is required or vice versa |
| `E_VERSION_ROUTE_MISSING` | a context key (or `Default`) points at a version number that does not exist; the schema accepts any non-negative integer there, including `0`, and this rule is where a dangling route is caught |
| `E_SPECID_INVALID` | `SpecID` missing, `null`, or not 0, 1–13, or a known spec id. Reported by the validator (`checkSpecId`), never by the schema: `decode()` must not refuse a string the game produced with a spec id added in a later patch (decided 2026-09-13, M1-01T) |
| `E_GSEVERSION` | `GSEVersion` missing, non-numeric or ≤ 3200 |
| `E_EMPTY_VERSION` | a version has no actions after compilation |
| `E_RESERVED_NAME` | a Collection member (Sequences, Variables or Macros) is named `__proto__` (ADR-0011 as amended 2026-09-13: `constructor` and `prototype` are valid names GSE allows and are kept as own data properties) |

Warnings (shown, export allowed):

| Id | Rule |
|---|---|
| `W_KEYPRESS_LEGACY` | `KeyPress`/`KeyRelease` present — inert in GSE3 |
| `W_GCD_IN_REPEAT` | a GCD ability in a Repeat block with Interval 1–2 (starves the rotation) |
| `W_INTERRUPT_IN_BODY` | an interrupt, hard defensive, external or raid cooldown in the rotation body |
| `W_COOLDOWN_NO_COMBAT` | a major cooldown without `[combat]` |
| `W_CHANNEL_NO_NOCHANNELING` | channelling spec without `[nochanneling]` on off-GCD lines |
| `W_TRINKET_DOUBLE_INJECT` | `InbuiltVariables.Trinket1/2` plus explicit `/use 13/14` lines |
| `W_RESET_SECONDS` | `reset=<seconds>` inside a sequence (never fires while spamming) |
| `W_NULL_TERMINATOR` | `null` as a castsequence terminator |
| `W_PRIORITY_TOO_LONG` | > 15 children in one Priority loop (120+ steps) |
| `W_PAUSE_IN_PRIORITY` | a Pause inside a Priority loop |
| `W_PAUSE_MS` | Pause expressed in `MS` (upstream bug) — offer conversion to `Clicks` |
| `W_CLICK_RATE_LOW` | click rate < 100 ms |
| `W_TARGETENEMY` | `/targetenemy` present (steals targets in group content) — opt-in |
| `W_SPELL_NAME` | spell name instead of id |
| `W_TOGGLE_NO_BANG` | toggle ability without `!` |
| `W_CHAT_IN_BODY` | `/say` etc. in the body (combat-restricted) |
| `W_OVER_DISCORD` | export string > 2000 chars (`W_OVER_DISCORD_NITRO` > 4000) |
| `W_NO_DEPENDENCIES` | `Dependencies` absent while variables/embeds are referenced |
| `W_CHECKSUM_PRESENT` | a `Checksum` is set on something we authored |
| `W_UNKNOWN_BLOCK_TYPE` | a block whose `Type` is not one of the six known kinds (preserved verbatim, not compiled; a GSE release may have added it — see `/patch-day gse`) |
| `W_UNKNOWN_SECURE_TYPE` | an Action/Repeat `type` outside `macro|spell|item|pet|toy` (preserved verbatim) |
| `W_UNKNOWN_STEP_FUNCTION` | a Loop `StepFunction` outside the four known values (preserved verbatim; compiled as `Sequential` with the warning shown). A version-level `StepFunction` of any value, known or not, raises only `W_VERSION_STEPFUNCTION_IGNORED` (decided 2026-09-14, M1-06T review) |
| `W_RANDOM_REPEAT` | a `Random` loop with `Repeat` > 1: GSE empties the child list during the first repetition, so later repetitions emit nothing (`Storage.lua:2534-2539@942d137`); the simulator mirrors it |
| `W_PAUSE_NOOP` | a Pause that expands to one click (`Clicks: 1`, or `ceil(MS / clickRate) = 1`) emits no steps in GSE (`clicks > 1`, `Storage.lua:2559@942d137`) |
| `W_VERSION_STEPFUNCTION_IGNORED` | a version-level `StepFunction` is ignored by `CompileTemplate` (`Storage.lua:2703-2704@942d137`); set it on a Loop instead |
| `W_NO_LEVEL_CONTEXT` | validation ran without a character level, so level-dependent rules (`E_CASTSEQ_UNKNOWN_SPELL`, unlock-level checks) were skipped rather than passed (decided 2026-09-13, M1-06T) |
| `W_PROTO_KEY_DROPPED` | an own `__proto__` key at a structural level of the imported model was dropped (ADR-0011); the path names where. Raised at decode time; `validate()` re-reports the decode findings the caller passes in `ValidationContext.importFindings`, unchanged, so the report is complete (decided 2026-09-14, M1-06T review) |

## 5. Building patterns

### 5.1 Max-level AIO skeleton

```
Repeat every 1–2 (was "KeyPress"): non-GCD / off-GCD only
  /targetenemy [noharm][dead]           (opt-in, warn)
  /startattack                           (melee)
  /use [combat,nochanneling] 13 ; /use [combat,nochanneling] 14
  /petattack [@target,harm]              (pet specs)
Loop, StepFunction = Priority:
  1. proc-window / emergency spender
  2. main cooldown ability (or gated behind [mod:alt] / stub macro)
  3. primary spender
  4. secondary builder
  5. filler
```

Version routing supplies the variants: Default = everything on; Raid =
cooldowns and trinkets stripped (the raid leader calls them); PvP = adds a
slow/CC; Mythic+ = AoE spender swap. The community's AoE pattern is a
**cloned version with the spender swapped** (`Templar's Verdict` →
`Divine Storm`), not branching inside one sequence. **source** GSE sample
`Paladin.lua` (`SAM_RetRef` / `SAM_RetAOE`).

### 5.2 Single-target vs AoE

1. Two versions or two sequences, two keybinds — most reliable.
2. Inline swap: `/cast [mod:shift] Divine Storm; Templar's Verdict`.
3. Stub `/macro` with modifier lines plus `/click <Sequence>` — best when
   the AoE spell needs `@cursor`:
   ```
   /cleartarget [dead]
   /targetenemy [noharm][dead]
   /cast [mod:shift,nochanneling] Pyroblast
   /cast [mod:ctrl,@cursor,nochanneling] Flamestrike
   /click SCG_FIRE
   ```
   **source** wowlazymacros *SCG Single-button Fire Mage*. Since 11.0 the
   `/click` target sequence must contain no macro-type blocks
   (**source** GSE wiki *GSE 3.2 and The War Within*).

### 5.3 Burst cooldowns

Gate them: `/cast [mod:ctrl,combat] Trueshot` — "so the cooldown is not
wasted at the end of a pull". Also expose GSE's "Pause sequence while
Shift/Alt/Ctrl is held" options. **source** wowlazymacros Dsinful MM macro.

### 5.4 Interrupts and defensives

Exclude interrupts, hard defensives, externals and raid cooldowns from the
body by default; they are reactive and are wasted on cooldown. Passive
"use whenever up" shields gated on `[combat]` are acceptable.

### 5.5 Pets

`/cast [nopet,nocombat] Call Pet 1` · `/petattack [@target,harm]` ·
`/petdefensive`.

### 5.6 Openers

`/castsequence reset=combat A, A, B, C` as the first body line, only at
max level with every spell known, generators and spenders unmixed. GSE
already resets to step 1 on leaving combat (InbuiltVariables.Combat), so
`reset=combat` is belt-and-braces. `reset=<seconds>` never fires while the
key is being spammed.

### 5.7 Levelling — the make-or-break rules

| Construct | With an unlearned spell |
|---|---|
| `/cast <id>` | silently skipped — rotation degrades gracefully |
| `/castsequence A, <unknown>, C` | **stalls forever** |
| `/cast [known:<id>] <id>` | explicit and safe |
| If-block + `IsSpellKnown()` variable | safe; recompiles on level-up |

Therefore a generated levelling sequence contains only plain `/cast <id>`
priority lines, ordered highest-value-first, with the unlock level shown
per line; optionally `[known:<id>]`-gated; never `/castsequence`; minimal
Repeat lines (no trinkets, no pet at low level). GSE recompiles on
`PLAYER_LEVEL_UP`, `SPELLS_CHANGED`, spec and talent events, so "grows
with you" is honest. **source** GSE `Events.lua`; sample `SAM_HolyDeeps`.

### 5.8 Activation guide (printed with every export)

1. `/gse` → Import → paste the bare string.
2. Keybindings tab: bind per spec (and optionally per talent loadout; always
   set the spec-level default).
3. Actionbar Override needs `ActionButtonUseKeyDown = false`; otherwise
   leave the default.
4. Set MS Click Rate to match the key repeater (250 default, 100 floor).
5. Use a `/click <Name>` stub only if the sequence has no macro blocks.

## 6. Real-world templates the wizard mirrors

Verbatim structures from GSE's shipped samples (GSE2 text form; the shape
is what matters): Retribution Paladin `SAM_RetRef` (Priority; cooldowns
in the every-click block; Raid version strips them; PvP adds `Hand of
Hindrance`), Fury Warrior `SAM_Fury1` (`/startattack` every click, all
bursts `[combat]`-gated, one two-element castsequence pairing a spender
with a cooldown), Fire Mage `SAM_Fire` (`reset=combat` opener), Holy
Paladin `SAM_HolyDeeps` (levelling: plain `/cast` only, `!Avenging Wrath`).
**source** `Deprecated/OldSampleMacros/{Paladin,Warrior,Mage}.lua` at
commit `ed046ba5`. `packages/rotations` seeds these three specs first (M3-03).

## 7. Compile-time errors we pre-empt (GSE strings)

"One or more MacroBlocks are over 255 characters" · "may cause a
'RestrictedExecution.lua:431' error" · "was unable to be programmed" ·
Lua "function or expression too complex".

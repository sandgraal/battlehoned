# `templates/` — one JSON per spec

`templates/<specId>.json`, validated by `src/schema.ts` and loaded by
`src/index.ts`. The shape is specified in `docs/IMPLEMENTATION_PLAN.md` §7; the
rules come from `.claude/rules/wizard.md` and `docs/MACRO_CONVENTIONS.md` §5–§6.

| File | Spec | Status | Origin |
|---|---|---|---|
| `62.json` | Arcane Mage | `draft` | M3-04 |
| `63.json` | Fire Mage | `draft` | M3-03 hand-authored |
| `64.json` | Frost Mage | `draft` | M3-04 |
| `70.json` | Retribution Paladin | `draft` | M3-03 hand-authored |
| `71.json` | Arms Warrior | `draft` | M3-04 |
| `72.json` | Fury Warrior | `draft` | M3-03 hand-authored |
| `251.json` | Frost Death Knight | `draft` | M3-04 |
| `252.json` | Unholy Death Knight | `draft` | M3-04 |
| `259.json` | Assassination Rogue | `draft` | M3-04 |
| `260.json` | Outlaw Rogue | `draft` | M3-04 |
| `262.json` | Elemental Shaman | `draft` | M3-04 |
| `267.json` | Destruction Warlock | `draft` | M3-04 |
| `577.json` | Havoc Demon Hunter | `draft` | M3-04 |
| `253.json` | Beast Mastery Hunter | `draft` | M10-01 |
| `254.json` | Marksmanship Hunter | `draft` | M10-01 |
| `255.json` | Survival Hunter | `draft` | M10-01 |
| `258.json` | Shadow Priest | `draft` | M10-01 |
| `261.json` | Subtlety Rogue | `draft` | M10-01 |
| `265.json` | Affliction Warlock | `draft` | M10-01 |
| `269.json` | Windwalker Monk | `draft` | M10-01 |
| `102.json` | Balance Druid | `draft` | M10-01 |
| `103.json` | Feral Druid | `draft` | M10-01 |
| `66.json` | Protection Paladin | `draft` (tank) | M10-01 |
| `73.json` | Protection Warrior | `draft` (tank) | M10-01 |
| `250.json` | Blood Death Knight | `draft` (tank) | M10-01 |
| `268.json` | Brewmaster Monk | `draft` (tank) | M10-01 |
| `104.json` | Guardian Druid | `draft` (tank) | M10-01 |
| `581.json` | Vengeance Demon Hunter | `draft` (tank) | M10-01 |

## Coverage and scope notes (M10-01)

`src/coverage.ts` answers **every** playable spec (`@gse/wow-data` `SPECS`): a
template, or an honest scope note when a one-button rotation is a poor fit or
cannot be sourced. `tests/coverage.test.ts` asserts no spec is left uncovered
and that no note makes a combat-state claim. The M10-01 tank drafts above are
the spec's **damage priority only**; each also carries a `fit: "poor"` note
(active mitigation and threat stay the player's job). Healers carry a
`fit: "poor"` note and no template — a sequence cannot choose heal targets.
Specs with no SimulationCraft action list in the midnight branch (Enhancement,
Augmentation), whose core buttons resolve only to passive/overridden rows
(Demonology), whose damage spells carry no learn level so the floor cannot be
met (Devastation), or that are brand-new and still in flux (Devourer) carry a
`fit: "unavailable"` note until a patch day resolves them.

**Class SkillLine fix.** `scripts/extract_spell_fixture.py` now derives the
class kit SkillLine from the authoritative `SkillRaceClassInfo × SkillLine`
join (CategoryID 7, class-named `DisplayName_lang`), not the exact-ClassMask
majority in `derive_spec_spells.py`, which resolved Hunter, Priest and Druid to
the shared SkillLine 810 (no TraitTree) and so found no talent nodes — the same
defect PR #55 fixed for the TypeScript data generator (`.claude/rules/game-data.md`).
This is what makes the five previously-empty classes (Hunter, Priest, Monk,
Druid, Evoker) extractable.

The three M3-03 files (`63`, `70`, `72`) are hand-authored at game version
`12.1.0` and graded by `tests/template-content.test.ts` against their DB2
fixtures at the full exemplar bar (levelling-order notes, the published
step-count table, the Alt-hold latency figure). The M3-04 files are **drafts**
reduced from SimulationCraft APLs by the same rule; they are graded by
`tests/template-drafts.test.ts` on the two gates the M3-04 ticket names — the
shippable schema bound to the spec's DB2 fixture, and `generateBundle` clean at
max and a mid level — and refined toward the exemplar bar by M5-05 and in-game
testing.

`draft` means sourced and tested, not yet played: nothing here has been checked
in game, and every fact that most needs a human is flagged `verify: true` on
its line (in-game confirmation is owner ticket M0-04). A draft omits a line it
cannot source honestly — an APL action with no matching spell row for the spec,
a token that resolves to a passive spell, or a baseline spell with no DB2 learn
level and no talent node — and names the gap in its `notes`, rather than
guessing an id or an unlock.

A template is **an order and an intent, not a decision.** GSE cannot read
cooldowns, resources, buffs, health or enemy count. Nothing in a template fires
"when ready"; the notes say where an APL condition was dropped and what that
costs.

## Schemas

- `RotationTemplateSchema` is the format: every rule that needs no game data.
  `unlock` and `minTemplateLevel` are optional in it, so a draft whose unlocks
  are not resolved yet still parses.
- `ShippableTemplateSchema` is what ships (`parseTemplate`, `TEMPLATES`): the
  format plus a `minTemplateLevel` and an `unlock` on every `priority`, `aoe`,
  `cooldowns` and `stub` line.
- `templateSchemaWithSpellData(spells)` (`src/spell-data.ts`) is the shippable
  schema bound to a spec's DB2 rows: every id exists, no pressed line names a
  passive spell, every unlock matches the evidence, and every choice-node or
  `grantedVia` line is `verify: true`. The content tests run each template
  through it against its fixture.

## Fields

Template:

| Field | Meaning |
|---|---|
| `specId` | Blizzard specialization id; the file name matches it. |
| `gameVersion` | The `@gse/wow-data` version the ids and unlocks were taken at. |
| `author` | Who wrote it. |
| `sources` | Every source consulted, one per entry, prefixed with its kind: `simc-apl: <path>@<sha> (…)`, `gse-sample: <path>@<sha> (…)`, `gse-source: <file>@<sha> (…)`, `wowlazymacros: <https URL> (…)`, `db2: … build 12.1.0.69814 (…)`, `simc-class-module: …`. A per-line `source` on a `simc-apl`, `gse-sample` or `wowlazymacros` line must match one of those entries. |
| `status` | `placeholder`, `draft` or `verified`. |
| `clickRate` | The `MS Click Rate` the template assumes, in ms (default 250). |
| `minTemplateLevel` | The floor: the lowest character level the template is for, 10 or more. Required to ship. |
| `everyClick` | Raw macro lines for the sequence's Repeat block (Interval 2; see "Step counts"). |
| `priority` | The single-target body, highest value first. |
| `aoe` | The AoE variant, as changes to `priority` (see below). |
| `cooldowns` | Burst cooldowns kept out of the body, each gated with a reason; emitted as Priority children after the body when the cooldown setting is on. |
| `stub` | The stub `/macro` lines, in the order they are emitted before `/click <sequence>`. |
| `excluded` | Spells a one-button sequence must never press, each with a `why`. |
| `opener` | A max-level `/castsequence reset=combat` opener, or `null`. |
| `activationNotes` | Sentences for the bundle's activation guide, with provenance and `verify` like any line. |
| `notes` | What the template is, how it was reduced, and what it does not do. |

Every line (`everyClick`, `priority`, `aoe`, `cooldowns`, `stub`, `excluded`,
`opener` and its `spells`, `activationNotes`):

| Field | Meaning |
|---|---|
| `provenance` | Where the line came from (below). Required. |
| `source` | `path@sha#Lnn` or `path@sha#Lnn-Lmm` for `simc-apl` and `gse-sample`; an https URL on `wowlazymacros.com` for `wowlazymacros`. Required for those three; an optional `path@sha` cross-reference on any other line (e.g. `Storage.lua@942d137#L2873-L2880`). |
| `note` | Free text for reviewers and the activation guide. |
| `verify` | `true` when a sourced line still has one named fact to confirm. |
| `verifyReason` | One line: which fact and why it is unsettled. Required with `verify: true`. |

Line-specific fields:

| Field | On | Meaning |
|---|---|---|
| `spellId` | all but `everyClick` and `activationNotes` | A spell id from the spec's DB2 fixture. Never a name. Never a passive spell on a line that presses. |
| `role` | `priority`, `aoe`, `stub`, opener spells | `builder`, `spender`, `filler`, `maintenance`, `burst`, `utility`, `pet`. Advisory, except that an opener may not put a `spender` with a `builder` or `filler`, and a `burst` body line needs the note described under "Cooldowns in the body". |
| `tags` | `priority`, `stub` | `st`, `aoe`, `cleave`, `execute`, `opener`, `movement`, `defensive`. |
| `unlock` | `priority`, `aoe`, `cooldowns`, `stub`, opener spells | How the character gets the spell (below). Required to ship. |
| `swapFor` | `aoe` | The priority spell this replaces, in place, in the AoE variant. Without it, the line goes to the top of the AoE variant and leaves its single-target position. |
| `atCursor` | `stub` | Ground-targeted: the generator emits the stub line with `@cursor`. Refused on `aoe` and `cooldowns` lines, and `swapFor` on an `atCursor` line is refused with its own message. |
| `gate` | `cooldowns`, `stub` | Macro conditionals without brackets, e.g. `mod:alt,combat`: one conditional group on one line, so no `;` and no line break; `known:` takes a numeric id. A stub gate names `mod:shift`, `mod:ctrl` or `mod:alt` and `nochanneling`. |
| `behindCooldownSetting` | `cooldowns`, `stub` | `true`: the wizard's cooldown setting decides whether the line is emitted. |
| `reason` | `cooldowns`, `stub` | Why it is gated, or what the modifier does, in words the player reads. Required. |
| `why` | `excluded` | Why it is never pressed. Required. |
| `text` | `activationNotes` | The sentence the activation guide prints. |

## Unlocks

`unlock` says how a character gets the spell:

- `{ "kind": "level", "level": 10 }` — the spell is learned at a level. `level`
  is the fixture row's `level`, the learn level from the class-baseline or spec
  join, and nothing else.
- `{ "kind": "talent", "traitNodeId": 81525, "spentRequired": 20, "traitCurrencyId": 2800 }`
  — the spell is a node of the class talent tree. `traitNodeId` names a node the
  fixture row lists in `traitNodes`. `spentRequired` is the largest point gate on
  that node (`TraitCond` CondType 0) and `traitCurrencyId` is the currency that
  gate counts; both are absent when the node has no gate. **A point count is
  never shown without its currency.** Which currency is which is **verify**:
  spec-tree nodes gate on 2800 and class-tree nodes on 2801 in this build, so
  2800 reads as spec points and 2801 as class points, but `TraitCurrency` is not
  in the cache.
- `"granted": true` when a `TraitCond` CondType 2 row grants the node to the
  spec, absent otherwise.
- `"grantedVia": <spellId>` when the spell on a granted node is a passive and
  the line presses the active spell with the same name and icon instead.

**A pressed line never names a passive spell** (SpellMisc `Attributes_0 & 0x40`,
recorded as `passive` in the fixture); it would press nothing. When a granted
node's spell is a passive, the line keeps the active spell and names the passive
in `grantedVia`. Retribution's Hammer of Wrath is the case: 24275 is the active
spell with the same icon (7439209) as passive 1241288 on granted node 81510. The
link is inferred from name and icon, not from a DB2 link, so the line is
`verify: true`, and the schema refuses a `grantedVia` whose name or icon differs.

**Labels.** A talent line has no level. The generator (M4-02) keeps it as plain
`/cast <id>` and labels it from its unlock: a level unlock "unlocks at level
<n>"; a granted node "granted by the spec"; every other talent line — a
point-gated node, a choice node, or a plain node the player spends a point on —
"talent: skipped until you learn it". An unlearned talent is skipped in game,
never stalled on. `unlockLabel` in `src/spell-data.ts` is the rule.

When a node holds more than one spell (`entrySpellIds`), the player has one of
them. A line on such a choice node carries `verify: true` with the node id in
its reason (Fury's Avatar and Bladestorm, node 90415; Fire's Flamestrike, node
109409).

## The floor

`minTemplateLevel` is 10 in all three templates. **A level 1–9 character is on
an Initial spec and gets no bundle.** The schema refuses a template whose every
`priority` line unlocks above `minTemplateLevel + 10`, or only by talent: a
character at the floor would press nothing.

## Provenance

| Value | Meaning |
|---|---|
| `simc-apl` | The line's **position** comes from a SimulationCraft action priority list (`midnight` branch). GPL-3.0: read as data, cited by path, sha and line, never vendored. |
| `gse-sample` | The line's **shape** comes from a GSE sample macro (`Deprecated/OldSampleMacros/*.lua`). The GSE repository is All Rights Reserved: cited by path, sha and line, never pasted. The samples are GSE2/Legion-era, so their spell lists are not used. |
| `wowlazymacros` | The line comes from a wowlazymacros.com post, cited by its URL. The schema accepts only `https://wowlazymacros.com/…`: no other scheme or host, no subdomain, user info or port. Cited, never pasted. |
| `author` | Written and reasoned by the author, typically an exclusion or an activation note; an optional `source` cross-references the fact (GSE source for the Alt-pause notes). |
| `verify` | Drafted and not checked against any source (M3-04 drafts). A hand-authored template has none. |

**`provenance: "verify"` versus `verify: true`.** The first says the whole line
is unsourced. The second says the line is sourced but one fact in it — usually
which of several same-named spell ids is the button — still needs a human or an
in-game capture. The UI shows both as unverified.

## Where ids and unlocks come from

Every `spellId` is taken from real DB2 data at build `12.1.0.69814` and must
appear in `tests/fixtures/<specId>-12.1.0.69814.json`. The fixture is produced
by `scripts/extract_spell_fixture.py` from the wago.tools CSV exports in the
gitignored `packages/wow-data/.cache/`. Its header records the build and both
commands, and the output is byte-deterministic for the same cache and ids. Each
row carries:

- `level` — the learn level from the class-baseline and spec join (the M3-00
  recipe, `packages/wow-data/scripts/research/derive_spec_spells.py`, imported,
  not copied); `null` for every other row.
- `source` — `class-baseline`, `spec`, `talent` or `hero-talent`.
- `passive` and `iconFileDataId` — from the spell's DifficultyID 0 `SpellMisc`
  row (`Attributes_0 & 0x40`, `SpellIconFileDataID`).
- `spellLevels` — the raw `SpellLevels` rows (DifficultyID 0). On a talent spell
  they are evidence, not a learn level.
- `traitNodes` — every node of the class `TraitTree` the spell sits on for the
  spec, with `nodeType`, `entrySpellIds`, `overridesSpellId`, `spentGates` and
  `granted`. In 12.x most rotational spells (Blade of Justice, Bloodthirst,
  Rampage, Pyroblast, Combustion) exist only here.

When the fixture has more than one row with the same name (Judgment, Execute,
Raging Blow, Fire Blast, Hammer of Wrath, …), the template picks one and the
line carries `verify: true` with the reason. Where a talent overrides a base
spell, the template uses the base id when it has a level unlock (Fire Blast
319836, which Fire's talent 108853 overrides) and names the override in the
note; GSE stores the id, and how the game resolves it to the override is
**verify**. The tests enforce all of this.

## How an APL becomes an order

SimulationCraft conditions read state GSE cannot: resources, buffs, procs,
cooldown timers, enemy count, target health, fight length. A template keeps
the APL's order and drops the conditions, by one rule applied to every spec:

1. Take the list the default action list routes a single target to (named in
   the template's `notes`).
2. Remove what does not belong in the body: burst cooldowns go to `cooldowns`
   (or to `stub` in a template that has a stub), interrupts and defensives to
   `excluded`, the AoE alternative to `aoe`, ground-targeted spells to `stub`
   lines with `atCursor`, and actions with no spell row for the spec in the
   build's data (typically a hero-talent replacement of another button) are
   dropped with a note on the button they replace.
3. Place each remaining spell at its **first** position in the list. A
   `call_action_list` places the called list's spells where it is called. A
   called list whose every line the APL runs off the global cooldown (Fire's
   `fireblast` list) is placed directly below the list's first unconditional
   line instead: its place at the end of the list says little about how often
   the APL presses it.
4. A spell the APL **only** ever casts behind a condition does not outrank the
   list's first unconditional line. (For Fire, this keeps Fireball first.) **A
   proc-gated spell that is castable without its proc (a long hard cast) goes to
   the stub as a player-read modifier, not into the body** (Fire's Pyroblast, a
   Shift line).
5. Each line's `note` names the APL lines and the conditions dropped.

## Levelling order

`priority` is ordered by value, not by unlock level: plain `/cast <id>` skips a
spell the character has not learned, so a high-level spender at the top of the
list costs a low-level character nothing. **Rule:** a line with a level unlock
placed above lines with lower level unlocks names each of them in its `note` as
`<name> (level <n>)` — "It sits above Judgment (level 3) and Crusader Strike
(level 1)" — and names no line it does not sit above. Talent lines are outside
the check. `tests/template-content.test.ts` compares the named set with the
actual order, so moving a levelled line fails the test.

## Cooldowns in the body

**Rule: a body line is never `[combat]`-gated.** A spell on a cooldown that the
APL presses in its ordinary list stays in `priority` with `role: "burst"`, and
its `note` says why `W_COOLDOWN_NO_COMBAT` does not apply: the APL presses it as
part of the rotation, not from a cooldowns list, and a `[combat]` gate would
skip it on the click that starts a pull (Wake of Ashes, Divine Toll, Odyn's
Fury). Burst cooldowns held for a target the player chooses go in `cooldowns`
(or `stub`) behind `mod:alt,combat`. The schema refuses a `burst` body line
whose note does not name the rule.

## Step counts

A Priority loop of n children compiles to n(n+1)/2 steps
(`docs/MACRO_CONVENTIONS.md` §3). With the cooldown setting on, every
`behindCooldownSetting` `cooldowns` line is appended to the route's Priority
loop as an extra child after the body; it never goes in a Repeat block. Stub
lines are outside the sequence and add no steps.

| Spec | Route | Cooldown setting off | Cooldown setting on |
|---|---|---|---|
| 63 | Default | 6 | 6 |
| 70 | Default | 28 | 45 |
| 70 | AoE | 28 | 45 |
| 72 | Default | 21 | 45 |
| 72 | AoE | 21 | 45 |

Fire's AoE route is its Default body plus the Ctrl stub line. The `/startattack`
line of 70 and 72 is the sequence's Repeat block with Interval 2 (GSE's
default), which current GSE injects every Interval + 1 compiled steps
(`docs/GSE_FORMAT.md` §2.3, `Storage.lua:2456@942d137`). Those injected steps
come on top of the Priority counts above; the compiler (M1-05) reports the
total the player sees. `tests/template-content.test.ts` recomputes this table
from the templates.

**Decision (M3-03F, item 2; 2026-09-14).** The count a player is shown — the
step count in M1-06's validation report and the block lengths and totals M4-02
prints in the activation guide — is the **compiled total**: the Priority-loop
count above plus the Repeat block's injected steps, as `compileVersion`
(M1-05) returns it, never the Priority-loop count alone. The table above is the
Priority-loop count because M1-05 does not exist yet; once it lands, M1-05 and
M4-02 report `compileVersion`'s total and this table is recomputed to match.
The Alt-hold latency figure in the activation guide (below) follows the same
rule: it is the Priority-loop count today and becomes the compiled total once
Repeat injection is computed.

## The stub

`stub` lines are the optional stub `/macro` of `docs/MACRO_CONVENTIONS.md` §5.2:
modifier lines the player reads, then `/click <sequence>`. They are emitted in
array order; an off-GCD spell comes before a GCD spell (Fire: Combustion, then
Meteor). Every stub gate names the modifier (`mod:shift`, `mod:ctrl`,
`mod:alt`) and `nochanneling`; the spell is always an id; `atCursor` adds
`@cursor`. The sequence never sees the modifier.

**Length.** The schema refuses a stub whose macro would exceed 255 characters,
counted as a bare `#showtooltip`, each line as `/cast [<gate>(,@cursor)] <id>`,
and `/click ` with a 32-character sequence name, joined by newlines. The
generator re-checks with the real sequence name, and without `#showtooltip`
when it does not emit one.

Since 11.0 the stub's `/click` target must contain no macro-type blocks
(`E_CLICK_INTO_MACRO_BLOCKS`). An `everyClick` line or a gated `cooldowns` line
compiles to one, so a template with `stub` lines has neither: its gated
cooldowns are `stub` lines too.

Fire's AoE route shows the shape. Flamestrike is ground-targeted, so it cannot
swap into the body; it is a Ctrl stub line, and the body is unchanged because
the spell it stood in for (Pyroblast) is itself a stub line. **The AoE route
casts no AoE unless the modifier is held**, and the template's notes say so.

**Alt pause.** Every template that gates a line on Alt carries an
`activationNotes` entry citing GSE's click handling, `Storage.lua@942d137`
L2873-L2880: with GSE's option to pause the sequence while Alt is held switched
on, a click presses nothing while Alt is held, so Alt-gated sequence lines
(Retribution, Fury) never press; changing the option needs a reload
(L2756-L2763). Fire's Alt lines are stub lines: the pause options do not affect
stub lines, and with Alt pause on the sequence itself skips that press.

**Alt-hold latency (M3-03F, item 1).** A template whose gated cooldowns are
sequence lines (Retribution, Fury) carries a second `activationNotes` entry
telling the player how long Alt may be held before a gated cooldown fires. The
`behindCooldownSetting` cooldowns are appended after the body, so a gated
cooldown at the lowest priority appears only in the loop's final Priority step:
with the cooldown setting on that is the route's Priority-loop step count (45
for both, per the step-count table). At the template's `clickRate` (250 ms)
that is about 11 seconds. The note states both figures so the player holds Alt
across the pull rather than tapping it — the alternative, moving the off-GCD
cooldown into the Repeat block, would fire it every few clicks and spend it
without the player picking the target. `tests/template-content.test.ts`
recomputes the click count and seconds and checks the note matches. The figure
follows the item-2 decision under "Step counts" once Repeat injection is
computed. Fire's Alt lines are stub lines, pressed by the modifier directly, so
they have no loop latency and carry no such note.

## Openers

`opener` is `null` in all three templates, and each template's `notes` says
why. An opener is the only place a `/castsequence` may appear, and the schema
accepts one only when `minLevel` equals the level cap for the game version
(`LEVEL_CAP`, 90 at `12.1.0`), every spell is known at the cap (a level unlock
at or below it, or a granted talent), `reset` is `combat`, and no `spender`
shares it with a `builder` or `filler`. None of the samples' openers meets
that: SAM_Fire's mixes Fireball with Pyroblast, its spender; SAM_Fury1's pairs
a spender with a cooldown on a seconds-based reset; SAM_RetRef has none.

## From template to bundle (M4-02; not implemented here)

The generator reads a template, the player's level and habits, and
`@gse/wow-data` at `gameVersion`, and produces a bundle:

1. **Floor.** A character below `minTemplateLevel` gets no bundle.
2. **Unlock filter and labels.** Drop every line whose level unlock is above
   the chosen level and record each drop in the bundle report ("unlocks at
   34"). A talent line is kept as plain `/cast <id>`, optionally
   `[known:<id>]`-gated, and labelled "granted by the spec" when its node is
   granted, or "talent: skipped until you learn it" otherwise.
3. **Body.** `everyClick` lines become one Repeat block with Interval 2.
   `priority` becomes a Priority loop of spell-type steps in order. No
   `/castsequence` below the level cap.
4. **Variants.** The AoE variant applies `aoe`: `swapFor` lines replace their
   spell in place; lines without `swapFor` move to the top.
5. **Cooldowns.** When the player's cooldown setting is on, each
   `behindCooldownSetting` `cooldowns` line is appended to each route's
   Priority loop as an extra child after the body, behind its `gate`
   (`/cast [mod:alt,combat] <id>`); it never goes in a Repeat block. A
   `behindCooldownSetting` `stub` line is emitted in the stub. The `reason`
   goes into the activation guide.
6. **Stub.** `stub` lines, in order, as `/cast [<gate>] <id>` (with `@cursor`
   when `atCursor`), then `/click <sequence>`; re-check the 255-character limit
   with the real name.
7. **Excluded** spells are never emitted, and the guide lists them with `why`.
8. **Opener**, only at the level cap, as the first body line.
9. **Activation guide** includes every `activationNotes` entry.
10. **Gate.** Encode with `@gse/core`, validate, and report the step count and
    block lengths. Nothing reaches a copy button without passing both.

## Rules

- **Spell ids, never spell names** in any macro text, on every command line and
  in every name position: `/cast`, `/use`, `#show`, `#showtooltip`,
  `/cancelaura` (an id or nothing) and `known:` (a numeric id). `!` before an id
  is fine.
- **Macro text breaks lines with `\n` only.** CR, VT, FF, U+0085, U+2028 and
  U+2029 are refused, so no reader sees a command another reader misses.
- **Every non-empty macro line is a command**: it starts with `/`,
  `#show`/`#showtooltip`, `--` or `=`. Plain text is refused, and so is any
  Unicode format character (category Cf, e.g. U+200B–U+200F, U+2060–U+2064,
  U+FEFF), which renders as nothing and can hide a command.
- **`/use` only for trinket slots 13 and 14; never `/cast 13` or `/cast 14`.**
- **No `/castsequence`** outside a max-level opener, and **no talent
  conditional** with any prefix (`[talent:x/y]`, `[notalent:x/y]`).
- **No `@cursor` or `target=cursor`** in raw text or a gate: ground targeting is
  a `stub` line with `atCursor`.
- **No passive spell on a pressed line.**
- **Provenance on every line**; `path@sha#Lnn` or a wowlazymacros URL on every
  sourced line.
- **No combat-state claims** in `notes`, `note`, `reason`, `why`,
  `verifyReason` or `activationNotes`. Describe order and intent. The tests scan
  for the common phrasings ("when it is ready", "at 5 Holy Power", "while … is
  active", "as soon as …", "when … procs"), but that scan is a tripwire, not the
  gate: **human review reads all template prose regardless.**
- **Interrupts, hard defensives, externals and group cooldowns** go in
  `excluded` with a `why` the player can read.

## Adding or revising a spec

1. Download the DB2 tables (the command is at the top of
   `scripts/extract_spell_fixture.py`) and list the spec's spells with passive
   flags, icons, nodes, gates and currencies, grants and choices:
   `python3 packages/rotations/scripts/extract_spell_fixture.py --spec <id> --list`.
2. Author the JSON: order from the APL by the rule above, ids and unlocks from
   the list, `verify: true` on every duplicate-name, choice-node and
   `grantedVia` pick.
3. Write the fixture with `--ids <every id the template uses or cites> --out
   packages/rotations/tests/fixtures/<id>-<build>.json`, then
   `pnpm exec prettier --write` it.
4. Add the spec to `src/index.ts`, to `HAND_AUTHORED` and `PUBLISHED_STEPS` in
   `tests/template-content.test.ts`, and to the step-count table above, then run
   `pnpm --filter @gse/rotations test`.

# Domain Glossary

For engineers who do not play World of Warcraft or use GSE. Several of these
are named misleadingly. Modeling them from the name alone produces a wrong
schema or a macro that silently does nothing.

## GSE objects

**GSE (Gnome Sequencer Enhanced)** — an addon that compiles a *template*
into a series of ordinary WoW macro stacks, one per click. It is not a bot
and cannot read combat state.

**Sequence** — the unit a player imports and binds to a key. One
`MetaData` table plus one or more **Versions**. Serialised as the CBOR array
`[name, table]`.

**Version** — a macro variant inside one Sequence (`Versions[1]`,
`Versions[3]`, …). Not a release number. Context routing keys on `MetaData`
(`Raid`, `PVP`, `MythicPlus`, …) each point at a version number. Integer
keys, possibly sparse.

**Block** — one element of a Version's `Actions`. Six kinds, in the
capital-T `Type` field: `Action`, `Repeat`, `Pause`, `Loop`, `If`, `Embed`.

**`Type` vs `type`** — `Type` is the block kind; lower-case `type` is the
secure-button content kind of an Action (`macro`, `spell`, `item`, `pet`,
`toy`). Case-significant, never normalised.

**Step function** — how a Loop's children are laid out per click:
`Sequential` (1 2 3 4), `Priority` (1, 12, 123, 1234), `ReversePriority`
(1, 21, 321), `Random`.

**Priority** — *statistical weighting*, not decision logic. Line 1 appears
in every compiled step and line n in one, so line 1 is attempted n times
for every attempt at line n. Because WoW fires only the first castable GCD
ability in a stack, this approximates a priority list without reading any
state.

**Pause** — not a timer. Expands to N blank clicks; `N = ceil(MS /
clickRate)` or an explicit `Clicks` count, or one `GCD`. A 2000 ms pause
at 250 ms is 8 steps and counts against the 255-step limit.

**Repeat** — an Action re-injected every `Interval` steps into the
container and its children. The GSE3 home for what GSE2 called "KeyPress"
content.

**KeyPress / KeyRelease** — GSE2 sections. In GSE3 they are inert: still
present in old data, scrubbed on save, never compiled. Preserve them for
round-trip; never give them semantics.

**Loop** — a nestable container with its own `Repeat` count and step
function. Every Version is wrapped in an implicit `Loop{Repeat=1}`.

**If** — a compile-time branch on a Lua expression (`Variable`), true
branch `[1]`, optional false branch `[2]`. Evaluated out of combat only.

**Embed** — inlines another Sequence's compiled active version by name.

**Variable** — a Lua function stored by GSE (`funct`), called as
`=GSE.V.Name()` on its own line inside a block, evaluated at compile time
and substituted as text. Boolean-returning variables drive If blocks. Only
`~~GCD~~` survives from the old `~~Name~~` syntax.

**Macro (GSE Macro)** — an ordinary WoW `/macro` body stored and synced by
GSE, optionally *Managed* (recompiled with spell ids and variables).
Different from a `macro`-type block, which is macro text inside a Sequence.

**Collection** — GSE's multi-object export: `{type:"COLLECTION",
payload:{Sequences, Variables, Macros, ElementCount}}` keyed by name.

**Click rate (MS Click Rate)** — the interval GSE assumes between clicks,
used to size Pauses and count steps. Must match the player's key repeater.
250 ms default; below ~100 ms spells are skipped.

**`SpecID`** — one field holding a spec id (e.g. 70), *or* a class id 1–13
(all specs of that class), *or* `0` (Global). The class bucket must match
GSE's own spec → class table.

**Talents** — a legacy free-text field; GSE no longer writes it. Talent
scoping now lives in per-character keybindings, not in the sequence.

**Export string** — `"!GSE3!" + Base64(rawDeflate(CBOR(table)))`. Only
this prefix imports into current GSE. `!GSE3!+` is a protected envelope we
never produce or store. Pre-3.2.28 strings have no prefix (legacy).

**`GSEVersion`** — a number `major*1000 + minor*100 + patch` in MetaData;
must be `> 3200` to import.

**Checksum** — `v1:` (client-salted FNV-1a) or `v2:` (gse.tools Ed25519).
Omitted by us; missing imports cleanly, wrong shows a tamper warning.

**Addon pack** — a `.toc` plus a Lua file of export strings registered via
`GSE.RegisterAddon`; the sanctioned way past chat paste limits.

## WoW macro terms

**GCD (global cooldown)** — the ~1.5 s (haste-reduced) lockout after most
abilities. One GCD ability per click; that is the whole reason a stack of
`/cast` lines behaves like a priority list.

**Off-GCD / non-GCD** — abilities that do not trigger the GCD (many
trinkets, some cooldowns). Safe to put in a Repeat block.

**Macro text (macrotext)** — the body of a macro, 255 characters max. A
GSE `macro` value that does not start with `/`, `#` or `=` is instead the
*name* of an in-game macro.

**Conditional** — `[combat]`, `[mod:shift]`, `[known:12345]`, `[@cursor]`
… evaluated per click by the client from UI state, never from combat
data. `[talent:x/y]` is dead since 10.0.

**`/castsequence`** — a WoW command that steps through a list only when
the current cast *succeeds*. An unlearned, out-of-range or resource-starved
spell **stalls it forever** until a `reset=` condition. Never in a
levelling sequence.

**`reset=`** — `combat`, `target`, `shift/ctrl/alt`, or seconds since the
macro was last pressed; seconds never elapse while spamming.

**`/click`** — press a named button from a macro; since 11.0 restricted so
a macro cannot `/click` a sequence that contains macro blocks.

**Stub macro** — a thin in-game `/macro` holding `[mod:*]` and `@cursor`
lines that ends in `/click <Sequence>`.

**Trinket slots** — inventory slots 13 (top) and 14 (bottom); `/use 13`.

**Spell id vs spell name** — ids are stable across locales and talent
renames; names are not. GSE stores ids; so do we.

**Known / learned** — whether the character has the spell at its current
level and spec. `/cast` of an unknown spell is silently skipped; that is
what makes `/cast`-only levelling sequences degrade gracefully.

**Spec (specialization)** — a subdivision of a class; 40 exist. A character
switches freely; it is a moment property, not a character property.

**Level** — 1 to the cap (90 in Midnight 12.1). Spells unlock at fixed
levels per spec; `@gse/wow-data` carries the table per `game_version`.

**Game version / patch** — `12.1.0` etc. Spell names, ids-to-names, icons
and unlock levels change per patch; data is stored per version, never
overwritten.

## Product terms

**Creation** — any of Collection, Sequence, Variable, Macro as stored by
GSE-Architect.

**Revision** — an immutable stored state of a creation with a content hash.
Editing makes a new revision; nothing is overwritten.

**Workspace** — a player's local (IndexedDB) or claimed (Supabase) set of
creations.

**Bundle** — the wizard's output: sequence + optional stub macro +
activation guide + validation report.

**Click simulator** — an in-browser dry run of the compiled steps: which
lines are attempted per click, which are unknown at the chosen level,
step count, block lengths. It does not model cooldowns or resources and
says so.

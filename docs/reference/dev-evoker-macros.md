# Devastation Evoker — community macro reference

Plain WoW **utility** macros collected as reference for the wizard's ability and
conditional vocabulary. These are single-purpose quality-of-life macros
(defensive, targeting, movement), **not** GSE one-button rotations, so they are
reference only — they are never decoded, stored, or shipped as `@gse/core`
fixtures. Per [ADR-0012](../DECISIONS.md), third-party public macros are reused
for this private tool with attribution; we credit the authors and never present
their work as ours.

**Source:** [Wowhead — Devastation Evoker UI & Macros (Midnight)](https://www.wowhead.com/guide/classes/evoker/devastation/addons-macro-ui-imports),
guide by **Preheat**, updated 2026-08-12. Guide macro plus community macros from
the page comments. Pulled 2026-09-16.

> These macros target patch-10.0+ / Midnight game state and use live WoW macro
> conditionals (`@cursor`, `mod:`, `@mouseover`, `bonusbar:`). They exercise the
> secure macro system in the game client — GSE cannot read combat state, and
> nothing here implies it can.

## Cooldown / burst

```
# Dragonrage + early Deep Breath eject + top trinket  (Preheat)
#showtooltip Dragonrage
/cancelaura Deep Breath
/cast Dragonrage
```

Trinkets/potions are appended by slot or item id, e.g. `/use 13` (top trinket),
`/use 14`, `/use item:<id>`. In Midnight trinkets are generally delayed, so this
is situational.

## Deep Breath (cursor-targeted)

```
# Deep Breath at cursor  (DizzyHarris)
#showtooltip
/cast [@cursor] Deep Breath(Black)
```

## Living Flame (self-heal / target variants)

```
# Mouseover ally or self  (Grusan)
#showtooltip
/cast [@mouseover,nodead,exists,help][@player] Living Flame
```

```
# shift = self, alt = mouseover, else current target  (narghoul)
#showtooltip
/cast [mod:shift,@player][mod:alt,@mouseover,exists,nodead][nomod,@target,exists,nodead] Living Flame(Red); Living Flame(Red)
```

## Movement / utility

```
# Hover for the buff only, no full GCD  (shodoheals)
#showtooltip
/cast Hover
/cast NULL
```

```
# Surge Forward (Dragonriding or Racial) + Hover, all-in-one  (SilverSeraphim)
#showtooltip
/cast [bonusbar:5] Surge Forward(Dragonriding); [bonusbar:1] Surge Forward(Racial); Hover
```

```
# Soar / mount toggle  (Rifkin11)
/cast [mod:ctrl] Soar; Tangled Dreamweaver
```

## Rescue (self-cast one click)

```
# Rescue to your own position  (parseck / Thebawzz)
#showtooltip Rescue
/cast [@player] Rescue
```

## Defensive "oh crap"

```
# Layered defensives  (mattwilsonnc)
/cast Renewing Blaze(Red)
/cast Obsidian Scales(Black)
/cast Emerald Blossom(Green)
```

## How the wizard uses this

These inform the ability set and the WoW macro **conditional** vocabulary the
generator and validator should recognise (`@cursor`, `@mouseover`, `mod:`,
`bonusbar:`, `[help]`, `[nodead]`). They are *not* rotation inputs: the wizard
builds a priority one-button `/cast` sequence, which none of these utility macros
represent. When M3-06 benchmarks the wizard against real rotations, the corpus
comes from real GSE exports, not from this reference list.

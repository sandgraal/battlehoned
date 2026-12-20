# Augmentation Evoker — tool reference

Derived from the repository owner's own living Aug Evoker guide ("Chris's
Augmentation Evoker Guide", v1.2, Sept 2026) and the community sources it cites
(Wowhead/Preheat & Jereico, Icy Veins/Saeldur, Method/Daylea, Murlok.io,
Archon). Owner content reused for this private tool with attribution
([ADR-0012](../DECISIONS.md)); the game/spec facts are attributed to those
guides, not asserted by us.

SpecID **1473** (Augmentation). Patch context: Midnight 12.1, Season 2.

## GSE scope for Augmentation — read first

**Augmentation is the worst-fit spec in the game for a one-button GSE sequence,
and we say so.** Its entire skill expression is manual and combat-state-reactive
— exactly what GSE **cannot** do ([AGENTS.md](../../AGENTS.md), no combat-state
claims):

- **Prescience** must be cast on _specific chosen allies_ (your top DPS), and
  recast at 2 charges. GSE cannot pick a target or count charges.
- **Ebon Might** is refreshed by _remaining duration_ (~5.5s left); **Eruption**
  is pressed at _2 Essence Burst stacks_; **Breath of Eons** is timed into the
  _group's burst window_. GSE reads none of buff duration, resources, cooldowns
  or allies' cooldowns.

So a generated Aug GSE macro is an **offensive-filler skeleton only**, and its
copy must never imply it manages buffs, charges, targeting or timing. The
support core stays on the player's hands via standalone macros (below) and
click-cast addons (Cell, PrescienceHelper, AugMacroHelper — see the owner
guide).

## Offensive filler priority (the GSE-able subset)

A fixed `/cast` priority the game resolves by skipping what is unavailable — no
stack/'@'-target/timing logic. Order from the guide's raid (Chronowarden)
priority, reduced to what GSE can emit:

1. Ebon Might (kept up as best-effort — pressed in order, not duration-tracked)
2. Fire Breath (Rank 1)
3. Upheaval (Rank 1)
4. Eruption
5. Living Flame / Azure Strike filler

Honesty notes the wizard must carry: "refresh at 5.5s", "at 2 Essence Burst",
"recast at 2 charges", "into group burst" are **manual reads** and cannot be
gated in the sequence. Empowered spells (Fire Breath, Upheaval) root while
channeling — Rank 1 (instant release) is used so the button never stalls.

## Support macros (standalone, player-pressed — not rotation)

Plain WoW support macros from the owner guide §6 (community-sourced:
Wowhead ability threads, RainRubie's Aug macro set, Method's support-macro
pattern). These are valid _single_ GSE macros, not one-button rotations, and
carry live WoW conditionals (`@mouseover`, `@cursor`, `mod:`, `[help]`).

```
# Prescience — mouseover, else current target
#showtooltip Prescience
/cast [@mouseover,help,nodead][] Prescience
```

```
# Prescience on two named allies (replace raid1/raid2 with unit ids or names)
#showtooltip Prescience
/cast [@raid1] Prescience
/cast [@raid2] Prescience
```

```
# Blistering Scales — mouseover
#showtooltip Blistering Scales
/cast [@mouseover,help,nodead][] Blistering Scales
```

```
# Cauterizing Flame — mouseover dispel
#showtooltip Cauterizing Flame(Red)
/cast [@mouseover,help,nodead][] Cauterizing Flame(Red)
```

```
# Breath of Eons at cursor, instant
#showtooltip Breath of Eons
/cast [@cursor] Deep Breath
```

```
# Tip the Scales cancelaura tech (Time Skip build) — press once to empower,
# again to cancel so the cooldown starts immediately
#showtooltip
/cast Tip the Scales
/cancelaura Tip the Scales
```

```
# Rescue focus to you, snap back to prior target
#showtooltip Rescue
/tar [@focus]
/cast Rescue
/targetlasttarget
```

```
# Quell interrupt — mouseover, falls back to focus
#showtooltip Quell
/cast [@mouseover,harm,nodead][@focus,harm,nodead][] Quell
```

## Talents / hero trees

- **Chronowarden** — raid & high coordinated M+; strengthens Prescience and
  longer cooldowns (buff-focused). M+ pug data leans ~76% Chronowarden.
- **Scalecommander** — lower/pug keys, heavy sustained AoE; personal-damage
  focused (Eruption, Bombardments, Breath of Eons); no ally-coordination
  dependency.
- Apex talent **Duplicate** takes all 4 points in every build.

## Stat priority (PvE, S2 consensus)

Intellect > Mastery > Crit ≈ Haste > Versatility. (PvP differs — see owner
guide §12.) Always Droptimize the actual character; sites conflict, and Aug sims
report **RDPS, not personal DPS**.

## Key abilities (for the generator's ability set)

Ebon Might, Prescience, Eruption, Fire Breath, Upheaval, Breath of Eons
(Deep Breath), Living Flame, Azure Strike, Blistering Scales, Cauterizing Flame,
Tip the Scales, Rescue, Quell, Hover, Time Skip. Resolve ids via `@gse/wow-data`
at the target `game_version`; never hardcode.

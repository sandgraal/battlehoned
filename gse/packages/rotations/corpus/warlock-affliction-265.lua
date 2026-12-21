-- Source: https://github.com/jordanellis8686-wq/warlock-gse3-midnight
-- File: gse/Warlock_Affliction_Leveling_Optimized.lua
-- In-file Author: Bussyblastr Bargain Bin
-- SpecID: 265 (Affliction Warlock)
-- Game version: WoW Midnight 12.0.5
-- Pulled: 2026-09-16. Verbatim, single sequence extracted (no bulk-mirror; ADR-0012).
-- Shared as a GSE RegisterAddon Lua table, not a !GSE3! wire string.
-- NOTE: embeds combat-state-reading Lua (/run, PreMacro auras) that no priority
-- line consumes. Preserved verbatim as data. See corpus/BENCHMARK.md.

Sequences = Sequences or {}

Sequences["Warlock_Affliction_Leveling_Optimized"] = {
    SpecID = 265,
    Author = "Bussyblastr Bargain Bin",
    Help = "Smart Affliction leveling with Hero Talent detection. SHIFT=burst, CTRL=defensives, ALT=utility.",
    MacroVersions = {
        [1] = {
            StepFunction = "Priority",
            KeyPress = {
                "/targetenemy [noharm][dead]",
                "/petattack [@target,harm,nodead]",
                -- Hero Talent detection via macro conditionals
                "/run local heroSpec = C_ClassTalents.GetActiveHeroTalentSpec(); GSEStore['AFF_HERO_SPEC'] = heroSpec or 0;",
                -- Defensive cooldowns
                "/cast [mod:ctrl,@player] Unending Resolve",
                "/cast [mod:ctrl,@player] Dark Pact", 
                "/cast [mod:ctrl] Mortal Coil",
                -- Utility
                "/cast [mod:alt] Create Soulwell",
                "/cast [mod:alt] Demonic Gateway",
                "/cast [mod:alt,@player] Demonic Circle: Teleport",
                -- Burst cooldowns
                "/cast [mod:shift] Summon Darkglare",
                "/cast [mod:shift] Dark Harvest",
            },
            PreMacro = [[
                -- Smart DoT refresh logic with pandemic windows
                local agony = C_UnitAuras.GetPlayerAuraBySpellID(980)
                local corruption = C_UnitAuras.GetPlayerAuraBySpellID(146739)
                local ua = C_UnitAuras.GetPlayerAuraBySpellID(316099)
                local shards = UnitPower("player", Enum.PowerType.SoulShards)
                local heroSpec = GSEStore['AFF_HERO_SPEC'] or 0
                local combat = UnitAffectingCombat("player")
                
                -- Pandemic thresholds (30% of duration: Agony 18s=5.4s, Corruption 14s=4.2s, UA 21s=6.3s)
                local agonyPandemic = agony and (agony.expirationTime - GetTime()) < 5.4
                local corruptionPandemic = corruption and (corruption.expirationTime - GetTime()) < 4.2
                local uaPandemic = ua and (ua.expirationTime - GetTime()) < 6.3
                
                GSEStore['AGONY_PANDEMIC'] = agonyPandemic
                GSEStore['CORRUPTION_PANDEMIC'] = corruptionPandemic  
                GSEStore['UA_PANDEMIC'] = uaPandemic
                GSEStore['SHARDS'] = shards
                GSEStore['HERO_SPEC'] = heroSpec
                GSEStore['IN_COMBAT'] = combat
            ]],
            "/cast [nochanneling] Agony",
            "/cast [nochanneling] Corruption", 
            "/cast [nochanneling] Unstable Affliction",
            "/cast [nochanneling] Seed of Corruption",
            "/cast [nochanneling] Haunt",
            "/cast [nochanneling] Drain Soul",
            "/cast [nochanneling] Shadow Bolt",
            "/cast [nochanneling] Malefic Grasp",
            KeyRelease = {
                "/startattack",
            },
        },
    },
}

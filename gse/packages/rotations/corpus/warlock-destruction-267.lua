-- Source: https://github.com/jordanellis8686-wq/warlock-gse3-midnight
-- File: specs/Destruction/gse/single-target/Warlock_Destruction_Hellcaller_Leveling_Optimized.lua
-- In-file Author: Bussyblastr Bargain Bin
-- SpecID: 267 (Destruction Warlock)
-- Game version: WoW Midnight 12.0.5
-- Pulled: 2026-09-16. Verbatim, single sequence extracted (no bulk-mirror; ADR-0012).
-- Shared as a GSE RegisterAddon Lua table, not a !GSE3! wire string.
-- NOTE: this author embeds combat-state-reading Lua (/run, PreMacro auras) that
-- no priority line consumes. Preserved verbatim as data; GSE compiles the priority
-- out of combat and cannot branch on it. See corpus/BENCHMARK.md.

Sequences = Sequences or {}

Sequences["Warlock_Destruction_Hellcaller_Leveling_Optimized"] = {
    SpecID = 267,
    Author = "Bussyblastr Bargain Bin",
    Help = "Smart Destruction leveling with Hero Talent detection. SHIFT=burst, CTRL=defensives, ALT=utility.",
    MacroVersions = {
        [1] = {
            StepFunction = "Priority",
            KeyPress = {
                "/targetenemy [noharm][dead]",
                "/petattack [@target,harm,nodead]",
                -- Hero Talent detection
                "/run local heroSpec = C_ClassTalents.GetActiveHeroTalentSpec(); GSEStore['DEST_HERO_SPEC'] = heroSpec or 0;",
                -- Defensive cooldowns
                "/cast [mod:ctrl,@player] Unending Resolve",
                "/cast [mod:ctrl,@player] Dark Pact",
                "/cast [mod:ctrl] Mortal Coil",
                -- Utility
                "/cast [mod:alt] Fear",
                "/cast [mod:alt] Create Soulwell",
                "/cast [mod:alt] Demonic Gateway",
                -- Burst cooldowns
                "/cast [mod:shift] Summon Infernal",
                "/cast [mod:shift] Avatar of Destruction",
            },
            PreMacro = [[
                -- Resource and cooldown tracking
                local shards = UnitPower("player", Enum.PowerType.SoulShards)
                local maxShards = UnitPowerMax("player", Enum.PowerType.SoulShards)
                local playerLevel = UnitLevel("player")
                local heroSpec = GSEStore['DEST_HERO_SPEC'] or 0
                local combat = UnitAffectingCombat("player")
                
                -- Cooldown checks with proper nil handling
                local infernalCDInfo = C_Spell.GetSpellCooldown(116461)
                local infernalCD = infernalCDInfo and infernalCDInfo.startTime == 0
                local avatarCDInfo = C_Spell.GetSpellCooldown(386936)
                local avatarCD = avatarCDInfo and avatarCDInfo.startTime == 0
                
                -- Immolate tracking
                local immolate = C_UnitAuras.GetPlayerAuraBySpellID(157736)
                local immolatePandemic = immolate and (immolate.expirationTime - GetTime()) < 5.4
                
                -- Backdraft stacks (Conflagrate grants Backdraft)
                local backdraft = C_UnitAuras.GetPlayerAuraBySpellID(117828)
                
                GSEStore['SHARDS'] = shards
                GSEStore['MAX_SHARDS'] = maxShards
                GSEStore['SHARD_PCT'] = shards / maxShards
                GSEStore['PLAYER_LEVEL'] = playerLevel
                GSEStore['HERO_SPEC'] = heroSpec
                GSEStore['IN_COMBAT'] = combat
                GSEStore['INFERNAL_READY'] = infernalCD
                GSEStore['AVATAR_READY'] = avatarCD
                GSEStore['IMMOLATE_ACTIVE'] = immolate ~= nil
                GSEStore['IMMOLATE_REFRESH'] = immolatePandemic
                GSEStore['BACKDRAFT_STACKS'] = backdraft and backdraft.applications or 0
                GSEStore['SHARDS_FOR_CHAOS'] = shards >= 2
                GSEStore['SHARDS_FOR_SOULFIRE'] = shards >= 1
            ]],
            "/cast [nochanneling] [known:Soul Fire] Soul Fire",
            "/cast [nochanneling] Chaos Bolt",
            "/cast [nochanneling] Conflagrate",
            "/cast [nochanneling] Immolate",
            "/cast [nochanneling] Incinerate",
            KeyRelease = {
                "/startattack",
            },
        },
    },
}

-- Source: https://github.com/jordanellis8686-wq/warlock-gse3-midnight
-- File: gse/Warlock_Demonology_Leveling_Adaptive.lua
-- In-file Author: Bussyblastr Bargain Bin
-- SpecID: 266 (Demonology Warlock)
-- Game version: WoW Midnight 12.0.5
-- Pulled: 2026-09-16. Verbatim, single sequence extracted (no bulk-mirror; ADR-0012).
-- Shared as a GSE RegisterAddon Lua table, not a !GSE3! wire string.

Sequences = Sequences or {}

Sequences["WL_Demo_Leveling_Adaptive"] = {
    SpecID = 266,
    Author = "Bussyblastr Bargain Bin",
    Help = "Demonology adaptive leveling sequence. SHIFT = burst tools, CTRL = defensives, ALT = utility.",
    MacroVersions = {
        [1] = {
            StepFunction = "Priority",
            KeyPress = {
                "/targetenemy [noharm][dead]",
                "/petattack [@target,harm,nodead]",
                "/cast [mod:ctrl,@player] Unending Resolve",
                "/cast [mod:ctrl,@player] Dark Pact",
                "/cast [mod:alt] Fear",
                "/cast [mod:alt,@player] Mortal Coil",
                "/cast [mod:shift] Grimoire: Felguard",
                "/cast [mod:shift] Nether Portal",
                "/cast [mod:shift] Summon Demonic Tyrant",
            },
            "/cast [nochanneling] Power Siphon",
            "/cast [nochanneling] Call Dreadstalkers",
            "/cast [nochanneling] Hand of Gul'dan",
            "/cast [nochanneling] Ruination",
            "/cast [nochanneling] Bilescourge Bombers",
            "/cast [nochanneling] Guillotine",
            "/cast [nochanneling] Implosion",
            "/cast [nochanneling] Demonbolt",
            "/cast [nochanneling] Soul Strike",
            "/cast [nochanneling] Doom",
            "/cast [nochanneling] Shadow Bolt",
            KeyRelease = {
                "/startattack",
            },
        },
    },
}

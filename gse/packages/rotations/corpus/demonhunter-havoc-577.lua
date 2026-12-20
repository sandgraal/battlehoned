-- Source: https://github.com/jordanellis8686-wq/GSE3-DemonHunter-Midnight
-- File: sequences_manifest.lua
-- In-file Author: Bussyblastr Bargain Bin
-- SpecID: 577 (Havoc Demon Hunter)
-- Game version: WoW Midnight 12.0.5.67451
-- Pulled: 2026-09-16. Verbatim, single sequence extracted (no bulk-mirror; ADR-0012).
-- Shared as a GSE RegisterAddon Lua table, not a !GSE3! wire string.

Sequences = Sequences or {}

Sequences["DemonHunter_Havoc_Leveling_Smart"] = {
    SpecID = 577,
    Author = "Bussyblastr Bargain Bin",
    Help = "Havoc DH Smart Leveling — DPS. Fully adaptive [known:] gating covers all talents and Midnight abilities. Optimized priority: CDs first, damage amps second, spenders third, builders fourth. Modifier keys: Shift=Metamorphosis, Ctrl=The Hunt, Alt=Darkness. Patch 12.0.5.",
    MacroVersions = {
        [1] = {
            StepFunction = "Priority",

            -- --------------------------------------------------------
            -- KEY PRESS — targeting, auto-attack, trinkets, CDs
            -- --------------------------------------------------------
            KeyPress = {
                "/targetenemy [noharm][dead]",
                "/startattack",
                "/use 13",
                "/use 14",
                -- Metamorphosis (Havoc): major DPS CD — Shift to use
                "/cast [mod:shift,@player][known:Metamorphosis] Metamorphosis",
                -- The Hunt: mobility+damage CD — Ctrl to use
                "/cast [mod:ctrl,@player][known:The Hunt] The Hunt",
                -- Darkness: defensive CD — Alt to use
                "/cast [mod:alt,@player][known:Darkness] Darkness",
                -- Consume Magic: interrupt
                "/cast [mod:alt,@target,harm][known:Consume Magic] Consume Magic",
            },

            -- --------------------------------------------------------
            -- PRE MACRO — maintain buffs, use Eye Beam on CD
            -- --------------------------------------------------------
            PreMacro = {
                "/cast [nochanneling][known:Immolation Aura] Immolation Aura",
                "/cast [nochanneling][known:Eye Beam] Eye Beam",
            },

            -- --------------------------------------------------------
            -- MAIN ROTATION — 23-step priority system
            -- --------------------------------------------------------
            Main = {
                -- 1. EYE BEAM — major 120s CD, highest damage ability
                "/cast [nochanneling][known:Eye Beam] Eye Beam",

                -- 2. ESSENCE BREAK — damage amplifier, use before spender burst
                "/cast [nochanneling][known:Essence Break] Essence Break",

                -- 3. THE HUNT — mobility + damage CD (talent)
                "/cast [nochanneling][known:The Hunt] The Hunt",

                -- 4. DEATH SWEEP — Metamorphosis-enhanced Blade Dance
                "/cast [nochanneling][known:Death Sweep] Death Sweep",

                -- 5. BLADE DANCE — high damage multi-hit (non-Meta)
                "/cast [nochanneling][known:Blade Dance] Blade Dance",

                -- 6. ANNIHILATION — Metamorphosis-enhanced Chaos Strike
                "/cast [nochanneling][known:Annihilation] Annihilation",

                -- 7. CHAOS STRIKE — primary fury spender (non-Meta)
                "/cast [nochanneling][known:Chaos Strike] Chaos Strike",

                -- 8. REAVER'S GLAIVE — Midnight: Aldrachi core ability
                "/cast [nochanneling][known:Reaver's Glaive] Reaver's Glaive",

                -- 9. ART OF THE GLAIVE — Midnight: Aldrachi combo builder
                "/cast [nochanneling][known:Art of the Glaive] Art of the Glaive",

                -- 10. GLAIVE FLURRY — Midnight: multi-target glaive
                "/cast [nochanneling][known:Glaive Flurry] Glaive Flurry",

                -- 11. RENDING STRIKE — Midnight: bleed + glaive combo
                "/cast [nochanneling][known:Rending Strike] Rending Strike",

                -- 12. REAVER'S MARK — Midnight: stacking debuff
                "/cast [nochanneling][known:Reaver's Mark] Reaver's Mark",

                -- 13. VOID METAMORPHOSIS — Midnight: alternate void meta form
                "/cast [nochanneling][known:Void Metamorphosis] Void Metamorphosis",

                -- 14. DEMONSURGE — Midnight: fel surge burst
                "/cast [nochanneling][known:Demonsurge] Demonsurge",

                -- 15. VOID RAY — Midnight: void-energy beam
                "/cast [nochanneling][known:Void Ray] Void Ray",

                -- 16. DARK MATTER — Midnight: shadow damage proc
                "/cast [nochanneling][known:Dark Matter] Dark Matter",

                -- 17. ERADICATE — Midnight: execute finisher
                "/cast [nochanneling][known:Eradicate] Eradicate",

                -- 18. DEVOURER'S BITE — Midnight: life drain finisher
                "/cast [nochanneling][known:Devourer's Bite] Devourer's Bite",

                -- 19. VOIDRUSH — Midnight: void gap-closer
                "/cast [nochanneling][known:Voidrush] Voidrush",

                -- 20. FELBLADE — fury gen + instant gap-closer (talent)
                "/cast [nochanneling][known:Felblade] Felblade",

                -- 21. FEL RUSH — mobility + damage; use as filler
                "/cast [nochanneling][known:Fel Rush] Fel Rush",

                -- 22. DEMON'S BITE — baseline fury generator (40 fury), filler
                "/cast [nochanneling][known:Demon's Bite] Demon's Bite",

                -- 23. THROW GLAIVE — ranged filler; useful on moving targets
                "/cast [nochanneling][known:Throw Glaive] Throw Glaive",
            },

            -- --------------------------------------------------------
            -- POST MACRO — re-attempt spender and generator each cycle
            -- --------------------------------------------------------
            PostMacro = {
                "/cast [nochanneling][known:Chaos Strike] Chaos Strike",
                "/cast [nochanneling][known:Demon's Bite] Demon's Bite",
            },

            -- --------------------------------------------------------
            -- KEY RELEASE
            -- --------------------------------------------------------
            KeyRelease = {
                "/startattack",
            },
        },
    },
}

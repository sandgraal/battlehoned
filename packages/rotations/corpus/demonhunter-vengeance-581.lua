-- Source: https://github.com/jordanellis8686-wq/GSE3-DemonHunter-Midnight
-- File: sequences_manifest.lua
-- In-file Author: Bussyblastr Bargain Bin
-- SpecID: 581 (Vengeance Demon Hunter)
-- Game version: WoW Midnight 12.0.5.67451
-- Pulled: 2026-09-16. Verbatim, single sequence extracted (no bulk-mirror; ADR-0012).
-- Shared as a GSE RegisterAddon Lua table, not a !GSE3! wire string.

Sequences = Sequences or {}

Sequences["DemonHunter_Vengeance_Leveling_Smart"] = {
    SpecID = 581,
    Author = "Bussyblastr Bargain Bin",
    Help = "Vengeance DH Smart Leveling — Tank. Fully adaptive [known:] gating covers all talents and Midnight abilities. Correct priority: survival first, sustain second, soul generation third. Modifier keys: Ctrl=Demon Spikes, Shift=Metamorphosis, Alt=Darkness. Patch 12.0.5.",
    MacroVersions = {
        [1] = {
            StepFunction = "Priority",

            -- --------------------------------------------------------
            -- KEY PRESS — fires on every button press before main step
            -- Used for: targeting, auto-attack, trinkets, off-GCD CDs
            -- --------------------------------------------------------
            KeyPress = {
                "/targetenemy [noharm][dead]",
                "/startattack",
                "/use 13",
                "/use 14",
                -- Demon Spikes: off-GCD defensive parry buff — Ctrl to use
                "/cast [mod:ctrl,@player][known:Demon Spikes] Demon Spikes",
                -- Metamorphosis (Vengeance): major tank CD — Shift to use
                "/cast [mod:shift,@player][known:Metamorphosis] Metamorphosis",
                -- Darkness: raid-wide absorb bubble — Alt to use
                "/cast [mod:alt,@player][known:Darkness] Darkness",
                -- Consume Magic: interrupt magic on target (always available)
                "/cast [mod:alt,@target,harm][known:Consume Magic] Consume Magic",
            },

            -- --------------------------------------------------------
            -- PRE MACRO — fires every click, before main rotation step
            -- Keep Immolation Aura up (soul gen + damage passive).
            -- Fiery Brand on cooldown (reduces damage taken 40%).
            -- --------------------------------------------------------
            PreMacro = {
                "/cast [nochanneling][known:Immolation Aura] Immolation Aura",
                "/cast [nochanneling][known:Fiery Brand] Fiery Brand",
            },

            -- --------------------------------------------------------
            -- MAIN ROTATION — Priority loop
            -- Each entry tried in order; first one that can fire, fires.
            -- [nochanneling] skips entry while a channel is active.
            -- [known:X] skips entry if player does not know the spell
            --   (handles talent-gating and level-gating automatically).
            -- --------------------------------------------------------
            Main = {
                -- 1. SOUL CLEAVE — primary heal, threat, and fury spender
                --    Always first: it is the core of Vengeance sustain.
                "/cast [nochanneling][known:Soul Cleave] Soul Cleave",

                -- 2. SPIRIT BOMB — consumes 4+ soul fragments for massive absorb
                --    Talent-gated; [known:] ensures it only fires when talented.
                "/cast [nochanneling][known:Spirit Bomb] Spirit Bomb",

                -- 3. FEL DEVASTATION — 2s channel: major heal + AoE damage burst
                --    Major CD; use on cooldown, high heal value.
                "/cast [nochanneling][known:Fel Devastation] Fel Devastation",

                -- 4. FRACTURE — 2 soul fragments, instant fury gen
                --    Talent-gated; replaces Shear when talented.
                "/cast [nochanneling][known:Fracture] Fracture",

                -- 5. BURN IT OUT — Midnight: bonus soul damage
                "/cast [nochanneling][known:Burn It Out] Burn It Out",

                -- 6. SOUL CARVER — burst soul fragments, AoE damage
                "/cast [nochanneling][known:Soul Carver] Soul Carver",

                -- 7. FELBLADE — fury + soul generation, instant gap-closer
                "/cast [nochanneling][known:Felblade] Felblade",

                -- 8. SIGIL OF FLAME — AoE threat + damage over time
                "/cast [nochanneling][known:Sigil of Flame] Sigil of Flame",

                -- 9. SOUL CLEANSE — Midnight: targeted cleanse + heal
                "/cast [nochanneling][known:Soul Cleanse] Soul Cleanse",

                -- 10. WINGS OF WRATH — Midnight: wing-burst defensive
                "/cast [nochanneling][known:Wings of Wrath] Wings of Wrath",

                -- 11. FINAL BREATH — Midnight: execute/finish
                "/cast [nochanneling][known:Final Breath] Final Breath",

                -- 12. REAPER'S TOLL — Midnight: stacking debuff + damage
                "/cast [nochanneling][known:Reaper's Toll] Reaper's Toll",

                -- 13. HUNGERING SLASH — Midnight: slash + soul-frag
                "/cast [nochanneling][known:Hungering Slash] Hungering Slash",

                -- 14. SOUL BARRIER — Midnight: absorb shield cooldown
                "/cast [nochanneling][known:Soul Barrier] Soul Barrier",

                -- 15. SHEAR — baseline soul fragment generator
                --    Fallback when Fracture is not talented.
                "/cast [nochanneling][known:Shear] Shear",

                -- 16. THROW GLAIVE — ranged filler, useful on moving targets
                "/cast [nochanneling][known:Throw Glaive] Throw Glaive",
            },

            -- --------------------------------------------------------
            -- POST MACRO — re-attempt core abilities each cycle
            -- Helps maintain priority when GCD timing allows.
            -- --------------------------------------------------------
            PostMacro = {
                "/cast [nochanneling][known:Soul Cleave] Soul Cleave",
                "/cast [nochanneling][known:Fracture] Fracture",
            },

            -- --------------------------------------------------------
            -- KEY RELEASE — fires on button release
            -- Used for: startattack confirmation, cleanup
            -- --------------------------------------------------------
            KeyRelease = {
                "/startattack",
            },
        },
    },
}

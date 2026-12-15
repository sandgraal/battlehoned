/**
 * Class, race and talent tree tokens with their English names, and their icons
 * on Blizzard's render host (the only art the site shows from the game, by
 * address, never stored). Class and race tokens are the client's
 * (`class_file`, the race file). The icon names were checked against the host
 * on 2026-12-14.
 */

import { RENDER_HOST } from "./blizzard";

export interface SpecName {
  token: string;
  name: string;
  icon: string;
}

export interface ClassName {
  token: string;
  name: string;
  /** The classic talent trees; empty for a class that came later. */
  specs: SpecName[];
}

export interface RaceName {
  token: string;
  name: string;
  id: number;
  /** The icon name without its `_male` or `_female`. */
  icon: string;
}

export const CLASSES: ClassName[] = [
  {
    token: "WARRIOR",
    name: "Warrior",
    specs: [
      { token: "arms", name: "Arms", icon: "ability_warrior_savageblow" },
      { token: "fury", name: "Fury", icon: "ability_warrior_innerrage" },
      { token: "protection", name: "Protection", icon: "ability_warrior_defensivestance" },
    ],
  },
  {
    token: "PALADIN",
    name: "Paladin",
    specs: [
      { token: "holy", name: "Holy", icon: "spell_holy_holybolt" },
      { token: "protection", name: "Protection", icon: "spell_holy_devotionaura" },
      { token: "retribution", name: "Retribution", icon: "spell_holy_auraoflight" },
    ],
  },
  {
    token: "HUNTER",
    name: "Hunter",
    specs: [
      { token: "beast-mastery", name: "Beast Mastery", icon: "ability_hunter_beasttaming" },
      { token: "marksmanship", name: "Marksmanship", icon: "ability_marksmanship" },
      { token: "survival", name: "Survival", icon: "ability_hunter_swiftstrike" },
    ],
  },
  {
    token: "ROGUE",
    name: "Rogue",
    specs: [
      { token: "assassination", name: "Assassination", icon: "ability_rogue_eviscerate" },
      { token: "combat", name: "Combat", icon: "ability_backstab" },
      { token: "subtlety", name: "Subtlety", icon: "ability_stealth" },
    ],
  },
  {
    token: "PRIEST",
    name: "Priest",
    specs: [
      { token: "discipline", name: "Discipline", icon: "spell_holy_wordfortitude" },
      { token: "holy", name: "Holy", icon: "spell_holy_guardianspirit" },
      { token: "shadow", name: "Shadow", icon: "spell_shadow_shadowwordpain" },
    ],
  },
  {
    token: "DEATHKNIGHT",
    name: "Death Knight",
    specs: [],
  },
  {
    token: "SHAMAN",
    name: "Shaman",
    specs: [
      { token: "elemental", name: "Elemental", icon: "spell_nature_lightning" },
      { token: "enhancement", name: "Enhancement", icon: "spell_nature_lightningshield" },
      { token: "restoration", name: "Restoration", icon: "spell_nature_magicimmunity" },
    ],
  },
  {
    token: "MAGE",
    name: "Mage",
    specs: [
      { token: "arcane", name: "Arcane", icon: "spell_holy_magicalsentry" },
      { token: "fire", name: "Fire", icon: "spell_fire_firebolt02" },
      { token: "frost", name: "Frost", icon: "spell_frost_frostbolt02" },
    ],
  },
  {
    token: "WARLOCK",
    name: "Warlock",
    specs: [
      { token: "affliction", name: "Affliction", icon: "spell_shadow_deathcoil" },
      { token: "demonology", name: "Demonology", icon: "spell_shadow_metamorphosis" },
      { token: "destruction", name: "Destruction", icon: "spell_shadow_rainoffire" },
    ],
  },
  {
    token: "MONK",
    name: "Monk",
    specs: [],
  },
  {
    token: "DRUID",
    name: "Druid",
    specs: [
      { token: "balance", name: "Balance", icon: "spell_nature_starfall" },
      { token: "feral-combat", name: "Feral Combat", icon: "ability_racial_bearform" },
      { token: "restoration", name: "Restoration", icon: "spell_nature_healingtouch" },
    ],
  },
  {
    token: "DEMONHUNTER",
    name: "Demon Hunter",
    specs: [],
  },
  {
    token: "EVOKER",
    name: "Evoker",
    specs: [],
  },
];

export const RACES: RaceName[] = [
  { token: "Human", name: "Human", id: 1, icon: "achievement_character_human" },
  { token: "Orc", name: "Orc", id: 2, icon: "achievement_character_orc" },
  { token: "Dwarf", name: "Dwarf", id: 3, icon: "achievement_character_dwarf" },
  { token: "NightElf", name: "Night Elf", id: 4, icon: "achievement_character_nightelf" },
  { token: "Scourge", name: "Undead", id: 5, icon: "achievement_character_undead" },
  { token: "Tauren", name: "Tauren", id: 6, icon: "achievement_character_tauren" },
  { token: "Gnome", name: "Gnome", id: 7, icon: "achievement_character_gnome" },
  { token: "Troll", name: "Troll", id: 8, icon: "achievement_character_troll" },
  { token: "Goblin", name: "Goblin", id: 9, icon: "race_goblin" },
  { token: "BloodElf", name: "Blood Elf", id: 10, icon: "achievement_character_bloodelf" },
  { token: "Draenei", name: "Draenei", id: 11, icon: "achievement_character_draenei" },
  { token: "Worgen", name: "Worgen", id: 22, icon: "race_worgen" },
];

export function classByToken(token: string | null | undefined): ClassName | null {
  const want = token?.replace(/[\s_]/g, "").toUpperCase();
  return CLASSES.find((c) => c.token === want) ?? null;
}

/** By the client's race file ("Scourge"), its English name ("Undead") or its id. */
export function raceByToken(token: string | number | null | undefined): RaceName | null {
  if (typeof token === "number") return RACES.find((r) => r.id === token) ?? null;
  const want = token?.replace(/[\s_]/g, "").toLowerCase();
  return RACES.find((r) => r.token.toLowerCase() === want || r.name.replace(" ", "").toLowerCase() === want) ?? null;
}

/**
 * An icon's address on Blizzard's render host, or null for a name or region
 * that is not one. The content security policy allows the host for images.
 */
export function iconUrl(icon: string, region = "us"): string | null {
  if (!/^[a-z0-9_]{1,80}$/.test(icon) || !/^(us|eu|kr|tw)$/.test(region)) return null;
  return `https://${RENDER_HOST}/${region}/icons/56/${icon}.jpg`;
}

export function classIconUrl(token: string | null | undefined, region?: string): string | null {
  const found = classByToken(token);
  return found ? iconUrl(`classicon_${found.token.toLowerCase()}`, region) : null;
}

/** `sex` as the record holds it: 0 male, 1 female. */
export function raceIconUrl(token: string | number | null | undefined, sex: number, region?: string): string | null {
  const found = raceByToken(token);
  return found ? iconUrl(`${found.icon}_${sex === 1 ? "female" : "male"}`, region) : null;
}

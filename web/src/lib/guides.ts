/**
 * Outbound links to outside guides (M28-12): links only; nothing is fetched,
 * copied or shown from them. A battleground or class not listed gets no link.
 */

import { classByToken } from "./gamenames";

export interface Guide {
  label: string;
  href: string;
}

const BATTLEGROUNDS = ["Warsong Gulch", "Arathi Basin", "Alterac Valley"];

function guidesFor(name: string): Guide[] {
  return [
    { label: `Warcraft Wiki: ${name}`, href: `https://warcraft.wiki.gg/wiki/${encodeURIComponent(name.replace(/ /g, "_"))}` },
    { label: `Wowhead: search for ${name}`, href: `https://www.wowhead.com/forever/search?q=${encodeURIComponent(name)}` },
  ];
}

export function mapGuides(map: string): Guide[] {
  return BATTLEGROUNDS.includes(map) ? guidesFor(map) : [];
}

export function classGuides(token: string): Guide[] {
  const known = classByToken(token);
  return known ? guidesFor(known.name) : [];
}

/**
 * The site's own drawing for a talent: a small SVG sigil picked from words in
 * the talent's name, with a rune from the name's letters when no word
 * matches. It is decoration, not the game's icon and not a claim about what
 * the talent does.
 */

/** Motif paths on a 24×24 grid, drawn as strokes. */
const MOTIFS: { id: string; words: RegExp; d: string }[] = [
  { id: "flame", words: /fire|flame|burn|incinerat|immolat|ember|scorch|molten|conflag/i, d: "M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 0 2 1 3 2 3 1-2 0-5 1-8Z" },
  { id: "skull", words: /death|curse|bane|doom|soul|demon|shadow|dark|fel|torment/i, d: "M12 3a8 8 0 0 0-5 14v3h10v-3a8 8 0 0 0-5-14ZM9 11a1.4 1.4 0 1 0 .01 0M15 11a1.4 1.4 0 1 0 .01 0M10 20v-2M14 20v-2" },
  { id: "drop", words: /blood|drain|life|siphon|leech|vampir|poison|venom|water|tide/i, d: "M12 3c3 5 6 8 6 11a6 6 0 0 1-12 0c0-3 3-6 6-11Z" },
  { id: "shield", words: /shield|guard|ward|armor|armour|protect|defen|tough|stamina|bulwark|resolve|barrier/i, d: "M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6Z" },
  { id: "bolt", words: /bolt|lightning|storm|shock|thunder|surge|swift|speed|haste|quick/i, d: "M13 2 5 14h6l-1 8 8-12h-6Z" },
  { id: "cross", words: /heal|holy|mend|renew|restor|light|bless|grace|divine/i, d: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" },
  { id: "leaf", words: /nature|wild|growth|bloom|thorn|feral|beast|pet|summon/i, d: "M5 19c0-9 6-15 15-15 0 9-6 15-15 15ZM5 19l9-9" },
  { id: "blade", words: /strike|blade|sword|slash|cleave|weapon|stab|ambush|cut|axe|mace|combat|mastery/i, d: "M4 20l4-1 11-11V4h-4L4 15ZM6 14l4 4" },
  { id: "eye", words: /focus|insight|sight|aim|precision|accuracy|reach|range|vision/i, d: "M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6ZM12 9.5a2.5 2.5 0 1 0 .01 0" },
  { id: "moon", words: /frost|ice|cold|freez|chill|moon|arcane|mana|mind/i, d: "M12 2v20M3 7l18 10M21 7 3 17" },
];

function hash(name: string): number {
  let h = 2166136261;
  for (let i = 0; i < name.length; i += 1) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A rune of three strokes from the name, for a name with no motif word. */
function rune(name: string): string {
  const h = hash(name);
  const at = (n: number) => 4 + ((h >>> n) % 17);
  return `M12 3v18M12 ${at(0)}L${at(4)} ${at(8)}M12 ${at(12)}L${at(16)} ${at(20)}`;
}

export function motifOf(name: string): string {
  return MOTIFS.find((m) => m.words.test(name))?.id ?? "rune";
}

export function TalentGlyph({ name }: { name: string }) {
  const motif = MOTIFS.find((m) => m.words.test(name));
  return (
    <svg className={`talent-glyph glyph-${motifOf(name)}`} viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false">
      <path d={motif?.d ?? rune(name)} />
    </svg>
  );
}

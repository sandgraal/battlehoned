/**
 * World of Warcraft class colours.
 *
 * `brand` is the colour Blizzard uses and players recognise. Several of them
 * fail WCAG AA as text on our dark surfaces — Shaman blue, Death Knight red
 * and Demon Hunter purple most badly — so each class also carries `onDark`, a
 * variant of the same hue lifted until it passes 4.5:1 against every
 * background token.
 *
 * **Use `onDark` wherever the colour carries meaning** — text, a badge, a
 * legend. `brand` is decorative only: a stripe or a swatch shown beside the
 * class name, never the sole way to tell one class from another. Death Knight
 * red is 2.8:1 on the raised surface and stays that way; we do not repaint
 * Blizzard's palette, we add a readable variant next to it.
 *
 * `tests/contrast.test.ts` proves the `onDark` claim. Nothing else in the
 * repository may hard-code a class hex.
 *
 * Class ids are GSE's, 1–13, and match `@gse/wow-data`.
 */

export interface ClassColor {
  classId: number;
  /** Blizzard's colour. Recognisable; not always readable as text. */
  brand: string;
  /** Same hue, lifted to WCAG AA (>= 4.5:1) on every background token. */
  onDark: string;
}

export const CLASS_COLORS: Readonly<Record<number, ClassColor>> = Object.freeze({
  1: { classId: 1, brand: "#C69B6D", onDark: "#C69B6D" }, // Warrior
  2: { classId: 2, brand: "#F48CBA", onDark: "#F48CBA" }, // Paladin
  3: { classId: 3, brand: "#AAD372", onDark: "#AAD372" }, // Hunter
  4: { classId: 4, brand: "#FFF468", onDark: "#FFF468" }, // Rogue
  5: { classId: 5, brand: "#FFFFFF", onDark: "#FFFFFF" }, // Priest
  6: { classId: 6, brand: "#C41E3A", onDark: "#E65D74" }, // Death Knight — brand is 2.8:1
  7: { classId: 7, brand: "#0070DD", onDark: "#168CFF" }, // Shaman — brand is 3.4:1
  8: { classId: 8, brand: "#3FC7EB", onDark: "#3FC7EB" }, // Mage
  9: { classId: 9, brand: "#8788EE", onDark: "#8788EE" }, // Warlock
  10: { classId: 10, brand: "#00FF98", onDark: "#00FF98" }, // Monk
  11: { classId: 11, brand: "#FF7C0A", onDark: "#FF7C0A" }, // Druid
  12: { classId: 12, brand: "#A330C9", onDark: "#BE68DB" }, // Demon Hunter — brand is 3.0:1
  13: { classId: 13, brand: "#33937F", onDark: "#369B86" }, // Evoker — brand is 4.4:1
});

/** The readable colour for a class id, falling back to the body text token. */
export function classTextColor(classId: number, fallback: string): string {
  return CLASS_COLORS[classId]?.onDark ?? fallback;
}

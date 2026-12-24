/**
 * Talent points in words (M31-15). `held` is all the character had at its last
 * save, spent and unspent; `most` is the tree's own maximum, which a character
 * reaches only at the top level, so what is left of it is never "not spent".
 */

const topWords = (most: number | null): string => (most === null ? "" : `; the most at the top level is ${most}`);

export function pointsWords(spent: number, held: number | null, most: number | null): string {
  if (held === null || held < spent) return `${spent} point${spent === 1 ? "" : "s"} spent${topWords(most)}`;
  if (held === spent) return `All ${held} point${held === 1 ? "" : "s"} you have are spent${topWords(most)}`;
  return `${held - spent} of your ${held} points are free${topWords(most)}`;
}

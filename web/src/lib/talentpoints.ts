/**
 * Talent points in words (M31-15). `held` is all the character had at its last
 * save, spent and unspent; `most` is the tree's own maximum, which a character
 * reaches only at the top level, so what is left of it is never "not spent".
 */

const topWords = (most: number | null): string => (most === null ? "" : `; the most at the top level is ${most}`);

export function pointsWords(spent: number, held: number | null, most: number | null): string {
  const top = topWords(most);
  if (held === null || held < spent) return `${spent} point${spent === 1 ? "" : "s"} spent${top}`;
  if (held === 0) return `No talent points yet${top}`;
  if (held === spent) {
    return held === 1 ? `Your 1 talent point is spent${top}` : `All ${held} points you have are spent${top}`;
  }
  if (held === 1) return `Your 1 talent point is free${top}`;
  const free = held - spent;
  return `${free} of your ${held} points ${free === 1 ? "is" : "are"} free${top}`;
}

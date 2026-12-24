/**
 * Profession names by skill line id (M31-15), for a report sent without them.
 * The ids and names are the game's `SkillLine` table as recorded in
 * `lab/core/tests/fixtures/wago/SkillLine.1.60.1.70058.subset.csv`;
 * `tests/unit/skillLines.test.ts` holds this table equal to that record. A
 * line the record does not hold reads "A profession".
 */

import { visible } from "./safetext";

export const SKILL_LINES: Readonly<Record<number, string>> = {
  129: "First Aid",
  182: "Herbalism",
  185: "Cooking",
  197: "Tailoring",
  393: "Skinning",
};

/** The report's name, else the recorded one, else "A profession". */
export function professionName(name: string | null, line: number | null): string {
  if (name !== null && name !== "") return visible(name);
  return (line !== null ? SKILL_LINES[line] : undefined) ?? "A profession";
}

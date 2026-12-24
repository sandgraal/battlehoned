import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TwinkNotes } from "@/components/character/Gear";
import type { TwinkView } from "@/lib/character";

// M31-02: the report's notes say "bracket"; the page says "level group", so
// that a group is never read as one level. The sentences are twink.py's own.
const SAID: [string, string][] = [
  [
    "2 items were left out because the item level is more than 5 above the bracket's top level.",
    "2 items were left out because the item level is more than 5 above the level group&#x27;s top level.",
  ],
  ["The weights, the brackets and each class's gear types can be edited.", "The weights, the level groups and each class&#x27;s gear types can be edited."],
  ["The same weight is off between brackets.", "The same weight is off between level groups."],
  ["A plate class is left out of a lower bracket.", "A plate class is left out of a lower level group."],
  ["The record has no level, so the first bracket is shown.", "The record has no level, so the first level group is shown."],
  [
    "This character is level 45; a bracket's battlegrounds take characters up to its top level only.",
    "This character is level 45; a level group&#x27;s battlegrounds take characters up to its top level only.",
  ],
];

describe("the score notes", () => {
  it.each(SAID)("says %s with level groups", (note, shown) => {
    const html = renderToStaticMarkup(<TwinkNotes view={{ notes: [note] } as unknown as TwinkView} />);
    expect(html).toContain(`<li>${shown}</li>`);
  });
});

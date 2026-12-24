import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import twinkRow from "../../fixtures/character/level-30/char-twink.json";
import { BracketChoice } from "@/components/character/Gear";
import { twinkView } from "@/lib/character";
import type { CharTwinkReport } from "@/generated/reports";

// The bracket picker (M26-31): a bracket the site's own lists have is on the
// gear; one they lack (a class or race with no lists, or a list file that
// could not be read) is still a command for the player's computer.

const view = twinkView((twinkRow as unknown as { body: CharTwinkReport }).body);
const noop = () => undefined;

function html(picked: number, onGear: boolean): string {
  return renderToStaticMarkup(
    <BracketChoice view={view} picked={picked} pick={noop} onGear={onGear} character="Rizzen/Sandgraal" />,
  );
}

describe("the bracket picker", () => {
  it("offers every bracket of the report", () => {
    const m = html(39, true);
    for (const b of [19, 29, 39, 49, 59]) expect(m).toContain(`<span>${b}</span>`);
  });

  it.each([49, 59])("shows no command for bracket %i when the site's lists have it", (b) => {
    const m = html(b, true);
    expect(m).toContain('data-testid="bracket-from-table"');
    expect(m).not.toContain('data-testid="bracket-command"');
  });

  it("shows the local command for a bracket the site's lists lack", () => {
    const m = html(49, false);
    expect(m).toContain('data-testid="bracket-command"');
    expect(m).toContain("--bracket");
    // The command waits in a closed block of its own.
    expect(m).toContain("<summary>In a terminal</summary>");
    expect(m.indexOf("--bracket")).toBeGreaterThan(m.indexOf("In a terminal"));
    expect(m).not.toContain('data-testid="bracket-from-table"');
  });
});

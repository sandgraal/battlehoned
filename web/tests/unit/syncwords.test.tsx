import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotSynced } from "@/components/character/ReportPanel";
import { OpponentBook } from "@/components/opponents/OpponentBook";
import { PracticeNotSynced } from "@/components/practice/Views";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { characterArg, needsTables, scopeWords, sendWords } from "@/lib/syncwords";

/** The text of a rendered node, tags dropped. */
function text(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

describe("syncwords", () => {
  it("builds the scopes command for each scope, with the character or NAME", () => {
    expect(scopeWords("reports", "Sandgraal-Rizzen")).toEqual([
      "uv", "run", "wowlab", "sync", "scopes", "--character", "Sandgraal-Rizzen", "--on", "reports",
    ]);
    expect(scopeWords("matches", null).slice(-4)).toEqual(["--character", "NAME", "--on", "matches"]);
    expect(scopeWords("gear_talents", "  ").at(-1)).toBe("gear_talents");
    expect(sendWords()).toEqual(["uv", "run", "wowlab", "sync", "--show"]);
    expect(needsTables("char twink")).toBe(true);
    expect(needsTables("char gear")).toBe(false);
    expect(characterArg(undefined)).toBe("NAME");
  });
});

describe("SyncSteps", () => {
  it("names the scope, gives both commands and says the first send asks", () => {
    for (const [scope, phrase] of [
      ["reports", "uv run wowlab sync scopes --character NAME --on reports"],
      ["matches", "uv run wowlab sync scopes --character NAME --on matches"],
      ["gear_talents", "uv run wowlab sync scopes --character NAME --on gear_talents"],
    ] as const) {
      const html = renderToStaticMarkup(<SyncSteps scope={scope} />);
      const t = text(html);
      expect(t).toContain(`the ${scope} scope`);
      expect(html).toContain(phrase);
      expect(html).toContain(">uv run wowlab sync --show<");
      expect(html).not.toContain("char twink");
      expect(t).toContain("asks for a yes");
    }
  });
});

describe("pages' empty states", () => {
  it("character panel: reports scope, with the character's folder", () => {
    const t = renderToStaticMarkup(<NotSynced kind="char gear" unreadable={false} character="Sandgraal-Rizzen" />);
    expect(text(t)).toContain("Not synced yet.");
    expect(t).toContain("--on reports");
    expect(t).toContain("Sandgraal-Rizzen");
    expect(t).not.toContain("NAME");
  });

  it("a table-built report adds the one download before the send; others do not", () => {
    const twink = renderToStaticMarkup(<NotSynced kind="char twink" unreadable={false} character="A-B" />);
    expect(twink).toContain("uv run wowlab char twink --character A-B");
    expect(twink.indexOf("char twink")).toBeLessThan(twink.indexOf("sync --show"));
    expect(twink).not.toContain("names fetch");
    expect(text(twink)).toContain("no personal data is sent");
    expect(renderToStaticMarkup(<NotSynced kind="char gear" unreadable={false} />)).not.toContain("char twink");
  });

  it("a qualified Realm/Character value is passed through whole, quoted safely", () => {
    const t = renderToStaticMarkup(<NotSynced kind="char gear" unreadable={false} character="91/Sandgraal-Rizzen" />);
    expect(t).toContain("--character 91/Sandgraal-Rizzen --on reports");
    expect(t).not.toContain("NAME");
    const odd = renderToStaticMarkup(<NotSynced kind="char gear" unreadable={false} character={"1/Bad\nName"} />);
    expect(odd).not.toContain("--character 1/Bad\nName");
  });

  it("practice panel: reports scope", () => {
    const t = renderToStaticMarkup(<PracticeNotSynced kind="doctor" unreadable={false} />);
    expect(text(t)).toContain("Not synced yet.");
    expect(t).toContain("--on reports");
  });

  it("opponents list: matches scope", () => {
    const t = renderToStaticMarkup(
      <OpponentBook
        book={{ entries: [], byClass: [], byPlace: [], matches: 0 }}
        pvp={null}
        synced_at={null}
        unreadable={false}
        more={false}
      />,
    );
    expect(t).toContain("--on matches");
    expect(t).toContain("--on reports");
  });

  it("a read-only report that is not a synced one shows no steps; an unreadable one neither", () => {
    expect(renderToStaticMarkup(<EmptyReport words={["wowlab", "x"]} label="x" scope={null} />)).not.toContain("--on");
    expect(renderToStaticMarkup(<EmptyReport words={["wowlab", "x"]} label="x" unreadable />)).not.toContain("--on");
  });
});

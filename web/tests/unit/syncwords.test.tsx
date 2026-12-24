import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { NotSynced } from "@/components/character/ReportPanel";
import { OpponentBook } from "@/components/opponents/OpponentBook";
import { PracticeNotSynced } from "@/components/practice/Views";
import { ComputerProvider } from "@/components/ui/ComputerContext";
import { EmptyReport } from "@/components/ui/EmptyReport";
import { SyncSteps } from "@/components/ui/SyncSteps";
import { SyncedAt } from "@/components/ui/SyncedAt";
import { FIX_FIRST } from "@/lib/advice";
import { LISTS_HOW } from "@/lib/plans";
import { PAGE_KINDS } from "@/lib/reports";
import { PRACTICE_KINDS } from "@/lib/practice-reports";
import { NOT_SENT_YET, UNREADABLE, characterArg, needsTables, notSent, scopeWords, sendWords, whatOf, type Computer } from "@/lib/syncwords";

/** The text of a rendered node, tags dropped. */
function text(html: string): string {
  return html.replace(/<[^>]*>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

describe("syncwords", () => {
  it("builds the scopes command for each scope, with the character or NAME", () => {
    expect(scopeWords("reports", "Sandgraal-Rizzen")).toEqual([
      "battlehoned", "sync", "scopes", "--character", "Sandgraal-Rizzen", "--on", "reports",
    ]);
    expect(scopeWords("matches", null).slice(-4)).toEqual(["--character", "NAME", "--on", "matches"]);
    expect(scopeWords("gear_talents", "  ").at(-1)).toBe("gear_talents");
    expect(sendWords()).toEqual(["battlehoned", "sync", "--show"]);
    expect(needsTables("char twink")).toBe(true);
    expect(needsTables("char gear")).toBe(false);
    expect(characterArg(undefined)).toBe("NAME");
  });
});

describe("one wording per meaning (M31-24)", () => {
  it("holds the words", () => {
    expect(UNREADABLE).toBe("Update Battlehoned on your computer, and it shows again after the next send.");
    expect(NOT_SENT_YET).toBe("Not sent yet");
    expect(text(renderToStaticMarkup(<SyncedAt at={null} />)).trim()).toBe(NOT_SENT_YET);
    expect(FIX_FIRST).toBe("Fix first");
    expect(LISTS_HOW).toBe(
      "reload in a minute. If nothing has changed, close the game and choose Sync now in the app's tray menu; otherwise the app sends your reports after you next play and close the game, or when it starts again.",
    );
  });
});

/** What a player reads before opening anything: the terminal blocks taken out. */
function shown(html: string): string {
  return text(html.replace(/<details[^>]*>[\s\S]*?<\/details>/g, " "));
}

const PROJECT_WORDS = /\bscope|gear_talents|--|battlehoned [a-z]|lab-addon|game tables/;

/** A node as a page renders it, with what the site knows of the computer. */
function on(computer: Computer, node: ReactNode): string {
  return renderToStaticMarkup(<ComputerProvider computer={computer}>{node}</ComputerProvider>);
}

describe("SyncSteps", () => {
  it("shows one sentence and one button, and keeps both commands closed", () => {
    for (const scope of ["reports", "matches", "gear_talents"] as const) {
      const html = on("none", <SyncSteps scope={scope} what="it" />);
      expect(shown(html).trim().replace(/&quot;/g, '"')).toBe(`${notSent("it", scope, "none")} Set up your computer`);
      expect(html).toContain(`battlehoned sync scopes --character NAME --on ${scope}`);
      expect(html).toContain(">battlehoned sync --show<");
      expect(html.match(/<summary>In a terminal<\/summary>/g)).toHaveLength(1);
      expect(html).not.toContain("<details open");
      expect(html.match(/data-testid="shell-switch"/g)).toHaveLength(1);
      expect(text(html)).toContain("asks for a yes");
    }
  });

  it("every kind a panel shows has a name a player knows, and no sentence says there is none", () => {
    for (const kind of [...PAGE_KINDS, ...PRACTICE_KINDS]) {
      expect(whatOf(kind), kind).not.toBe("this");
      for (const computer of ["none", "sends", "unknown"] as const) {
        expect(notSent(whatOf(kind), "reports", computer)).toMatch(/^Your computer has not sent .* yet[.:,]/);
        expect(notSent(whatOf(kind), "reports", computer)).not.toMatch(PROJECT_WORDS);
      }
    }
  });
});

describe("a player whose computer already sends", () => {
  it("is told to play with the addon on, with a quiet link to install it, where the report needs it", () => {
    for (const kind of ["char gear", "talents char", "char spells"] as const) {
      const html = on("sends", <NotSynced kind={kind} unreadable={false} />);
      expect(shown(html)).toContain("that happens after you next play with the Battlehoned addon on, log out and close the game, if this character is one you chose to send. No addon yet? Install it");
      expect(html).not.toContain('class="button');
      expect(html).toContain('href="/characters#lab-addon"');
      expect(html).not.toContain('data-testid="setup-button"');
    }
  });

  it("is told the condition and offered no button elsewhere", () => {
    const html = on("sends", <NotSynced kind="binds list" unreadable={false} />);
    expect(shown(html).trim()).toBe(
      "Your computer has not sent this character&#x27;s keys yet: that happens after you next play, log out and close the game, if this character is one you chose to send.".replace("&#x27;", "'"),
    );
    expect(html).not.toContain('class="button');
    expect(notSent("a match", "matches", "sends")).toContain("while you play with the app running, if you chose to send it");
  });

  it("never gets the setup button for the crew book, which setup does not turn on", () => {
    const html = on("sends", <SyncSteps scope="crew" what="the crew book" />);
    expect(shown(html)).toContain("setting up does not turn the crew book on");
    expect(html).not.toContain('data-testid="setup-button"');
  });

  it("is promised nothing when the state cannot be told", () => {
    for (const html of [
      renderToStaticMarkup(<NotSynced kind="char gear" unreadable={false} />),
      on("unknown", <SyncSteps scope="matches" what="a match" />),
    ]) {
      expect(shown(html)).toMatch(/yet\. Set up your computer/);
    }
  });
});

describe("pages' empty states", () => {
  it("character panel: reports scope, with the character's folder", () => {
    const t = on("none", <NotSynced kind="char gear" unreadable={false} character="Sandgraal-Rizzen" />);
    expect(shown(t)).toContain("Your computer has not sent this character's gear yet");
    expect(shown(t)).not.toMatch(PROJECT_WORDS);
    expect(t).toContain("--on reports");
    expect(t).toContain("battlehoned addon install lab");
    expect(t).toContain("Sandgraal-Rizzen");
    expect(t).not.toContain("NAME");
  });

  it("a table-built report adds the one download before the send; others do not", () => {
    const twink = renderToStaticMarkup(<NotSynced kind="char twink" unreadable={false} character="A-B" />);
    expect(twink).toContain("battlehoned char upgrades --character A-B");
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
    const t = on("none", <PracticeNotSynced kind="doctor" unreadable={false} />);
    expect(shown(t)).toContain("has not sent the setup check yet");
    expect(shown(t)).not.toMatch(PROJECT_WORDS);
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

  it("the report's own command and the scope share one closed block", () => {
    const html = renderToStaticMarkup(<EmptyReport words={["battlehoned", "char", "binds"]} label="Keys" />);
    expect(html.match(/<summary>In a terminal<\/summary>/g)).toHaveLength(1);
    expect(html.indexOf(">battlehoned char binds<")).toBeLessThan(html.indexOf("sync scopes"));
    expect(shown(html)).not.toMatch(PROJECT_WORDS);
    expect(html).not.toContain("addon install");
  });

  it("an unreadable one shows no command in the open", () => {
    for (const html of [
      renderToStaticMarkup(<NotSynced kind="char gear" unreadable />),
      renderToStaticMarkup(<PracticeNotSynced kind="doctor" unreadable />),
      renderToStaticMarkup(<EmptyReport words={["battlehoned", "char", "gear"]} label="x" unreadable />),
    ]) {
      expect(shown(html)).toContain("This could not be read. Update Battlehoned");
      expect(shown(html)).not.toMatch(PROJECT_WORDS);
    }
  });

  it("a read-only report that is not a synced one shows no steps; an unreadable one neither", () => {
    expect(renderToStaticMarkup(<EmptyReport words={["battlehoned", "x"]} label="x" scope={null} />)).not.toContain("--on");
    expect(renderToStaticMarkup(<EmptyReport words={["battlehoned", "x"]} label="x" unreadable />)).not.toContain("--on");
  });
});

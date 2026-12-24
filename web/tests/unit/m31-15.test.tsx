/** M31-15: unknown is not zero, and no raw values. Inputs are constructed; they hold no player's data. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { backupLabel, changeWords } from "@/components/backups/changeNames";
import { Today } from "@/components/character/Panels";
import { Talents } from "@/components/character/Talents";
import { DEFAULT_FOLDER, TOO_LARGE_WORDS } from "@/components/explorer/Explorer";
import { Answer } from "@/components/explorer/Answer";
import { MatchCard } from "@/components/matches/shared";
import { SyncedAt } from "@/components/ui/SyncedAt";
import { logCasts, tooShortToTell } from "@/lib/advice";
import { OTHER_SIDE_NOTE, talentsView, type TodayView } from "@/lib/character";
import { explainAnswer } from "@/lib/explainanswer";
import { treeRows } from "@/lib/exploretree";
import type { BindsCoachReport, TalentsCharReport } from "@/lib/reports";
import { professionName, SKILL_LINES } from "@/lib/skillLines";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("talents read without the talent tables (finding 9)", () => {
  // Constructed: the shape of a report built with no tables, its points a false zero.
  const report = {
    plan: { spent: 0, pool: null, nodes: [] },
    tree: null,
    loadout: "CONSTRUCTEDLOADOUT",
    tables_missing: ["TraitTree", "TraitNode"],
  } as unknown as TalentsCharReport;
  const view = talentsView(report);

  it("reads as unknown, not zero", () => {
    expect(view.spent).toBeNull();
  });

  it("names the one fix, with table names only inside a closed block", () => {
    const html = renderToStaticMarkup(<Talents view={view} fetchWords={["battlehoned", "talents", "char", "--fetch"]} />);
    expect(html).toContain("Points spent: unknown");
    expect(html).not.toContain("points spent</p>");
    expect(html).toContain("In a terminal");
    const open = html.replace(/<details[\s\S]*?<\/details>/g, "");
    expect(open).not.toContain("TraitTree");
    expect(open).not.toContain("--fetch");
  });
});

describe("bound but not used (finding 10)", () => {
  const coach = (mine: number, withheld = false) =>
    ({
      never_cast_withheld: withheld,
      log: { warning: null, counts: { mine, spells: [{ spell_name: "Smite", casts: mine }] } },
    }) as unknown as BindsCoachReport;
  const short = (c: BindsCoachReport) => tooShortToTell(c, logCasts(c) ?? new Map<string, number>());

  it("keeps the coach's minimum of 200 casts", () => {
    expect(short(coach(2))).toBe(2);
    expect(short(coach(199))).toBe(199);
    expect(short(coach(200))).toBeNull();
    expect(short(coach(400, true))).toBe(400);
  });
});

describe("professions by name (finding 11)", () => {
  it("holds only the names of the recorded SkillLine table", () => {
    const csv = readFileSync(
      join(__dirname, "../../../lab/core/tests/fixtures/wago/SkillLine.1.60.1.70058.subset.csv"),
      "utf8",
    ).split("\n");
    const header = (csv[0] ?? "").split(",");
    const idAt = header.indexOf("ID");
    const recorded: Record<number, string> = {};
    for (const line of csv.slice(1).filter(Boolean)) {
      const cells = line.match(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "")) ?? [];
      recorded[Number(cells[idAt])] = cells[0] ?? "";
    }
    expect(SKILL_LINES).toEqual(recorded);
  });

  it("never shows a skill line number", () => {
    expect(professionName(null, 197)).toBe("Tailoring");
    expect(professionName("Couture", 197)).toBe("Couture");
    expect(professionName(null, 9999)).toBe("A profession");
    expect(professionName(null, null)).toBe("A profession");
  });
});

describe("automatic backups (finding 12)", () => {
  it("names the change a known label came before", () => {
    expect(backupLabel("guard pre-write: move to the new name")).toBe("Before: moving your files to the app's new name");
    expect(backupLabel("guard pre-write: addon install lab (## Interface: 16001)")).toBe("Before: installing the lab-addon");
    expect(backupLabel("guard pre-write: sync apply --proposal Constructed-Name")).toBe("Before: a change to your keys or macros");
  });

  it("says nothing raw for one it does not know, and leaves a player's own label", () => {
    expect(backupLabel("guard pre-write: something new")).toBe("Automatic backup before a change");
    expect(backupLabel("before the raid")).toBe("before the raid");
    expect(changeWords("something new")).toBeNull();
  });
});

describe("a match with no level group (finding 13)", () => {
  it("says nothing about it", () => {
    const match = {
      match_id: "constructed",
      map: "Warsong Gulch",
      result: "win",
      status: "final",
      bracket: "",
      duration_s: 600,
      started_at: "2026-12-20T10:00:00Z",
      player: { class: null },
      stats: { killing_blows: 1, deaths: 1, damage: 1, healing: 1 },
    } as unknown as Parameters<typeof MatchCard>[0]["match"];
    const html = renderToStaticMarkup(<MatchCard characterId="x" match={match} />);
    expect(html).not.toMatch(/unknown|bracket/i);
    expect(text(html)).not.toContain("· ·");
  });
});

describe("sentences about setup (finding 14)", () => {
  it("does not tell a set-up player to set the app up", () => {
    expect(OTHER_SIDE_NOTE).not.toMatch(/set up/);
  });

  it("says an empty note plainly", () => {
    const view = { savedAt: null, note: null, professions: [], professionsAbsent: null, bags: null, bagsAbsent: null, absent: [] };
    const html = renderToStaticMarkup(<Today view={view as unknown as TodayView} />);
    expect(html).toContain("No note yet.");
    expect(html).not.toContain("local tool");
  });
});

describe("the age line (finding 15)", () => {
  it("says when the data last changed, not that it was last synced then", () => {
    const html = text(renderToStaticMarkup(<SyncedAt at="2026-12-23T15:55:00Z" />));
    expect(html).toContain("Last changed");
    expect(html).not.toContain("Synced");
  });
});

describe("the Explorer's answer (finding 16)", () => {
  // Constructed, in the shape of `explain --json`.
  const result = {
    query: "WTF/Config.wtf",
    result: { status: "classified", path: "WTF/Config.wtf", base: "flavor" },
    verdict: { level: "gate", label: "battlehoned can edit", words: "yes, with the game closed" },
    plain: { what: "The game's settings.", written_by: "the client" },
    stat: { kind: "file", size: 2048, mtime: "2026-12-20T10:00:00Z" },
    snapshot: { holds: true, created_at: "2026-12-21T10:00:00Z", differs: false },
    views: [{ argv: ["cvar", "list", "--scope", "global"], does: "list the settings" }],
    hints: [{ command: "battlehoned snap create", does: "back it up first" }],
    absent: false,
  };

  it("is a page: what, who, size, date, edit, with commands in a closed block", () => {
    const answer = explainAnswer(result);
    if (!answer) throw new Error("not read");
    const html = renderToStaticMarkup(<Answer answer={answer} result={result} />);
    const open = text(html.replace(/<details[\s\S]*?<\/details>/g, ""));
    expect(open).toContain("The game&#x27;s settings.");
    expect(open).toContain("the client");
    expect(open).toContain("2 KB");
    expect(open).toContain("battlehoned can edit");
    expect(open).not.toMatch(/stat\.kind|hints\[0\]|argv|cvar list|snap create/);
    expect(html).toContain("battlehoned cvar list --scope global");
  });

  it("is no answer for another report", () => {
    expect(explainAnswer({ words: "constructed" })).toBeNull();
  });

  it("lists a folder in the player's words", () => {
    const rows = treeRows({ items: [{ path: "WTF/Config.wtf", kind: "file", size: 1, verdict: { level: "gate", label: "battlehoned can edit" } }] });
    expect(rows?.rows[0]?.verdict).toBe("battlehoned can edit");
  });

  it("asks for a folder that fits, and says what to do when an answer does not", () => {
    expect(DEFAULT_FOLDER).toBe("WTF");
    expect(TOO_LARGE_WORDS).toContain("further in");
  });
});

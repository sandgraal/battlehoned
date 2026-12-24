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
import { goalLines, type OwnTalentData } from "@/lib/talentadvice";
import { explainAnswer } from "@/lib/explainanswer";
import { treeRows } from "@/lib/exploretree";
import type { BindsCoachReport, TalentsCharReport } from "@/lib/reports";
import { professionName, SKILL_LINES } from "@/lib/skillLines";
import { readTree } from "@/lib/talentplan";
import { pointsWords } from "@/lib/talentpoints";

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("talents read without the talent tables (finding 9)", () => {
  // Constructed: the shape of a report built with no tables, its points a false zero.
  const report = {
    plan: null,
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
    expect(backupLabel("guard pre-write: addon install lab (## Interface: 16001)")).toBe(
      "Before: installing or updating the Battlehoned addon",
    );
    expect(backupLabel("guard pre-write: sync apply --proposal 1/Madeup-Name")).toBe("Before: a change to Madeup's keys or macros");
    expect(backupLabel("profile:raid ui,binds")).toBe("Saved profile raid");
    expect(backupLabel("guard pre-write: profile apply raid")).toBe("Before: applying the saved profile raid");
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
  it("says when the report was last sent", () => {
    const html = text(renderToStaticMarkup(<SyncedAt at="2026-12-23T15:55:00Z" />));
    expect(html).toContain("Last sent");
    expect(html).not.toContain("Synced");
  });
});

describe("the Explorer's answer (finding 16)", () => {
  // Constructed, in the shape of `explain --json`.
  const result = {
    query: "WTF/Config.wtf",
    result: { status: "classified", path: "WTF/Config.wtf", base: "flavor" },
    verdict: { level: "gate", restorable: true, label: "battlehoned can edit", words: "yes, with the game closed" },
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
    expect(open).toContain("Yes, with the game closed and a backup taken first.");
    expect(open).not.toMatch(/stat\.kind|hints\[0\]|argv|cvar list|snap create/);
    // A view is not shown on its own: only the computer's quoted hint.
    expect(html).not.toContain("cvar list --scope global");
    expect(html).toContain("battlehoned snap create");
  });

  it("answers the edit question in one plain sentence, and a missing path with one line", () => {
    const say = (over: object) => explainAnswer({ ...result, ...over })?.may;
    expect(say({})).toBe("Yes, with the game closed and a backup taken first.");
    expect(say({ stat: { kind: "folder" } })).toBe("Judged file by file.");
    expect(say({ verdict: { level: "no", label: "x" } })).toBe("No: battlehoned never changes it.");
    expect(say({ verdict: { level: "gate", restorable: false } })).toMatch(/^No: /);
    for (const verdict of [{ level: "gate", restorable: null }, { level: "gate" }, { level: "new-level" }]) {
      expect(say({ verdict })).toBe("battlehoned leaves this one alone.");
    }
    const answer = explainAnswer({ ...result, absent: true, stat: null });
    if (!answer) throw new Error("not read");
    const html = renderToStaticMarkup(<Answer answer={answer} result={result} />);
    const open = html.replace(/<details[\s\S]*?<\/details>/g, "");
    expect(open).toContain("Nothing is at this path.");
    expect(open).not.toContain("May battlehoned edit it?");
  });

  it("does not let a command with a private part taken out be copied", () => {
    const answer = explainAnswer({ ...result, hints: [{ command: "battlehoned sv dump x --root '<install>'", does: "read" }] });
    expect(answer?.commands[0]?.refused).toContain("private part");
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

describe("why no talent tree is drawn", () => {
  const why = (over: object) =>
    talentsView({ plan: null, tree: null, tables_missing: [], absent: null, tree_id: null, ...over } as unknown as TalentsCharReport).noTree;

  it("blames the talent data only when the tables are missing", () => {
    expect(why({ tables_missing: ["TraitTree", "SpellName"] })).toBe("tables");
    expect(why({ absent: "the class talent record is not in the file" })).toBe("not-recorded");
    expect(why({ tree_id: 7, tables_missing: ["SpellName"] })).toBe("not-in-data");
    expect(why({})).toBe("unsaid");
  });

  it("does not ask for a download an up-to-date app does itself (M31-24)", () => {
    const view = talentsView({ plan: null, tree: null, tables_missing: ["TraitTree"], absent: null, tree_id: null } as unknown as TalentsCharReport);
    const said = text(renderToStaticMarkup(<Talents view={view} fetchWords={[]} />));
    expect(said).toContain("An up-to-date app downloads it by itself, with the game closed, if you have let it download the game");
    expect(said).not.toContain("Download it there once");
  });
});

describe("talent advice under the coach's minimum", () => {
  const node = { id: 1, name: "Smite", entries: [{ id: 2, name: "Smite", max_ranks: 1 }] };
  const tree = { id: 9, cap: null, nodes: new Map([[1, node]]) } as unknown as OwnTalentData["tree"];
  const lines = (mine: number) =>
    goalLines("pvp", {
      tree,
      recorded: { 1: { rank: 1, entry: 2 } },
      plans: [],
      spells: [{ name: "Smite", passive: false, keys: ["1"], macros: [], actionSlots: [] }],
      casts: new Map([["heal", mine]]),
      killers: [],
    } as unknown as OwnTalentData).join(" ");

  it("says nothing about a talent not cast in a short log", () => {
    expect(lines(2)).not.toContain("did not cast it");
    expect(lines(200)).toContain("did not cast it");
  });
});

describe("talent points the character holds (finding 9, second pass)", () => {
  // Constructed: 29 held and spent, in a tree whose own maximum is 51.
  const report = (held: number | null) =>
    ({ plan: { spent: 29, pool: 51, points_held: held, nodes: [] }, tree: null, tables_missing: [] }) as unknown as TalentsCharReport;
  const shown = (held: number | null) =>
    text(renderToStaticMarkup(<Talents view={talentsView(report(held))} fetchWords={[]} />));

  it("never calls the tree's maximum unspent", () => {
    expect(shown(29)).toContain("All 29 points you have are spent; the most at the top level is 51");
    expect(shown(31)).toContain("2 of your 31 points are free; the most at the top level is 51");
    expect(shown(null)).toContain("29 points spent; the most at the top level is 51");
    for (const held of [29, 31, null]) expect(shown(held)).not.toMatch(/not spent|of 51/);
  });

  it("says the same in the advice", () => {
    const tree = { id: 9, cap: 51, nodes: new Map() } as unknown as OwnTalentData["tree"];
    const lines = (held: number | null) =>
      goalLines("pvp", {
        tree,
        recorded: { 1: { rank: 29, entry: null } },
        plans: [],
        spells: [],
        casts: null,
        killers: [],
        held,
      }).join(" ");
    expect(lines(29)).not.toMatch(/not spent|free/);
    expect(lines(null)).not.toMatch(/not spent|free/);
    expect(lines(31)).toContain("2 of your 31 points are free");
  });
});

describe("a tree with nodes and no classic trees", () => {
  // Constructed: what `readTree` draws in the planner, with no side-by-side trees to list.
  const report = {
    tree_id: 7,
    tree: { id: 7, nodes: [{ id: 1, name: "Made-up", row: 1, pos_x: 0, entries: [] }], classic_trees: [] },
    plan: { spent: 3, pool: 51, points_held: 3, nodes: [] },
    tables_missing: [],
  } as unknown as TalentsCharReport;

  it("shows the points and says nothing is missing", () => {
    expect(readTree(report)).not.toBeNull();
    const view = talentsView(report);
    expect(view.noTree).toBeNull();
    const html = renderToStaticMarkup(<Talents view={view} fetchWords={[]} />);
    expect(text(html)).toContain("All 3 points you have are spent");
    expect(html).not.toContain("talents-no-tree");
    expect(html).not.toContain("talent data");
  });
});

describe("one point, or none", () => {
  it("is worded for the number", () => {
    expect(pointsWords(0, 0, null)).toBe("No talent points yet");
    expect(pointsWords(1, 1, null)).toBe("Your 1 talent point is spent");
    expect(pointsWords(28, 29, null)).toBe("1 of your 29 points is free");
    expect(pointsWords(0, 1, null)).toBe("Your 1 talent point is free");
    expect(pointsWords(27, 29, 51)).toBe("2 of your 29 points are free; the most at the top level is 51");
  });
});

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import StoryPage from "@/app/sandgraal/page";
import { HisLine } from "@/components/HisLine";
import type { keysAdvice } from "@/lib/fixfirst";
import { ONE_HAND_WORDS } from "@/lib/character";
import type { ReadinessSlot, ReadinessView } from "@/lib/readiness";
import type { CharacterReports, PageKind } from "@/lib/reports";
import { LINES, STORY, nothingBetter, nothingToFix, type Line } from "@/lib/sandgraal";

// M30-21: his words are the owner's (docs/SANDGRAAL.md), his places are few,
// and a line that claims something is shown only when it is true.

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const DOC = readFileSync(join(__dirname, "..", "..", "..", "docs", "SANDGRAAL.md"), "utf8");
const SRC = join(__dirname, "..", "..", "src");

describe("his words", () => {
  it("are the story of docs/SANDGRAAL.md, word for word", () => {
    const quoted = DOC.split("## The story")[1]?.split("## What the story")[0] ?? "";
    const paragraphs = quoted
      .split("\n")
      .filter((l) => l.startsWith(">"))
      .map((l) => l.slice(1).trim())
      .join("\n")
      .split("\n\n")
      .map((p) => p.replaceAll("\n", " ").replaceAll("**", "").trim())
      .filter(Boolean);
    expect(paragraphs).toEqual([...STORY]);
    const page = renderToStaticMarkup(<StoryPage />).replaceAll("&#x27;", "'");
    for (const p of STORY) expect(page).toContain(p);
  });

  it("are the lines the file lists", () => {
    for (const line of Object.values(LINES)) expect(DOC).toContain(`| ${line} |`);
  });

  it("are signed, and the name leads to the story only when asked", () => {
    const plain = renderToStaticMarkup(<HisLine line="notFound" />);
    expect(plain).toContain("Nothing here. I know the feeling.");
    expect(plain).toContain("<figcaption>Sandgraal</figcaption>");
    expect(renderToStaticMarkup(<HisLine line="frontPage" story />)).toContain('href="/sandgraal"');
  });
});

/** Where he speaks. A new place is a decision (docs/SANDGRAAL.md), so it is added here by hand. */
const PLACES: [string, Line][] = [
  ["app/c/[id]/keybinds/page.tsx", "nothingToFix"],
  ["app/not-found.tsx", "notFound"],
  ["components/Home.tsx", "frontPage"],
  ["components/home/Yours.tsx", "loading"],
  ["components/readiness/Readiness.tsx", "nothingBetter"],
];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

describe("where he speaks", () => {
  // Buttons, setup, errors, privacy, consent, deleting and the player's files
  // (backups among them) have pages and components of their own: none is here.
  it("is these places, one line each, and nowhere else", () => {
    const found = files(SRC).flatMap((f) => {
      const path = relative(SRC, f).split("\\").join("/");
      const text = readFileSync(f, "utf8");
      if (path === "components/HisLine.tsx") return [];
      const used = [...text.matchAll(/<HisLine line="(\w+)"/g)].map((m): [string, string] => [path, m[1] ?? ""]);
      // Every import of the component is one of those uses: none is passed a line some other way.
      expect(text.includes("components/HisLine"), path).toBe(used.length > 0);
      expect(text.match(/<HisLine/g)?.length ?? 0, path).toBe(used.length);
      return used;
    });
    expect(found.sort()).toEqual([...PLACES].sort());
  });

  it("is in no other file as typed words", () => {
    for (const f of files(SRC)) {
      if (f.endsWith(join("lib", "sandgraal.ts"))) continue;
      const text = readFileSync(f, "utf8");
      for (const line of Object.values(LINES)) expect(text, f).not.toContain(line);
    }
  });
});

type Worked = ReturnType<typeof keysAdvice>;

describe("nothing to fix", () => {
  const reports = (log: object) => ({ "binds coach": { body: { log } } }) as unknown as CharacterReports;
  const clean = reports({ warning: null, counts: { mine: 500, spells: [] } });
  const worked = {
    advice: [],
    coachV: {},
    macros: [],
    checkV: { recordError: null },
    learned: [{}],
  } as unknown as Worked;
  const none = new Set<PageKind>();

  it("is said when the whole check ran and found nothing", () => {
    expect(nothingToFix(worked, clean, none)).toBe(true);
  });

  it.each([
    ["something to fix", { advice: [{}] }],
    ["no coach report", { coachV: null }],
    ["no macros", { macros: null }],
    ["no macro check", { checkV: null }],
    ["a check that could not read the record", { checkV: { recordError: "constructed" } }],
    ["no spellbook", { learned: [] }],
  ])("is not said with %s", (_what, change) => {
    expect(nothingToFix({ ...worked, ...change } as unknown as Worked, clean, none)).toBe(false);
  });

  it.each([
    ["no combat log", {}],
    ["another character's log", { warning: "constructed", counts: { mine: 500 } }],
    ["a log with no casts", { warning: null, counts: { mine: 0 } }],
  ])("is not said with %s", (_what, log) => {
    expect(nothingToFix(worked, reports(log), none)).toBe(false);
  });

  it("is not said when a report could not be read", () => {
    expect(nothingToFix(worked, clean, new Set<PageKind>(["macros list"]))).toBe(false);
  });
});

describe("nothing better", () => {
  const slot = (change: Partial<ReadinessSlot>) => ({ slot: 1, verdict: "best", worn: {}, words: null, ...change }) as ReadinessSlot;
  const view = (slots: ReadinessSlot[], change: Partial<ReadinessView> = {}) =>
    ({ scored: 1, upgrades: 0, slots, ...change }) as ReadinessView;

  it("is said when every compared slot is at its best", () => {
    expect(nothingBetter(view([slot({}), slot({ slot: 2, verdict: "none", worn: null })]))).toBe(true);
    expect(nothingBetter(view([slot({ slot: 16 }), slot({ slot: 17, verdict: "unknown", worn: null, words: ONE_HAND_WORDS })]))).toBe(true);
  });

  it.each([
    ["nothing was compared", view([], { scored: 0 })],
    ["a slot can do better", view([slot({ verdict: "upgrade" })], { upgrades: 1 })],
    ["a worn item is not scored", view([slot({}), slot({ slot: 2, verdict: "unknown" })])],
    ["a slot cannot be compared", view([slot({}), slot({ slot: 13, verdict: "unknown", worn: null, words: "constructed" })])],
    ["a worn off hand is not compared", view([slot({}), slot({ slot: 17, verdict: "unknown", words: ONE_HAND_WORDS })])],
  ])("is not said when %s", (_what, v) => {
    expect(nothingBetter(v)).toBe(false);
  });
});

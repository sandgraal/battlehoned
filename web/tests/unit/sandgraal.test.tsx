import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import coach from "../../fixtures/reports/binds-coach.json";
import check from "../../fixtures/reports/macros-check.json";
import macros from "../../fixtures/reports/macros-list.json";
import spells from "../../fixtures/reports/char-spells.json";

import StoryPage from "@/app/sandgraal/page";
import { HisLine } from "@/components/HisLine";
import { keysAdvice } from "@/lib/fixfirst";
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

type Body = Record<string, unknown>;

// The page's own pipeline over the site's report fixtures, made clean: nothing
// found, nothing left unjudged, and a long enough log of this character.
const EMPTY_COACH: Body = {
  spells: [],
  duplicate_keys: [],
  movement_conflicts: [],
  modifier_overload: [],
  bound_never_cast: [],
  frequent_on_high_cost: [],
  cast_without_bind: [],
  on_unfollowed_page: [],
  cannot_judge: [],
  layout_cannot_judge: null,
  record_error: null,
  never_cast_withheld: false,
  log: { ...coach.body.log, warning: null, counts: { ...coach.body.log.counts, mine: 500, spells: [] } },
};
const SPELLBOOK: Body = {
  ...spells.body,
  spells: [{ slot: 1, name: "Constructed Spell", type: "Spell", subtext: "Rank 1", passive: false, off_spec: false, keys: [], macro_keys: [], action_slots: [] }],
};

function judged({ coach: c = {}, check: k = {}, without }: { coach?: Body; check?: Body; without?: PageKind } = {}) {
  const all = {
    "binds coach": { body: { ...coach.body, ...EMPTY_COACH, ...c } },
    "macros list": { body: { ...macros.body, macros: [] } },
    "macros check": { body: { ...check.body, findings: [], macros: [], cannot_judge: [], record_error: null, ...k } },
    "char spells": { body: SPELLBOOK },
  };
  const reports = Object.fromEntries(Object.entries(all).filter(([kind]) => kind !== without)) as unknown as CharacterReports;
  const unreadable = new Set<PageKind>();
  const worked = keysAdvice(reports, null, unreadable);
  return { worked, said: nothingToFix(worked, reports, unreadable) };
}

const unjudged = (reason: string) => [{ report: "bound-never-cast", reason }];

describe("nothing to fix", () => {
  it("is said when the whole check ran and found nothing", () => {
    expect(judged().said).toBe(true);
  });

  it("is not said when the only finding is a spell cast once, which 'Fix first' leaves out", () => {
    const got = judged({ coach: { cast_without_bind: [{ spell_name: "Constructed Spell", spell_id: 1, casts: 1, slots: [], detail: "constructed" }] } });
    expect(got.worked.advice).toEqual([]);
    expect(got.said).toBe(false);
  });

  it.each([
    ["no lab-addon record", { coach: { cannot_judge: unjudged("no lab-addon record for this character") } }],
    ["a bar addon hiding bindings", { coach: { cannot_judge: [{ report: "cast-without-bind", reason: "the bindings record left out 40 binding commands" }] } }],
    ["fewer than 200 casts", { coach: { cannot_judge: unjudged("withheld: the log has 6 of your casts, under the minimum sample of 200") } }],
    ["a layout that could not be judged", { coach: { layout_cannot_judge: "constructed" } }],
    ["a coach that could not read the record", { coach: { record_error: "constructed" } }],
    ["another character's log", { coach: { log: { ...coach.body.log, warning: "constructed" } } }],
    ["no combat log", { coach: { log: null } }],
    ["a duplicate key", { coach: { duplicate_keys: [{ command: "ACTIONBUTTON1", keys: [], detail: "constructed" }] } }],
    ["a macro the check could not judge", { check: { cannot_judge: [{ name: "x", rule: "constructed", reason: "constructed" }] } }],
    ["a check that could not read the record", { check: { record_error: "constructed" } }],
    ["a macro finding", { check: { findings: [{ rule: "not-on-action-bar", scope: "character", id: "1", name: "x", detail: "constructed" }] } }],
    ["no coach report", { without: "binds coach" as const }],
    ["no macros", { without: "macros list" as const }],
    ["no macro check", { without: "macros check" as const }],
    ["no spellbook", { without: "char spells" as const }],
  ])("is not said with %s", (_what, change) => {
    expect(judged(change).said).toBe(false);
  });
});

describe("nothing better", () => {
  const slot = (change: Partial<ReadinessSlot>) => ({ slot: 1, verdict: "best", worn: {}, words: null, ...change }) as ReadinessSlot;
  const view = (slots: ReadinessSlot[], change: Partial<ReadinessView> = {}) =>
    ({ scored: 1, upgrades: 0, slots, ...change }) as ReadinessView;

  it("is said when every slot is at its best", () => {
    expect(nothingBetter(view([slot({}), slot({ slot: 2 })]))).toBe(true);
  });

  it.each([
    ["nothing was compared", view([], { scored: 0 })],
    ["a slot can do better", view([slot({ verdict: "upgrade" })], { upgrades: 1 })],
    ["a worn item is not scored", view([slot({}), slot({ slot: 2, verdict: "unknown" })])],
    ["no item is listed for a slot", view([slot({}), slot({ slot: 18, verdict: "none", worn: null })])],
    ["an off hand beside a two-hander is not compared", view([slot({ slot: 16 }), slot({ slot: 17, verdict: "unknown", worn: null, words: ONE_HAND_WORDS })])],
  ])("is not said when %s", (_what, v) => {
    expect(nothingBetter(v)).toBe(false);
  });
});

import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import gearRow from "../../fixtures/character/level-30/char-gear.json";
import historyRow from "../../fixtures/character/level-30/char-history.json";
import simcRow from "../../fixtures/character/level-30/char-simc.json";
import spellsRow from "../../fixtures/character/level-30/char-spells.json";
import twinkRow from "../../fixtures/character/level-30/char-twink.json";
import talentsRow from "../../fixtures/character/level-30/talents-char.json";
import kbCoachRow from "../../fixtures/keybinds/constructed/binds-coach.json";
import kbBindsRow from "../../fixtures/keybinds/constructed/binds-list.json";
import kbCheckRow from "../../fixtures/keybinds/constructed/macros-check.json";
import kbMacrosRow from "../../fixtures/keybinds/constructed/macros-list.json";
import { CharacterBanner } from "@/components/character/Banner";
import { Paperdoll, TwinkList, TwinkNotes, TwinkSummary } from "@/components/character/Gear";
import { Simc, Timeline, Today } from "@/components/character/Panels";
import { Spells } from "@/components/character/Spells";
import { Talents } from "@/components/character/Talents";
import { Workbench } from "@/components/keybinds/Workbench";
import { fixFirst, macroAdvice, macroIdeas, suggestionsOf } from "@/lib/advice";
import {
  banner,
  paperdoll,
  simcView,
  siteButtons,
  talentsView,
  timelineView,
  todayView,
  twinkView,
} from "@/lib/character";
import { cheatSheet, coachView, keyRows, macroCheckView, macroViews, unusedView } from "@/lib/keybinds";
import { readReport, type PageKind, type ReportBodies } from "@/lib/reports";

// Constructed hostile input (L8 allows it for this): every field of each
// real fixture body, at every depth (a list's first element standing for
// the list), replaced in turn by `{}` and by `"x"`. A body the shape check
// refuses is shown as unreadable; any other must map and render without
// throwing, its wrong field shown as missing.

const BODIES: Record<PageKind, unknown> = {
  "char gear": gearRow.body,
  "char twink": twinkRow.body,
  "talents char": talentsRow.body,
  "char spells": spellsRow.body,
  "char simc": simcRow.body,
  "char history": historyRow.body,
  "binds list": kbBindsRow.body,
  "binds coach": kbCoachRow.body,
  "macros list": kbMacrosRow.body,
  "macros check": kbCheckRow.body,
};

const good = {
  gear: readReport("char gear", gearRow.body),
  twink: readReport("char twink", twinkRow.body),
};
if (!good.gear || !good.twink) throw new Error("the fixtures must have their kinds' shapes");
const okGear = good.gear;
const kb = {
  binds: readReport("binds list", kbBindsRow.body),
  coach: readReport("binds coach", kbCoachRow.body),
  macros: readReport("macros list", kbMacrosRow.body),
  check: readReport("macros check", kbCheckRow.body),
};
if (!kb.binds || !kb.coach || !kb.macros || !kb.check) throw new Error("the keybinds fixtures must have their kinds' shapes");
const okBinds = kb.binds;
const okCoach = kb.coach;
const okMacros = kb.macros;
const okCheck = kb.check;

/** The Keybinds page's views of one set of bodies, rendered. */
function keybinds(
  binds: ReportBodies["binds list"],
  coach: ReportBodies["binds coach"],
  list: ReportBodies["macros list"],
  check: ReportBodies["macros check"],
): ReactElement {
  const rows = keyRows(binds, coach);
  cheatSheet(rows);
  const macros = macroViews(list, check);
  const suggested = suggestionsOf(check);
  const judged = macros.map((macro) => ({
    macro,
    advice: macroAdvice(macro, true, suggested.get(`${macro.scope}:${macro.id}`)),
  }));
  macroIdeas(macros, [], coach, check);
  return (
    <Workbench
      advice={fixFirst(coachView(coach), judged, [])}
      macroAdvice={Object.fromEntries(judged.map((j) => [`${j.macro.scope}:${j.macro.id}`, j.advice]))}
      assistant={{}}
      ideas={null}
      character="Sandgraal-Rizzen"
      characterSpec="1/Sandgraal-Rizzen"
      sources={[{ id: "other", folder: "Other-Rizzen", bindings: [{ key: "Q", action: "JUMP" }] }]}
      keys={[...rows.values()]}
      bindNotes={{ beside: [], how: [] }}
      macros={macroViews(list, check)}
      check={macroCheckView(check)}
      coach={coachView(coach)}
      unused={unusedView(check)}
      synced={{ "binds list": "2026-12-14T12:00:00Z", "binds coach": "2026-12-14T12:00:00Z", "macros list": "2026-12-14T12:00:00Z", "macros check": "2026-12-14T12:00:00Z" }}
      unreadable={[]}
      sheetHref="/c/x/keybinds/sheet"
      planSetup={{ kind: "off" }}
    />
  );
}
const okTwink = good.twink;

type Path = (string | number)[];

/** Every path into `v`, down to `depth`; a list contributes its first element only. */
function paths(v: unknown, depth: number, at: Path = []): Path[] {
  if (depth === 0 || typeof v !== "object" || v === null) return [];
  const out: Path[] = [];
  if (Array.isArray(v)) {
    if (v.length) {
      out.push([...at, 0]);
      out.push(...paths(v[0], depth - 1, [...at, 0]));
    }
    return out;
  }
  for (const [k, child] of Object.entries(v)) {
    out.push([...at, k]);
    out.push(...paths(child, depth - 1, [...at, k]));
  }
  return out;
}

function replaced(body: unknown, path: Path, value: unknown): unknown {
  const copy: unknown = structuredClone(body);
  let cur = copy as Record<string | number, unknown>;
  for (const step of path.slice(0, -1)) cur = cur[step] as Record<string | number, unknown>;
  const last = path[path.length - 1];
  if (last !== undefined) cur[last] = value;
  return copy;
}

function render(kind: PageKind, body: ReportBodies[PageKind]): string {
  const views: ReactElement[] = [];
  switch (kind) {
    case "char gear": {
      const gear = body as ReportBodies["char gear"];
      const b = banner(gear);
      views.push(<CharacterBanner banner={b} buttons={siteButtons(gear, okTwink)} synced={null} />);
      views.push(<Paperdoll doll={paperdoll(gear, okTwink)} banner={b} />);
      views.push(<Today view={todayView(gear)} />);
      views.push(<Talents view={talentsView(null, gear)} fetchWords={[]} />);
      break;
    }
    case "char twink": {
      const twink = body as ReportBodies["char twink"];
      const gaps = twinkView(twink);
      views.push(<TwinkSummary view={gaps} />, <TwinkList view={gaps} />, <TwinkNotes view={gaps} />);
      views.push(<Paperdoll doll={paperdoll(okGear, twink)} banner={banner(okGear)} />);
      siteButtons(okGear, twink);
      break;
    }
    case "talents char":
      views.push(<Talents view={talentsView(body as ReportBodies["talents char"], okGear)} fetchWords={[]} />);
      break;
    case "char spells":
      views.push(<Spells report={body as ReportBodies["char spells"]} />);
      break;
    case "char simc":
      views.push(<Simc view={simcView(body as ReportBodies["char simc"])} />);
      break;
    case "char history":
      views.push(<Timeline view={timelineView(body as ReportBodies["char history"])} />);
      break;
    case "binds list":
      views.push(keybinds(body as ReportBodies["binds list"], okCoach, okMacros, okCheck));
      break;
    case "binds coach":
      views.push(keybinds(okBinds, body as ReportBodies["binds coach"], okMacros, okCheck));
      break;
    case "macros list":
      views.push(keybinds(okBinds, okCoach, body as ReportBodies["macros list"], okCheck));
      break;
    case "macros check":
      views.push(keybinds(okBinds, okCoach, okMacros, body as ReportBodies["macros check"]));
      break;
  }
  return views.map((v) => renderToStaticMarkup(v)).join("");
}

// These loop over every field of every report; under load the default 5 s is not enough.
vi.setConfig({ testTimeout: 60_000 });

describe("a wrongly typed field never crashes the page", () => {
  for (const kind of Object.keys(BODIES) as PageKind[]) {
    it(`${kind}: every field replaced by {} or "x" maps and renders`, () => {
      const body = BODIES[kind];
      const all = paths(body, 6);
      expect(all.length).toBeGreaterThan(10);
      const failures: string[] = [];
      let rendered = 0;
      for (const path of all) {
        for (const value of [{}, "x"]) {
          const bent = readReport(kind, replaced(body, path, value));
          if (bent === null) continue; // shown as "could not be read"
          try {
            render(kind, bent);
            rendered += 1;
          } catch (e) {
            failures.push(`${path.join(".")} = ${JSON.stringify(value)}: ${(e as Error).message}`);
          }
        }
      }
      expect(failures).toEqual([]);
      expect(rendered).toBeGreaterThan(0);
    });
  }

  it("names the fields that crashed in review as covered", () => {
    const covered = (kind: PageKind, path: string) =>
      paths(BODIES[kind], 6).some((p) => p.join(".") === path);
    expect(covered("char gear", "slots.0.item_level")).toBe(true);
    expect(covered("char gear", "today.bags.general_free")).toBe(true);
    expect(covered("char gear", "today.professions.0.max_rank")).toBe(true);
    expect(covered("char twink", "twink.slots.0.candidates.0.item_level")).toBe(true);
    expect(covered("talents char", "tree.nodes.0.entries.0.max_ranks")).toBe(true);
    expect(covered("talents char", "plan.classic_points.0.spent")).toBe(true);
    expect(covered("talents char", "plan.nodes.0.rank")).toBe(true);
    expect(covered("char history", "rows.0.level")).toBe(true);
    expect(covered("binds coach", "duplicate_keys.0.fix.changes.0.key")).toBe(true);
    expect(covered("macros check", "findings.0.macro.id")).toBe(true);
    expect(covered("macros list", "macros.0.body_lines.0")).toBe(true);
  });
});

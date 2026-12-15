import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import charRow from "../../fixtures/character/level-30/talents-char.json";
import listRow from "../../fixtures/reports/talents-list.json";
import { TalentPlanner } from "@/components/talents/TalentPlanner";
import { readPlan } from "@/lib/plans";
import {
  choose,
  comparePicks,
  maxRank,
  problems,
  readTree,
  recordedPicks,
  savedPlans,
  savePlanBody,
  saveWords,
  spent,
  step,
  type Tree,
} from "@/lib/talentplan";

/** The value, or a failed test. */
function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error("missing");
  return v;
}

const tree = must(readTree(charRow.body));
const recorded = must(recordedPicks(charRow.body));

/** Constructed: one node with two entries of different maximum ranks. */
const choiceTree = must(
  readTree({
    build: "1.0.0.1",
    tree: {
      id: 7,
      pools: [{ id: 1, type: 0, sourced_max: 3 }],
      classic_trees: [],
      nodes: [
        {
          id: 10,
          name: null,
          pos_x: 1,
          pos_y: 1,
          before: [],
          entries: [
            { id: 100, name: "Left", max_ranks: 2 },
            { id: 101, name: "Right", max_ranks: 1 },
          ],
        },
        { id: 11, name: "Deep", pos_x: 1, pos_y: 9, before: [10], entries: [{ id: 110, name: "Deep", max_ranks: 5 }] },
      ],
    },
  }),
);

describe("the fixture's tree", () => {
  it("is read as its three classic trees, with the recorded ranks", () => {
    expect(tree.id).toBe(1116);
    expect(tree.cap).toBe(51);
    expect(tree.groups.map((g) => [g.label, g.nodes.length])).toEqual([
      ["Left tree", 17],
      ["Middle tree", 19],
      ["Right tree", 16],
    ]);
    expect(spent(recorded)).toBe(21);
    expect(problems(tree, recorded)).toEqual([]);
  });

  it("renders", () => {
    const html = renderToStaticMarkup(<TalentPlanner tree={tree} recorded={recorded} plans={savedPlans(listRow.body)} />);
    expect(html.match(/data-testid="talent-tree"/g)).toHaveLength(3);
    expect(html.match(/data-testid="talent-\d+"/g)).toHaveLength(52);
    expect(html).toContain("Improved Life Tap");
    // The fixture's saved plan is on another tree, and is said so.
    expect(html).toContain("constructed-plan");
    expect(html).toContain("Saved on other trees");
  });

  it("reads the saved plans", () => {
    expect(savedPlans(listRow.body)).toEqual([
      {
        name: "constructed-plan",
        tree: 1,
        build: "1.60.1.70888",
        picks: { 1: { rank: 1, entry: null }, 2: { rank: 2, entry: null } },
      },
    ]);
  });
});

describe("prerequisites", () => {
  it("name the node an edge leads from, as the fixture's Amplify Curse and Curse of Exhaustion do", () => {
    const named = (name: string) => must([...tree.nodes.values()].find((n) => n.name === name));
    // The edge runs Amplify Curse to Curse of Exhaustion: the second needs the first.
    expect(named("Curse of Exhaustion").requires).toEqual(["Amplify Curse"]);
    expect(named("Amplify Curse").requires).toEqual([]);
    const html = renderToStaticMarkup(<TalentPlanner tree={tree} recorded={recorded} plans={[]} />);
    expect(html).toMatch(/Curse of Exhaustion: \d\/1 · requires Amplify Curse/);
    expect(html).not.toMatch(/Amplify Curse: \d\/\d · requires/);
  });
});

describe("editing", () => {
  const free = (t: Tree) => must([...t.nodes.values()].find((n) => !recorded[n.id]));

  it("round-trips an edited plan into a talents_save body", () => {
    const node = free(tree);
    const edited = step(tree, recorded, node.id, 1);
    expect(spent(edited)).toBe(22);
    const body = must(savePlanBody(tree, "my-plan", edited, false));
    expect(body).toMatchObject({ name: "my-plan", tree: 1116, replace: false });
    expect(body.nodes).toContainEqual({ node: node.id, rank: 1, entry: null });
    expect(body.nodes.map((n) => n.node)).toEqual([...body.nodes.map((n) => n.node)].sort((a, b) => a - b));
    expect(readPlan({ kind: "talents_save", body })).toEqual({ kind: "talents_save", body });
    expect(comparePicks(tree, recorded, edited)).toEqual([{ node: node.id, name: node.name, a: "0", b: "1" }]);
    expect(saveWords(body)).toContain(`--rank=${node.id}=1`);
    expect(saveWords(body).slice(-2)).toEqual(["--", "my-plan"]);
    expect(step(tree, edited, node.id, -1)).toEqual(recorded);
  });

  it("stops at a node's maximum rank and the pool's", () => {
    const node = free(tree);
    let picks = recorded;
    for (let i = 0; i < 10; i++) picks = step(tree, picks, node.id, 1);
    expect(picks[node.id]?.rank).toBe(maxRank(node, null));
    let small = step(choiceTree, {}, 11, 1);
    for (let i = 0; i < 9; i++) small = step(choiceTree, small, 11, 1);
    expect(spent(small)).toBe(3);
    expect(step(choiceTree, small, 10, 1)).toBe(small);
  });

  it("names the pick only on a choice node, and follows its maximum", () => {
    let picks = step(choiceTree, step(choiceTree, {}, 10, 1), 10, 1);
    expect(picks[10]).toEqual({ rank: 2, entry: 100 });
    picks = choose(choiceTree, picks, 10, 101);
    expect(picks[10]).toEqual({ rank: 1, entry: 101 });
    const body = must(savePlanBody(choiceTree, "c", picks, true));
    expect(body.nodes).toEqual([{ node: 10, rank: 1, entry: 101 }]);
    expect(saveWords(body)).toEqual(["uv", "run", "wowlab", "talents", "save", "--tree=7", "--rank=10=1", "--entry=10=101", "--replace", "--", "c"]);
    expect(comparePicks(choiceTree, picks, choose(choiceTree, picks, 10, 100))).toEqual([
      { node: 10, name: "Left", a: "1 (Right)", b: "1 (Left)" },
    ]);
  });

  it("sends nothing the tree refuses, or under a name wowlab will not take", () => {
    expect(savePlanBody(tree, "x", { 999: { rank: 1, entry: null } }, false)).toBeNull();
    expect(problems(choiceTree, { 10: { rank: 2, entry: 101 }, 11: { rank: 2, entry: null } })).toHaveLength(2);
    expect(problems(choiceTree, { 10: { rank: 1, entry: 555 } })).toHaveLength(1);
    expect(savePlanBody(tree, "has space", recorded, false)).toBeNull();
    expect(savePlanBody(tree, "../x", recorded, false)).toBeNull();
    expect(savePlanBody(tree, "empty", {}, false)).toBeNull();
  });

  it("reads no tree from a report without one", () => {
    expect(readTree({ ...charRow.body, tree: null })).toBeNull();
    expect(recordedPicks({ plan: null })).toBeNull();
  });
});

/**
 * The talent planner (M27-17): the tree and the saved plans as the synced
 * `talents char` and `talents list` reports hold them, the edits the page can
 * make, and the `talents_save` plan they become. Pure, for the browser too.
 *
 * Only the limits the tree data itself states are checked here (the same ones
 * `battlehoned talents save` refuses a plan for): a node or entry the tree does not
 * have, a rank above its maximum, and more points than its one point pool.
 * Prerequisites, gates and levels are the local command's notes. No talent
 * string is made or read here.
 */

import { BATTLEHONED } from "./command";
import type { TalentsSavePlan } from "@/generated/plans";

import { visible } from "./safetext";

/** `syncplan.MAX_TALENT_NODES` and `TalentNode.rank`'s bound. */
export const MAX_TALENT_NODES = 1000;
const MAX_RANK = 999;
const MAX_ID = 999_999_999;

/** A plan's name as `syncplan.SaveName` takes it. */
export const SAVE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface Entry {
  id: number;
  name: string;
  maxRanks: number;
}

export interface Node {
  id: number;
  name: string;
  row: number;
  col: number;
  entries: Entry[];
  /** The names of the nodes an edge leads from into this one: its prerequisites. */
  requires: string[];
}

export interface Group {
  label: string;
  columns: number;
  rows: number;
  nodes: Node[];
}

export interface Tree {
  id: number;
  build: string;
  groups: Group[];
  nodes: Map<number, Node>;
  /** The point pool's `SourcedMax`, or null when the tree does not state one pool. */
  cap: number | null;
}

/** One node's choice: a rank, and on a choice node the entry it buys. */
export interface Pick {
  rank: number;
  entry: number | null;
}

/** Node id to its pick; a node with no rank is not listed. */
export type Picks = Record<number, Pick>;

export interface SavedTalentPlan {
  name: string;
  tree: number;
  build: string;
  picks: Picks;
}

type Obj = Record<string, unknown>;

const rec = (v: unknown): Obj => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Obj) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const id = (v: unknown): number | null => {
  const n = num(v);
  return n !== null && Number.isInteger(n) && n >= 0 && n <= MAX_ID ? n : null;
};

/** Each value's place (from 1) among the distinct values, smallest first. */
function places(values: number[]): Map<number, number> {
  return new Map([...new Set(values)].sort((a, b) => a - b).map((v, i) => [v, i + 1]));
}

/** The class tree of a `talents char` report, or null when the report carries none. */
export function readTree(report: unknown): Tree | null {
  const r = rec(report);
  const tree = rec(r.tree);
  const treeId = id(tree.id);
  if (treeId === null) return null;
  const raw = arr(tree.nodes)
    .map(rec)
    .filter((n) => id(n.id) !== null);
  if (!raw.length) return null;

  const entriesOf = (n: Obj): Entry[] =>
    arr(n.entries)
      .map(rec)
      .filter((e) => id(e.id) !== null)
      .map((e) => ({
        id: id(e.id) as number,
        name: visible(str(e.name) ?? str(n.name) ?? "?"),
        maxRanks: Math.max(0, Math.min(MAX_RANK, num(e.max_ranks) ?? 0)),
      }));
  const nameOf = new Map(raw.map((n) => [n.id, visible(str(n.name) ?? str(rec(arr(n.entries)[0]).name) ?? String(n.id))]));

  const labels = arr(tree.classic_trees)
    .map((c) => str(rec(c).label))
    .filter((l): l is string => l !== null);
  const groupOf = (n: Obj): string => {
    const label = str(n.classic);
    return label !== null && labels.includes(label) ? label : "";
  };

  const nodes = new Map<number, Node>();
  const groups: Group[] = [];
  for (const label of [...labels, ""]) {
    const mine = raw.filter((n) => groupOf(n) === label);
    if (!mine.length) continue;
    const cols = places(mine.map((n) => num(n.pos_x) ?? 0));
    const heights = places(mine.map((n) => num(n.pos_y) ?? 0));
    const made = mine.map((n): Node => {
      const row = num(n.row) ?? heights.get(num(n.pos_y) ?? 0) ?? 1;
      return {
        id: n.id as number,
        name: nameOf.get(n.id) as string,
        row: Math.max(1, Math.min(100, Math.round(row))),
        col: cols.get(num(n.pos_x) ?? 0) ?? 1,
        entries: entriesOf(n),
        // `after` holds the nodes an edge leads from: the prerequisites (`before` is what this node opens).
        requires: arr(n.after).map((b) => nameOf.get(b) ?? String(num(b) ?? "?")),
      };
    });
    made.sort((a, b) => a.row - b.row || a.col - b.col);
    for (const node of made) nodes.set(node.id, node);
    const name = label ? `${visible(label).replace(/^./, (c) => c.toUpperCase())} tree` : "Tree";
    groups.push({ label: name, columns: cols.size, rows: Math.max(1, ...made.map((n) => n.row)), nodes: made });
  }

  const pools = arr(tree.pools).map(rec);
  const cap = pools.length === 1 ? num(pools[0]?.sourced_max) : null;
  return { id: treeId, build: visible(str(r.build) ?? str(tree.build) ?? ""), groups, nodes, cap };
}

/** Plan nodes (`{node, rank, entry}`) as picks; a node with no rank is left out. */
export function picksOf(nodes: unknown): Picks {
  const out: Picks = {};
  for (const n of arr(nodes).map(rec)) {
    const node = id(n.node);
    const rank = num(n.rank);
    if (node === null || rank === null || !Number.isInteger(rank) || rank <= 0) continue;
    out[node] = { rank: Math.min(rank, MAX_RANK), entry: id(n.entry) };
  }
  return out;
}

/** The character's recorded ranks, or null when the report checked none. */
export function recordedPicks(report: unknown): Picks | null {
  const plan = rec(report).plan;
  return plan ? picksOf(rec(plan).nodes) : null;
}

/** The saved plans of a `talents list` report, in its order. */
export function savedPlans(report: unknown): SavedTalentPlan[] {
  const out: SavedTalentPlan[] = [];
  for (const saved of arr(rec(report).plans).map(rec)) {
    const plan = rec(saved.plan);
    const name = str(plan.name);
    const tree = id(plan.tree);
    if (name === null || tree === null) continue;
    out.push({ name, tree, build: visible(str(saved.saved_build) ?? ""), picks: picksOf(plan.nodes) });
  }
  return out;
}

/** Whether `talents list` is a report this page can read. */
export function isTalentsList(body: Obj): boolean {
  return Array.isArray(body.plans) && Array.isArray(body.damaged);
}

export function spent(picks: Picks): number {
  return Object.values(picks).reduce((n, p) => n + p.rank, 0);
}

const entryOf = (node: Node, entry: number | null): Entry | null =>
  entry === null ? null : (node.entries.find((e) => e.id === entry) ?? null);

/** The highest rank the node takes with this entry, or with any entry when none is named. */
export function maxRank(node: Node, entry: number | null): number {
  const chosen = entryOf(node, entry);
  return chosen ? chosen.maxRanks : Math.max(0, ...node.entries.map((e) => e.maxRanks));
}

/** Why `battlehoned talents save` would refuse these picks, as far as the tree says. */
export function problems(tree: Tree, picks: Picks): string[] {
  const out: string[] = [];
  for (const [key, pick] of Object.entries(picks)) {
    const node = tree.nodes.get(Number(key));
    if (!node) {
      out.push(`Node ${key} is not in this tree.`);
      continue;
    }
    if (pick.entry !== null && !entryOf(node, pick.entry)) out.push(`${node.name}: entry ${pick.entry} is not on this node.`);
    else if (pick.rank > maxRank(node, pick.entry))
      out.push(`${node.name}: rank ${pick.rank} is above its maximum of ${maxRank(node, pick.entry)}.`);
  }
  if (tree.cap !== null && spent(picks) > tree.cap) out.push(`${spent(picks)} points spent; the tree allows ${tree.cap}.`);
  return out;
}

/** One rank more or less on a node, never past the tree's limits. */
export function step(tree: Tree, picks: Picks, nodeId: number, by: 1 | -1): Picks {
  const node = tree.nodes.get(nodeId);
  if (!node) return picks;
  const have = picks[nodeId] ?? { rank: 0, entry: null };
  const entry = have.entry ?? (node.entries.length > 1 ? (node.entries[0]?.id ?? null) : null);
  const rank = have.rank + by;
  if (by === 1) {
    if (rank > maxRank(node, entry) || (tree.cap !== null && spent(picks) >= tree.cap)) return picks;
  }
  return withPick(picks, nodeId, { rank, entry });
}

/** `picks` with this node's pick; a pick of no rank takes the node out. */
function withPick(picks: Picks, nodeId: number, pick: Pick): Picks {
  const others = Object.entries(picks).filter(([key]) => Number(key) !== nodeId);
  return Object.fromEntries(pick.rank > 0 ? [...others, [String(nodeId), pick]] : others);
}

/** The entry a choice node buys; a rank above the new entry's maximum comes down to it. */
export function choose(tree: Tree, picks: Picks, nodeId: number, entry: number): Picks {
  const node = tree.nodes.get(nodeId);
  const have = picks[nodeId];
  if (!node || !have || !entryOf(node, entry)) return picks;
  return withPick(picks, nodeId, { rank: Math.min(have.rank, maxRank(node, entry)), entry });
}

/** The `talents_save` body, or null when the site cannot send these picks under this name. */
export function savePlanBody(tree: Tree, name: string, picks: Picks, replace: boolean): TalentsSavePlan | null {
  const chosen = Object.entries(picks);
  if (!SAVE_NAME.test(name) || !chosen.length || chosen.length > MAX_TALENT_NODES) return null;
  if (problems(tree, picks).length) return null;
  const nodes = chosen
    .map(([key, pick]) => {
      const node = Number(key);
      const several = (tree.nodes.get(node)?.entries.length ?? 0) > 1;
      // A node with one entry uses it; only a choice node names its pick.
      return { node, rank: pick.rank, entry: several ? pick.entry : null };
    })
    .sort((a, b) => a.node - b.node);
  return { name, tree: tree.id, nodes, replace };
}

/** `battlehoned talents save` for the same plan, as words. */
export function saveWords(body: TalentsSavePlan): string[] {
  return [
    ...BATTLEHONED,
    "talents",
    "save",
    `--tree=${body.tree}`,
    ...body.nodes.map((n) => `--rank=${n.node}=${n.rank}`),
    ...body.nodes.filter((n) => n.entry !== null).map((n) => `--entry=${n.node}=${n.entry}`),
    ...(body.replace ? ["--replace"] : []),
    "--",
    body.name,
  ];
}

export interface Difference {
  node: number;
  name: string;
  a: string;
  b: string;
}

function said(node: Node | undefined, pick: Pick | undefined): string {
  if (!pick) return "0";
  const entry = node && node.entries.length > 1 ? entryOf(node, pick.entry) : null;
  return entry ? `${pick.rank} (${entry.name})` : String(pick.rank);
}

/** The nodes two plans rank differently, in node order. */
export function comparePicks(tree: Tree, a: Picks, b: Picks): Difference[] {
  const ids = [...new Set([...Object.keys(a), ...Object.keys(b)].map(Number))].sort((x, y) => x - y);
  const out: Difference[] = [];
  for (const node of ids) {
    const known = tree.nodes.get(node);
    const left = said(known, a[node]);
    const right = said(known, b[node]);
    if (left !== right) out.push({ node, name: known?.name ?? `Node ${node}`, a: left, b: right });
  }
  return out;
}

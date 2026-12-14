import { describe, expect, it } from "vitest";
import { flavorView, issuesView, crashesView, runtimeView, shellWord } from "@/lib/addons";
import { DEMO_REPORTS, groupReports } from "@/lib/addons-data";

const hostileValues: unknown[] = [null, 1, "x", [], {}, [null, 1, "s", [], {}], true, NaN, { length: 3 }, "__proto__"];

function mutate(o: unknown, depth: number, pick: number): unknown {
  if (Array.isArray(o)) return o.map((v, i) => (i % 3 === pick % 3 ? hostileValues[(pick + i) % hostileValues.length] : mutate(v, depth + 1, pick + i)));
  if (o && typeof o === "object") {
    const out: Record<string, unknown> = {};
    let i = 0;
    for (const [k, v] of Object.entries(o)) {
      out[k] = (i + depth + pick) % 4 === 0 ? hostileValues[(pick + i) % hostileValues.length] : mutate(v, depth + 1, pick + i);
      i++;
    }
    return out;
  }
  return o;
}

describe("probe", () => {
  it("survives mutated bodies", () => {
    let fails = 0;
    const msgs = new Set<string>();
    for (let pick = 0; pick < 60; pick++) {
      const reports = DEMO_REPORTS.map((r) => ({ kind: r.kind, body: { ...(mutate(r.body, 0, pick) as object), flavor_folder: (r.body as { flavor_folder: string }).flavor_folder } }));
      for (const f of groupReports(reports)) {
        for (const fn of [flavorView, issuesView, crashesView, runtimeView]) {
          try { fn(f); } catch (e) { fails++; msgs.add(`${fn.name}: ${String(e).slice(0, 120)}`); }
        }
      }
    }
    console.log("FAILS", fails, [...msgs]);
  });
  it("top-level hostile bodies", () => {
    const msgs: string[] = [];
    for (const body of [null, [], "s", 5, { flavor_folder: "_x_" }, { flavor_folder: "_x_", addons: "zz", check: 5, sources: [], sizes: "q" }, { flavor_folder: "_x_", addons: [null, 1, { name: null, path: {} }] }, { flavor_folder: { a: 1 } }, { flavor_folder: "__proto__" }, { flavor_folder: "constructor" }]) {
      for (const kind of ["list", "check", "scan", "crashes", "errors", "usage", "updates", "orphans", "unreadable", "__proto__", "constructor"]) {
        try {
          for (const f of groupReports([{ kind, body }])) { flavorView(f); issuesView(f); crashesView(f); runtimeView(f); }
        } catch (e) { msgs.push(`${kind} ${JSON.stringify(body)}: ${String(e).slice(0, 100)}`); }
      }
    }
    console.log("TOP", msgs);
  });
  it("control characters reach the copied command", () => {
    const evil = "A\u001b[201~\u0015touch /tmp/pwned\n";
    const original = DEMO_REPORTS.find((r) => r.kind === "addons check");
    if (!original) throw new Error("no addons check report");
    const check = JSON.parse(JSON.stringify(original.body)) as { check: { addons: { name: string }[] } };
    const first = check.check.addons[0];
    if (!first) throw new Error("no addon");
    first.name = evil;
    const reports = DEMO_REPORTS.map((r) => (r === original ? { kind: "addons check", body: check } : r));
    const f = groupReports(reports).find((x) => x.flavor === "_forever_");
    if (!f) throw new Error("no _forever_");
    const v = flavorView(f);
    const cmds = JSON.stringify(v).match(/uv run wowlab[^"]*/g) ?? [];
    const bad = cmds.filter((c) => /\\u001b|\\u0015|\\n/.test(c));
    console.log(`CMDS ${bad.length} ${JSON.stringify(bad)}`);
    console.log(JSON.stringify(shellWord(evil)));
    expect(bad).toEqual([]);
  });
});

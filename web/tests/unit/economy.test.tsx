import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { findItems, itemHref, readRef, reportItems, type ItemRef, type ReportItem } from "@/components/economy/history";
import { ItemHistory } from "@/components/economy/ItemHistory";
import { SyncPrices } from "@/components/economy/SyncPrices";
import { marketView } from "@/lib/practice";
import { readPracticeReport } from "@/lib/practice-reports";

import hostileMarket from "../../fixtures/practice/hostile/market-history.json";
import sandboxMarket from "../../fixtures/practice/sandbox/market-history.json";

// The charts are drawn from the `market history` fixtures (M27-16).

function firstRef(list: ReportItem[]): ItemRef {
  const first = list[0];
  if (!first) throw new Error("fixture holds no item");
  return first.ref;
}

function items(row: { body: unknown }) {
  const report = readPracticeReport("market history", row.body);
  if (!report) throw new Error("fixture is not a market history report");
  return reportItems(report, marketView(report));
}

describe("one item's history", () => {
  const sandbox = items(sandboxMarket);

  it("finds an item by its number or key, and in the named book only", () => {
    expect(findItems(sandbox, { item: "2592" }).map((i) => i.ref.item)).toEqual(["2592"]);
    const ref = firstRef(sandbox);
    expect(findItems(sandbox, ref)).toHaveLength(1);
    expect(findItems(sandbox, { ...ref, realm: "Elsewhere" })).toEqual([]);
    expect(findItems(sandbox, { item: "999999" })).toEqual([]);
  });

  it("draws a chart and a table of every day", () => {
    const html = renderToStaticMarkup(<ItemHistory items={sandbox} asked={{ item: "2592" }} />);
    expect(html).toContain('data-testid="item-chart"');
    expect(html).toContain("highest ");
    expect(html).toContain("spark-move spark-down");
    expect(html.match(/<tr>/g)).toHaveLength(16); // the head and 15 days
  });

  it("names the command for an item the synced report does not hold", () => {
    const html = renderToStaticMarkup(<ItemHistory items={sandbox} asked={{ item: "999999" }} />);
    expect(html).toContain('data-testid="item-missing"');
    expect(html).toContain("uv run wowlab market history -- 999999");
    expect(html).not.toContain('data-testid="item-chart"');
  });

  it("reads and writes the item's address", () => {
    const ref = { item: "gr:1:of the Bear", account: "A#1", realm: "R & S" };
    const params = Object.fromEntries(new URL(itemHref(ref), "http://x.test").searchParams);
    expect(readRef(params)).toEqual(ref);
    expect(readRef({ item: ["1", "2"] })).toBeNull();
    expect(readRef({ item: "x".repeat(129) })).toBeNull();
    expect(readRef({ item: "  " })).toBeNull();
  });

  it("applies no control or direction character from a report", () => {
    const hostile = items(hostileMarket);
    const html = renderToStaticMarkup(<ItemHistory items={hostile} asked={firstRef(hostile)} />);
    const shown = html.replace(/href="[^"]*"/g, "");
    expect(shown).not.toMatch(/[\u202e\u0007\u2028]/);
    expect(shown).toContain("U+202E");
  });
});

describe("Sync from Auctionator", () => {
  it("shows the local command while the plan kind is not live", () => {
    const html = renderToStaticMarkup(<SyncPrices />);
    expect(html).toContain("uv run wowlab market sync");
    expect(html).not.toContain('data-testid="apply-on-pc"');
  });
});

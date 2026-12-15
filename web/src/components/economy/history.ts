/**
 * One item's history out of the synced `market history` report (M27-16), as
 * the local Economy tab's Chart does. The report holds the items that moved
 * suddenly (or the ones the player named), so this only picks among those.
 */

import { arr, num, rec, str } from "@/lib/character";
import type { MarketItemView, MarketView } from "@/lib/practice";
import type { MarketHistoryReport } from "@/lib/practice-reports";

/** An item as the page's address names it: a key or item number, and the book. */
export interface ItemRef {
  item: string;
  account?: string;
  realm?: string;
}

/** The longest key or name the local tab takes. */
const REF_MAX = 128;

export function readRef(params: Record<string, string | string[] | undefined>): ItemRef | null {
  const one = (name: string): string | undefined => {
    const v = params[name];
    return typeof v === "string" && v !== "" && v.length <= REF_MAX ? v : undefined;
  };
  const item = one("item")?.trim();
  return item ? { item, account: one("account"), realm: one("realm") } : null;
}

export function itemHref(ref: ItemRef): string {
  const q = new URLSearchParams({ item: ref.item });
  if (ref.account !== undefined) q.set("account", ref.account);
  if (ref.realm !== undefined) q.set("realm", ref.realm);
  return `/economy?${q.toString()}#item-history`;
}

export interface ReportItem {
  book: string;
  ref: ItemRef;
  view: MarketItemView;
  kind: string;
  itemId: number | null;
}

function records(v: unknown): Record<string, unknown>[] {
  return arr(v)
    .filter((x) => typeof x === "object" && x !== null && !Array.isArray(x))
    .map(rec);
}

/** Every item of the report, beside what `marketView` draws of it (same order). */
export function reportItems(report: MarketHistoryReport, view: MarketView): ReportItem[] {
  const out: ReportItem[] = [];
  records(report.books).forEach((book, bi) => {
    records(book.items).forEach((item, ii) => {
      const shown = view.books[bi]?.items[ii];
      if (!shown) return;
      out.push({
        book: view.books[bi]?.name ?? "",
        ref: { item: str(item.key) ?? "", account: str(book.account) ?? "", realm: str(book.realm) ?? "" },
        view: shown,
        kind: str(item.kind) ?? "",
        itemId: num(item.item_id),
      });
    });
  });
  return out;
}

/** `market history`'s own rule: the exact key, or an item number for an item's keys. */
export function findItems(items: readonly ReportItem[], ref: ItemRef): ReportItem[] {
  const number = /^[0-9]+$/.test(ref.item) ? Number(ref.item) : null;
  return items.filter(
    (i) =>
      (ref.account === undefined || i.ref.account === ref.account) &&
      (ref.realm === undefined || i.ref.realm === ref.realm) &&
      (i.ref.item === ref.item ||
        (number !== null && i.itemId === number && ["item", "gear", "gear_suffix"].includes(i.kind))),
  );
}

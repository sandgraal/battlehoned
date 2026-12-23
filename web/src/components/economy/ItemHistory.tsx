import { BATTLEHONED } from "@/lib/command";
import Link from "next/link";

import { LocalCommand } from "@/components/ui/LocalCommand";
import { Panel } from "@/components/ui/Panel";
import { visible } from "@/lib/safetext";

import styles from "./economy.module.css";
import { findItems, itemHref, type ItemRef, type ReportItem } from "./history";
import { PriceChart } from "./PriceChart";

function Found({ found }: { found: ReportItem }) {
  const { view } = found;
  const days = view.days;
  return (
    <section className={styles.found} data-testid="item-found" aria-label={`${view.name} in ${found.book}`}>
      <h3>
        {view.name} in {found.book}: {view.daysKept} kept
      </h3>
      <PriceChart
        points={view.points}
        summary={view.summary}
        dates={[days[days.length - 1]?.date ?? "", days[0]?.date ?? ""]}
      />
      <div className="table-scroll" tabIndex={0} role="region" aria-label={`Each day of ${view.name}`}>
        <table className="table">
          <caption>Each day, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col" className="num">
                Low
              </th>
              <th scope="col" className="num">
                High
              </th>
              <th scope="col" className="num">
                On sale
              </th>
              <th scope="col">Moved</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, i) => (
              <tr key={i}>
                <td>{d.date}</td>
                <td className="num mono">{d.low}</td>
                <td className="num mono">{d.high}</td>
                <td className="num mono">{d.available}</td>
                <td>{d.move}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** One item's history, asked for with a plain form and links, so it needs no script. */
export function ItemHistory({ items, asked }: { items: ReportItem[]; asked: ItemRef | null }) {
  const found = asked ? findItems(items, asked) : [];
  return (
    <Panel id="item-history" title="An item’s history">
      <form method="get" action="/economy" className={styles.ask}>
        <label>
          Item number or Auctionator key{" "}
          <input name="item" type="text" maxLength={128} required autoComplete="off" spellCheck={false} />
        </label>
        <button type="submit" className="button button-ghost">
          Show its history
        </button>
      </form>
      {items.length ? (
        <ul className={styles.items} data-testid="item-links" aria-label="Items in your synced prices">
          {items.map((i, n) => (
            <li key={n}>
              <Link href={itemHref(i.ref)} prefetch={false}>
                Chart of {i.view.name}
              </Link>{" "}
              <span className="muted small">{i.book}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {asked && found.length === 0 ? (
        <div data-testid="item-missing">
          <p>
            <strong>{visible(asked.item)}</strong> is not among your synced prices, which hold the items that moved
            suddenly. To see any other item, on your computer:
          </p>
          <LocalCommand words={[...BATTLEHONED, "market", "history", "--", asked.item]} label="Item history" />
        </div>
      ) : null}
      {found.map((f, i) => (
        <Found key={i} found={f} />
      ))}
    </Panel>
  );
}

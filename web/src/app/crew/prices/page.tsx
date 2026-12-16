import type { Metadata } from "next";

import { bookOfQuery, coin, isoOf } from "@/components/crew/crew";
import { CrewHead, CrewSignedOut, NothingSynced } from "@/components/crew/CrewHead";
import { getPrices } from "@/lib/crew";
import { formatDate } from "@/lib/format";
import { visible } from "@/lib/safetext";

import "../../c/character.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Trade prices" };

/** The prices asked in the Trade channel, never a line's text. */
export default async function PricesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const book = bookOfQuery(await searchParams);
  const got = await getPrices({}, book);
  if (got.kind === "signed-out") return <CrewSignedOut />;
  const prices = got.value;
  return (
    <div data-testid="crew-prices-page">
      <CrewHead title="Trade prices" synced={prices?.syncedAt ?? null} owners={got.owners} book={book} />
      {prices === null ? (
        <NothingSynced what="trade prices" />
      ) : (
        <>
          <p className="small muted">
            {prices.rows.length} prices from {prices.linesKept} Trade lines
            {prices.cut > 0 ? `; ${prices.cut} older ones were left out` : ""}. Who asked is the name the game showed.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table className="table" data-testid="crew-prices">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Side</th>
                  <th scope="col">Price</th>
                  <th scope="col">Who</th>
                  <th scope="col">Times</th>
                  <th scope="col">Last</th>
                </tr>
              </thead>
              <tbody>
                {prices.rows.map((r) => {
                  const iso = isoOf(r.lastAt);
                  return (
                    <tr key={`${r.itemId}-${r.who}-${r.lastAt}`}>
                      <th scope="row">{visible(r.item)}</th>
                      <td>{r.side === "sell" ? "Selling" : r.side === "buy" ? "Buying" : ""}</td>
                      <td>
                        {coin(r.copper)}
                        {r.written && r.copper === null ? ` (${visible(r.written)})` : ""}
                      </td>
                      <td>{visible(r.who)}</td>
                      <td>{r.times}</td>
                      <td>{iso ? <time dateTime={iso}>{formatDate(iso)}</time> : ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

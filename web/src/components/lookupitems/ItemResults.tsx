import { GAMEDATA_CREDIT, type ItemResult } from "@/lib/gamedata";
import { OUTCOME_WORDS } from "@/lib/blizzard";
import { formatDate } from "@/lib/format";

const WORDS = {
  "not-configured": OUTCOME_WORDS["not-configured"],
  busy: OUTCOME_WORDS.busy,
  unavailable: OUTCOME_WORDS.unavailable,
  "unknown-api":
    "Blizzard did not recognise this site's item search for Forever (its data namespace is not confirmed yet). This is the site's problem, not yours; use the search of your PC's game data below, or battlehoned lookup on your computer.",
} as const;

/** The item search's answer: text only, with when it was fetched and Blizzard credited. */
export function ItemResults({ result }: { result: ItemResult | { status: "rate-limited" } }) {
  if (result.status === "rate-limited") {
    return <p role="alert" data-testid="items-rate-limited">Too many searches from this address. Try again in a minute.</p>;
  }
  if (result.status !== "ok") {
    return <p role="alert" data-testid={`items-${result.status}`}>{WORDS[result.status]}</p>;
  }
  const { view } = result;
  return (
    <section aria-label="Items found" data-testid="items-results">
      <p className="small muted" data-testid="items-source">
        {GAMEDATA_CREDIT} Fetched <time dateTime={view.fetchedAt}>{formatDate(view.fetchedAt)}</time>
        {result.cached ? " (kept up to a day)" : ""}.
      </p>
      {view.items.length === 0 ? (
        <p data-testid="items-none">Blizzard has no item with that name. Names are matched in the region&apos;s language.</p>
      ) : (
        <table data-testid="items-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Id</th>
              <th>Quality</th>
              <th>Item level</th>
              <th>Requires level</th>
              <th>Kind</th>
              <th>Slot</th>
            </tr>
          </thead>
          <tbody>
            {view.items.map((i) => (
              <tr key={i.id}>
                <td>
                  {i.wowhead ? (
                    <a href={i.wowhead} rel="noopener noreferrer" target="_blank">
                      {i.name ?? `Item ${i.id}`}
                    </a>
                  ) : (
                    (i.name ?? `Item ${i.id}`)
                  )}
                </td>
                <td>{i.id}</td>
                <td>{i.quality ?? "missing"}</td>
                <td>{i.itemLevel ?? "missing"}</td>
                <td>{i.requiredLevel ?? "missing"}</td>
                <td>{i.itemClass ?? "missing"}</td>
                <td>{i.slot ?? "missing"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

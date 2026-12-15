import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { ItemResults } from "@/components/lookupitems/ItemResults";
import { PcSearch } from "@/components/lookupitems/PcSearch";
import { lookupCredentials } from "@/lib/blizzard";
import { parseItemSearch, searchItems, type ItemResult } from "@/lib/gamedata";
import { getFlavors } from "@/lib/flavors";
import { planSetup } from "@/lib/player";
import { clientKey, lookupLimiter } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Items" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

/** Item search by name through Blizzard's Game Data API, and items, NPCs, quests and objects through your PC (M27-25). */
export default async function ItemsPage({ searchParams }: Props) {
  const sp = await searchParams;
  const input = { region: one(sp.region), text: one(sp.q) };
  const asked = input.text !== undefined;
  const parsed = asked ? parseItemSearch(input) : null;
  let result: ItemResult | { status: "rate-limited" } | null = null;
  if (parsed?.ok && lookupCredentials() !== null) {
    const limit = lookupLimiter.take(clientKey(await headers()), Date.now());
    result = limit.ok ? await searchItems(parsed.query) : { status: "rate-limited" };
  } else if (parsed?.ok) {
    result = { status: "not-configured" };
  }
  const signedIn = (await planSetup()).kind === "on";
  const flavors = signedIn ? await getFlavors() : [];

  return (
    <div data-testid="items-page">
      <h1>Items</h1>
      <p className="muted">Look an item up by name. The site asks Blizzard&apos;s Game Data API; no account is needed.</p>
      <form method="get" action="/lookup/items" data-testid="items-form">
        <label htmlFor="items-region">Region</label>
        <select id="items-region" name="region" defaultValue={input.region ?? "us"}>
          {["us", "eu", "kr", "tw"].map((r) => (
            <option key={r} value={r}>
              {r.toUpperCase()}
            </option>
          ))}
        </select>{" "}
        <label htmlFor="items-q">Item name</label>
        <input id="items-q" name="q" defaultValue={input.text ?? ""} maxLength={60} required />{" "}
        <button type="submit" className="button" data-testid="items-go">
          Search
        </button>
      </form>
      {parsed && !parsed.ok ? (
        <p role="alert" data-testid="items-invalid">
          {parsed.message}
        </p>
      ) : null}
      {result ? <ItemResults result={result} /> : null}

      <h2>Search your PC&apos;s game data</h2>
      {signedIn ? (
        <PcSearch flavors={flavors} />
      ) : (
        <p data-testid="pc-search-signed-out">
          Items, NPCs, quests and objects are searched in the game data on your own computer, so this needs your account.{" "}
          <Link href="/me">Sign in</Link>, or run <code>wowlab lookup</code> there.
        </p>
      )}
    </div>
  );
}

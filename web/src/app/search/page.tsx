import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { PageBanner } from "@/components/Scenery";
import { ItemResults } from "@/components/lookupitems/ItemResults";
import { PcSearch } from "@/components/lookupitems/PcSearch";
import { LookupResultView } from "@/components/readiness/Lookup";
import { SearchBox, type SearchType } from "@/components/search/SearchBox";
import { lookupCharacter, lookupCredentials, OUTCOME_WORDS, parseLookup, type LookupResult } from "@/lib/blizzard";
import { getFlavors } from "@/lib/flavors";
import { parseItemSearch, searchItems, type ItemResult } from "@/lib/gamedata";
import { lookupReadiness, parseBracket } from "@/lib/lookupReadiness";
import { planSetup } from "@/lib/player";
import { clientKey, lookupLimiter } from "@/lib/ratelimit";
import { searchIndex } from "@/lib/searchindex";

import "../c/character.css";
import "../readiness.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Search" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const REGIONS = ["us", "eu", "kr", "tw"];

/**
 * The site's one search (M28-08): the player's own synced data, then what
 * Blizzard's API answers for a character (two names) or an item's name.
 */
export default async function SearchPage({ searchParams }: Props) {
  const sp = await searchParams;
  const query = (one(sp.q) ?? "").slice(0, 60).trim();
  const asked = one(sp.type);
  const type: SearchType = asked === "character" || asked === "item" ? asked : "all";
  const region = REGIONS.includes(one(sp.region) ?? "") ? (one(sp.region) as string) : "us";

  // The lookup reads "First Second" and "First-Second" itself; runs of spaces count as one.
  const who = query && type !== "item" ? parseLookup({ region, name: query.replace(/\s+/g, " ") }) : null;
  const what = query && type !== "character" ? parseItemSearch({ region, text: query }) : null;
  const configured = lookupCredentials() !== null;
  const key = clientKey(await headers());
  const allowed = () => lookupLimiter.take(key, Date.now()).ok;

  let character: LookupResult | { status: "rate-limited" } | null = null;
  let items: ItemResult | { status: "rate-limited" } | null = null;
  if (configured && who?.ok) character = allowed() ? await lookupCharacter(who.query) : { status: "rate-limited" };
  if (what?.ok) {
    if (!configured) items = { status: "not-configured" };
    else items = allowed() ? await searchItems(what.query) : { status: "rate-limited" };
  }
  const signedIn = (await planSetup()).kind === "on";
  const flavors = signedIn ? await getFlavors() : [];

  return (
    <div data-testid="search-page">
      <PageBanner name="banner-search" />
      <h1>Search</h1>
      <SearchBox key={`${query}\u0000${type}\u0000${region}`} entries={await searchIndex()} query={query} type={type} region={region} />

      {!query ? (
        <p className="small muted">
          No account is needed to look a character or an item up.{" "}
          <Link href="/search/example">See what a character lookup shows</Link>.
        </p>
      ) : null}

      {type === "character" && query && !who?.ok ? (
        <p role="alert" data-testid="search-invalid">
          Give both of the character&apos;s names, letters only, such as First Second or First-Second.
        </p>
      ) : null}
      {type === "item" && what && !what.ok ? (
        <p role="alert" data-testid="search-invalid">
          {what.message}
        </p>
      ) : null}

      {who?.ok ? (
        <section className="char-page" aria-label="Character on Blizzard" data-testid="search-character">
          <h2>Character on Blizzard</h2>
          {!configured ? (
            <p data-testid="lookup-not-configured">
              {OUTCOME_WORDS["not-configured"]} <Link href="/search/example">See an example answer</Link>.
            </p>
          ) : character?.status === "rate-limited" ? (
            <p role="alert">Too many lookups from your address. Try again in a minute.</p>
          ) : character && character.status !== "ok" ? (
            <p data-testid={`lookup-${character.status}`}>{OUTCOME_WORDS[character.status]}</p>
          ) : character?.status === "ok" ? (
            <LookupResultView
              view={character.view}
              cached={character.cached}
              readiness={lookupReadiness(character.view, parseBracket(one(sp.bracket)))}
              bracketHref={(b) =>
                `/search?${new URLSearchParams({ q: query, type: "character", region, bracket: String(b) }).toString()}`
              }
            />
          ) : null}
        </section>
      ) : null}

      {items ? (
        <section aria-label="Items on Blizzard">
          <h2>Items</h2>
          <ItemResults result={items} />
        </section>
      ) : null}

      <details className="backup-fold" data-testid="search-pc" open={type === "item"}>
        <summary>Items, NPCs, quests and objects in your PC&apos;s game data</summary>
        {signedIn ? (
          <PcSearch key={query} flavors={flavors} initial={query} />
        ) : (
          <>
          <p data-testid="pc-search-signed-out">
            These are searched in the game data on your own computer, so this needs your account.{" "}
            <Link href="/me">Sign in</Link> and set up the companion.
          </p>
          <details className="backup-fold">
            <summary>Advanced: from a terminal</summary>
            <p className="small">
              <code>battlehoned lookup</code>
            </p>
          </details>
          </>
        )}
      </details>
    </div>
  );
}

import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { SignInButton } from "@/components/account/SignIn";
import { LookupResultView } from "@/components/readiness/Lookup";
import { SetupNote } from "@/components/ui/SetupNote";
import { parseLookup } from "@/lib/blizzard";
import { gatedLookup, LISTED_WORDS, listedKey } from "@/lib/listed";
import { lookupReadiness, parseBracket } from "@/lib/lookupReadiness";
import { clientKey } from "@/lib/ratelimit";
import { getRoster } from "@/lib/roster";

import "../../../../c/character.css";
import "../../../../readiness.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Listed character" };

interface Props {
  params: Promise<{ region: string; name: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * A character Blizzard lists for the player's account and no computer has
 * synced (M30-01): its public profile, gear and, where the site's table
 * covers it, readiness, through the same lookup and views as Search. Only a
 * name in the player's own `bnet_listed` rows is looked up here.
 */
export default async function ListedCharacterPage({ params, searchParams }: Props) {
  const p = await params;
  const sp = await searchParams;
  const region = decodeURIComponent(p.region).toLowerCase();
  const name = decodeURIComponent(p.name);
  const parsed = parseLookup({ region, name });
  if (!parsed.ok) notFound();

  const roster = await getRoster();
  if (roster.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Listed character</h1>
        <p>Sign in to see the characters Blizzard lists for you.</p>
        <SignInButton />
      </div>
    );
  }
  const key = listedKey({ region, name: `${parsed.query.first} ${parsed.query.second}` });
  const card = (roster.listed ?? []).find((c) => listedKey(c) === key);
  if (!card) {
    // Synced since: its own page has more.
    const synced = roster.synced.find((c) => `${c.region}/${c.name.toLowerCase()}` === key);
    if (synced) redirect(`/c/${synced.id}`);
    notFound();
  }

  const result = await gatedLookup({ key: clientKey(await headers()) })(parsed.query);
  const readiness =
    result.status === "ok" ? lookupReadiness(result.view, parseBracket(typeof sp.bracket === "string" ? sp.bracket : undefined)) : null;
  // Where the readiness block offers the setup button itself, the page does not offer it twice.
  const offered = readiness?.status === "ready" && readiness.view.slots.some((s) => s.unscored !== null);
  const base = `/characters/listed/${encodeURIComponent(card.region)}/${encodeURIComponent(card.name)}`;
  return (
    <div className="char-page" data-testid="listed-page">
      <p className="small">
        <Link href="/characters">← My characters</Link>
      </p>
      {result.status !== "ok" ? <h1>{card.name}</h1> : null}
      {result.status === "ok" && readiness ? (
        <LookupResultView
          heading="h1"
          ownCharacter
          view={result.view}
          cached={result.cached}
          readiness={readiness}
          bracketHref={(b) => `${base}?bracket=${b}`}
        />
      ) : (
        result.status !== "ok" && <p data-testid={`lookup-${result.status}`}>{LISTED_WORDS[result.status]}</p>
      )}
      {offered ? null : (
        <SetupNote adds="Setting up the companion adds this character's gear history, talents, matches and backups, and installs the lab-addon." />
      )}
    </div>
  );
}

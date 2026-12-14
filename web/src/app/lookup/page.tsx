import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { LookupForm, LookupResultView } from "@/components/readiness/Lookup";
import { lookupCharacter, lookupCredentials, OUTCOME_WORDS, parseLookup, type LookupResult } from "@/lib/blizzard";
import { lookupReadiness, parseBracket } from "@/lib/lookupReadiness";
import { clientKey, lookupLimiter } from "@/lib/ratelimit";

import "../c/character.css";
import "../readiness.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Look up a character" };

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function one(v: string | string[] | undefined): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** The no-account lookup (M26-10): region and the character's two names, answered from Blizzard's API. */
export default async function LookupPage({ searchParams }: Props) {
  const sp = await searchParams;
  const input = { region: one(sp.region), name: one(sp.name), realm: one(sp.realm) };
  const asked = input.region !== undefined || input.name !== undefined || input.realm !== undefined;
  const configured = lookupCredentials() !== null;
  const parsed = asked ? parseLookup(input) : null;

  let result: LookupResult | { status: "rate-limited" } | null = null;
  if (configured && parsed?.ok) {
    const limit = lookupLimiter.take(clientKey(await headers()), Date.now());
    result = limit.ok ? await lookupCharacter(parsed.query) : { status: "rate-limited" };
  }

  return (
    <div className="char-page" data-testid="lookup-page">
      <h1>Look up a character</h1>
      <p className="muted">
        Give the region and the character&apos;s first and second name. The site asks
        Blizzard&apos;s profile API for the public profile and what the character wears. No account
        needed.
      </p>

      {!configured ? (
        <p className="lookup-message" data-testid="lookup-not-configured">
          {OUTCOME_WORDS["not-configured"]} <Link href="/lookup/example">See an example answer</Link>.
        </p>
      ) : null}

      <LookupForm region={input.region} name={input.name} realm={input.realm} />

      {parsed && !parsed.ok ? (
        <p className="lookup-message" role="alert" data-testid="lookup-invalid">
          {parsed.message}
        </p>
      ) : null}

      {result?.status === "rate-limited" ? (
        <p className="lookup-message" role="alert" data-testid="lookup-rate-limited">
          Too many lookups from your address. Try again in a minute.
        </p>
      ) : result && result.status !== "ok" ? (
        <p className="lookup-message" role="alert" data-testid={`lookup-${result.status}`}>
          {OUTCOME_WORDS[result.status]}
        </p>
      ) : result?.status === "ok" && parsed?.ok ? (
        <LookupResultView
          view={result.view}
          cached={result.cached}
          readiness={lookupReadiness(result.view, parseBracket(one(sp.bracket)))}
          bracketHref={(b) => {
            const q = new URLSearchParams({
              region: parsed.query.region,
              name: parsed.query.first,
              realm: parsed.query.second,
              bracket: String(b),
            });
            return `/lookup?${q.toString()}`;
          }}
        />
      ) : null}
    </div>
  );
}

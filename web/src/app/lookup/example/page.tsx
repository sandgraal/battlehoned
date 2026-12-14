import type { Metadata } from "next";
import Link from "next/link";

import { LookupResultView } from "@/components/readiness/Lookup";
import { lookupView } from "@/lib/blizzard";
import { lookupReadiness, parseBracket } from "@/lib/lookupReadiness";

import equipment from "../../../../fixtures/blizzard/equipment.json";
import media from "../../../../fixtures/blizzard/character-media.json";
import profile from "../../../../fixtures/blizzard/profile.json";

import "../../c/character.css";
import "../../readiness.css";

export const metadata: Metadata = { title: "Lookup: an example answer" };

// The time the example says it was fetched: fixed, so the page does not pretend to be live.
const EXAMPLE_FETCHED_AT = "2026-12-14T12:00:00.000Z";

/**
 * What a lookup shows, drawn from the constructed answers in
 * fixtures/blizzard/ through the same mapper as a live lookup, so a visitor
 * can see it before the site's API client exists. It asks Blizzard nothing.
 */
interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function LookupExamplePage({ searchParams }: Props) {
  const sp = await searchParams;
  const read = lookupView(
    { region: "us", first: "Sandgraal", second: "Rizzen" },
    { profile, equipment, media },
    EXAMPLE_FETCHED_AT,
  );
  // The example's portrait address is made up, so it is not loaded.
  const view = { ...read, portrait: null };
  return (
    <div className="char-page" data-testid="lookup-example">
      <p className="small">
        <Link href="/lookup">← Back to the lookup</Link>
      </p>
      <h1>An example answer</h1>
      <p className="lookup-message" data-testid="lookup-example-note">
        This is not a real fetch: it is an answer made up in the shape Blizzard&apos;s API
        documents, to show what a lookup looks like. Fields the API leaves out are shown as
        missing, as a real lookup shows them.
      </p>
      <LookupResultView
        view={view}
        cached={false}
        readiness={lookupReadiness(view, parseBracket(typeof sp.bracket === "string" ? sp.bracket : undefined))}
        bracketHref={(b) => `/lookup/example?bracket=${b}`}
      />
    </div>
  );
}

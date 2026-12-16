import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { SignInButton } from "@/components/account/SignIn";
import { OpponentBook } from "@/components/opponents/OpponentBook";
import { characterName } from "@/components/practice/Subhead";
import { PageBanner } from "@/components/Scenery";
import { getOpponentBook } from "@/lib/opponents";

import "../../character.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Opponents" };

/** The player's record against each opponent. Signed in only, and never public. */
export default async function OpponentsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const result = await getOpponentBook(id);
  if (result.kind === "not-found") notFound();
  if (result.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Opponents</h1>
        <p>Your opponent book is private to you. Sign in to see it.</p>
        <SignInButton />
      </div>
    );
  }
  const name = await characterName(id);

  return (
    <div data-testid="opponents-page">
      <PageBanner name="rune-hall" />
      <header className="page-head sub-head">
        <p className="private-note" data-testid="private-note">
          <span aria-hidden="true">🔒</span> Only you see this page.
          {result.demo ? " In this preview its opponents are made up." : null}
        </p>
        <h1>
          Opponents
          {name ? <span className="sub-name"> · {name}</span> : null}
        </h1>
        <nav className="char-jump" aria-label="Character">
          <Link href={`/c/${id}`}>← Character</Link>
        </nav>
      </header>
      <OpponentBook {...result} />
    </div>
  );
}

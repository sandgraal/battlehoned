import type { Metadata } from "next";
import Link from "next/link";

import { LivePanel } from "@/components/live/LivePanel";
import { PrepPanel } from "@/components/live/Prep";
import { getMatchBook } from "@/lib/matchbook";
import { prepView } from "@/lib/prep";

import { liveFeed } from "./data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Live" };

export default async function LivePage() {
  const got = await liveFeed();
  if (got.kind === "signed-out") {
    return (
      <div className="page-head" data-testid="signed-out">
        <h1>Live</h1>
        <p>
          Your latest match is private to you. <Link href="/me">Sign in</Link> to see it.
        </p>
      </div>
    );
  }
  const { recap, match } = got.feed;
  const who = got.feed.recapCharacter ?? got.feed.matchCharacter ?? null;
  // The prep is extra: the live view stays up when the history cannot be read.
  const book = who ? await getMatchBook(who).catch(() => null) : null;
  const onScreen = (recap.kind === "ok" ? recap.match?.zone : null) ?? match?.map ?? null;
  return (
    <>
      <div className="page-head">
        <h1>Live</h1>
        <p className="muted small" data-testid="private-note">
          Only you see this page.{got.demo ? " In this preview it shows demo data." : ""}
        </p>
      </div>
      <LivePanel initial={got.feed} />
      {who && book?.kind === "ok" ? (
        <PrepPanel id={who} prep={prepView(book.matches, book.deaths)} map={onScreen} />
      ) : null}
    </>
  );
}

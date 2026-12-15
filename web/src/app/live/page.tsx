import type { Metadata } from "next";
import Link from "next/link";

import { LivePanel } from "@/components/live/LivePanel";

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
  return (
    <>
      <div className="page-head">
        <h1>Live</h1>
        <p className="muted small" data-testid="private-note">
          Only you see this page.{got.demo ? " In this preview it shows demo data." : ""}
        </p>
      </div>
      <LivePanel initial={got.feed} />
    </>
  );
}

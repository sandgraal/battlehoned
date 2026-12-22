import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { PublicRecapView } from "@/components/PublicRecapView";
import { dataSource } from "@/lib/data";
import { formatNumber, resultLabel } from "@/lib/format";
import { siteOrigin } from "@/lib/origin";
import { SITE_NAME } from "@/lib/site";

export const dynamic = "force-dynamic";

interface Props {
  params: Promise<{ id: string }>;
}

async function origin(): Promise<string | null> {
  return siteOrigin(process.env, await headers());
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const recap = await dataSource().getPublicRecap(id);
  if (!recap) return { title: "Recap not found" };
  const title = `${resultLabel(recap.result)} in ${recap.map}`;
  // The card text holds the player's own figures only, like the page.
  const description =
    `${recap.player.name ?? "An unclaimed character"}: ${formatNumber(recap.stats.damage)} damage, ` +
    `${formatNumber(recap.stats.healing)} healing, ${recap.stats.killing_blows} killing blows, ` +
    `${recap.stats.deaths} deaths.`;
  const base = await origin();
  return {
    title,
    description,
    ...(base
      ? {
          metadataBase: new URL(base),
          openGraph: { siteName: SITE_NAME, title, description, url: `/r/${recap.match_id}`, type: "article" },
        }
      : {}),
  };
}

export default async function RecapPage({ params }: Props) {
  const { id } = await params;
  const recap = await dataSource().getPublicRecap(id);
  if (!recap) notFound();
  const base = await origin();
  const shareUrl = base ? `${base}/r/${encodeURIComponent(recap.match_id)}` : null;
  return (
    <>
      <PublicRecapView recap={recap} />
      {shareUrl ? (
        <section className="panel share" aria-labelledby="share">
          <h2 id="share">Share this recap</h2>
          <p className="muted small">
            Anyone with the link sees your own figures and the class counts above, never another
            player&apos;s name.
          </p>
          <input
            className="share-url"
            readOnly
            value={shareUrl}
            aria-label="Link to this recap"
            data-testid="share-url"
          />
        </section>
      ) : null}
    </>
  );
}

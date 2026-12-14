import { ImageResponse } from "next/og";

import { CARD_SIZE, MissingCardImage, ShareCardImage } from "@/components/ShareCardImage";
import { dataSource } from "@/lib/data";
import { shareCard } from "@/lib/sharecard";
import { SITE_NAME } from "@/lib/site";

// The share card for Discord and other link previews (M26-08). Rendered per
// request, so the final recap replaces the provisional one here as it does on
// the page. The font is the one inside next/og; nothing is fetched (see
// `cardText` in lib/sharecard.ts).

export const dynamic = "force-dynamic";
export const alt = "A battleground recap: the player's own figures";
export const size = CARD_SIZE;
export const contentType = "image/png";

interface Props {
  params: Promise<{ id: string }>;
}

export default async function Image({ params }: Props) {
  const { id } = await params;
  // The public recap only: the shape that holds no opponent or killer name.
  const recap = await dataSource().getPublicRecap(id);
  if (!recap) {
    return new ImageResponse(<MissingCardImage siteName={SITE_NAME} />, {
      ...CARD_SIZE,
      status: 404,
    });
  }
  return new ImageResponse(<ShareCardImage card={shareCard(recap)} />, {
    ...CARD_SIZE,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * What `/live` polls (M27-11): the player's own newest match and recap, read
 * with the session cookie on the server, so no token reaches the browser.
 */

import { liveFeed } from "../data";

export const dynamic = "force-dynamic";

const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET(): Promise<Response> {
  try {
    const got = await liveFeed();
    if (got.kind === "signed-out") return Response.json({ error: "signed-out" }, { status: 401, headers: HEADERS });
    return Response.json(got.feed, { headers: HEADERS });
  } catch (e) {
    console.error("live feed:", e instanceof Error ? e.message : "failed");
    return Response.json({ error: "unavailable" }, { status: 502, headers: HEADERS });
  }
}

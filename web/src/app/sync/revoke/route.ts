import { handleRevoke } from "@/components/sync/revoke";

// Remove one of the player's computers (M26-39): see components/sync/revoke.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleRevoke(request);
}

import { handlePurge } from "@/lib/authRoutes";

// The daily 30-day purge of Battle.net listings (M26-09): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handlePurge(request);
}

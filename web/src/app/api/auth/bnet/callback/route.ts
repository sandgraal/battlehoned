import { after } from "next/server";

import { handleCallback } from "@/lib/authRoutes";

// Battle.net sign-in, step 2 (M26-09): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleCallback(request, { later: after });
}

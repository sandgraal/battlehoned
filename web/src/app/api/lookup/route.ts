import { handleLookup } from "@/lib/lookupRoute";

// The no-account lookup as JSON (M26-10): see src/lib/lookupRoute.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleLookup(request);
}

import { handlePurgeArt } from "@/lib/authRoutes";

// The daily sweep of art files whose account is gone (M27-31): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handlePurgeArt(request);
}

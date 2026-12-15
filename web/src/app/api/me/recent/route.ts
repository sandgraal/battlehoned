import { handleRecent } from "@/lib/authRoutes";

// The live list's poll (M27-30): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleRecent(request);
}

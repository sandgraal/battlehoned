import { handleLoginCode } from "@/lib/authRoutes";

// A one-time code for `battlehoned sync login` (M26-35): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleLoginCode(request);
}

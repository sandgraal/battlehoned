import { handleSignOut } from "@/lib/authRoutes";

// Sign out (M26-09): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleSignOut(request);
}

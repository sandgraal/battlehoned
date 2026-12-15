import { handleDeleteAccount } from "@/lib/authRoutes";

// Unlink Battle.net / delete the account (M26-09): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleDeleteAccount(request);
}

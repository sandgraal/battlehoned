import { handleDeleteAccount } from "@/lib/authRoutes";

// Unlink Battle.net (M26-09): the same act as deleting the account, because
// Blizzard's terms ask for the player's data to go on de-link.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleDeleteAccount(request);
}

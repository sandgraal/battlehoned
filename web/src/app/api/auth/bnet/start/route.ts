import { handleStart } from "@/lib/authRoutes";

// Battle.net sign-in, step 1 (M26-09): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Response {
  return handleStart(request);
}

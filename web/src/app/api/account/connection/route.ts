import { handleConnection } from "@/lib/authRoutes";

// Has a computer connected yet (M30-03): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return handleConnection(request);
}

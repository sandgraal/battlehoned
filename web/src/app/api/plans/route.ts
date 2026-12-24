import { handleQueuePlan, handleReadPlan } from "@/lib/authRoutes";

// Apply on my PC (M26-16, M27-30): see src/lib/authRoutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleQueuePlan(request);
}

export function GET(request: Request): Promise<Response> {
  return handleReadPlan(request);
}

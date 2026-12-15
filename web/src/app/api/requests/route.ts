import { handleQueueRequest, handleReadRequest } from "@/lib/requestRoutes";

// Read requests (M27-24 to M27-26): see src/lib/requestRoutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleQueueRequest(request);
}

export function GET(request: Request): Promise<Response> {
  return handleReadRequest(request);
}

import { handlePin } from "@/lib/artroutes";

// Pin a picture (M27-06): see src/lib/artroutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handlePin(request);
}

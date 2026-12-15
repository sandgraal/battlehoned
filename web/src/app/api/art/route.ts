import { handleUpload } from "@/lib/artroutes";

// Your own pictures (M27-06): see src/lib/artroutes.ts.
export const dynamic = "force-dynamic";

export function POST(request: Request): Promise<Response> {
  return handleUpload(request);
}

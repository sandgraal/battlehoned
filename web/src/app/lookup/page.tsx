import { redirect } from "next/navigation";

import { searchFromLookup } from "@/lib/lookupRedirect";

interface Props {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** The old address of the character lookup: Search does it now (M28-12). */
export default async function LookupPage({ searchParams }: Props) {
  redirect(searchFromLookup(await searchParams));
}

import Link from "next/link";

import { HisLine } from "@/components/HisLine";

export default function NotFound() {
  return (
    <div className="page-head" data-testid="not-found">
      {/* eslint-disable-next-line @next/next/no-img-element -- the site's own picture */}
      <img className="art-empty" src="/art/error-404.webp" alt="A rope bridge ending in mid-air over a misty gorge" width={160} height={160} />
      <h1>Not found</h1>
      <p className="muted">There is no recap or page at this address.</p>
      <HisLine line="notFound" />
      <p>
        <Link href="/" prefetch={false}>Back to the start</Link>
      </p>
    </div>
  );
}

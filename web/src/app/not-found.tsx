import Link from "next/link";

export default function NotFound() {
  return (
    <div className="page-head" data-testid="not-found">
      <h1>Not found</h1>
      <p className="muted">There is no recap or page at this address.</p>
      <p>
        <Link href="/">Back to the start</Link>
      </p>
    </div>
  );
}

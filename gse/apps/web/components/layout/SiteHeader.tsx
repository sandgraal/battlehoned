import Link from "next/link";

/**
 * The persistent global navigation shell (M9-04). Rendered once in the root
 * layout so every page — the landing page and `/workspace` alike — carries a
 * link home and a link to the workspace. A server component: it is static and
 * ships no JavaScript.
 *
 * The copy here makes no capability claim; it is only wayfinding.
 */
export function SiteHeader() {
  return (
    <header className="border-b border-line bg-surface">
      <nav
        aria-label="Primary"
        className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-5 py-3 sm:px-8"
      >
        <Link href="/" className="text-sm font-semibold tracking-tight text-fg hover:text-accent">
          GSE-Architect
        </Link>
        <ul className="flex items-center gap-1 text-sm">
          <li>
            <Link
              href="/"
              className="inline-flex items-center rounded-md px-3 py-1.5 font-medium text-fg-muted hover:bg-background hover:text-fg"
            >
              Home
            </Link>
          </li>
          <li>
            <Link
              href="/workspace"
              className="inline-flex items-center rounded-md px-3 py-1.5 font-medium text-fg-muted hover:bg-background hover:text-fg"
            >
              Workspace
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}

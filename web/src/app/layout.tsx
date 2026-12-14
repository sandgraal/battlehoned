import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { DemoBanner } from "@/components/DemoBanner";
import { SiteFooter } from "@/components/SiteFooter";
import { DEMO_CHARACTER } from "@/lib/characters";
import { dataSource } from "@/lib/data";
import { SITE_NAME } from "@/lib/site";

import "./globals.css";

// Quiet launch: no page is indexed or followed, whatever it sets for itself.
// robots.ts disallows every path, and next.config.ts sends X-Robots-Tag too.
export const metadata: Metadata = {
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: "Every battleground you play, recapped automatically.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  referrer: "strict-origin-when-cross-origin",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0d0f14",
  colorScheme: "dark",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const demo = dataSource().mode === "demo";
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="wrap header-row">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                ⚔
              </span>
              {SITE_NAME}
            </Link>
            <nav aria-label="Site">
              <Link href="/me">My matches</Link>
              <Link href="/lookup">Lookup</Link>
              {demo ? <Link href={`/c/${DEMO_CHARACTER}`}>Character</Link> : null}
              <Link href="/addons">Addons</Link>
              {demo ? <Link href="/economy">Economy</Link> : null}
              {demo ? <Link href="/backups">Backups</Link> : null}
              <Link href="/privacy">Privacy</Link>
            </nav>
          </div>
        </header>
        {demo ? <DemoBanner /> : null}
        <main id="main" className="wrap">
          {children}
        </main>
        <SiteFooter />
      </body>
    </html>
  );
}

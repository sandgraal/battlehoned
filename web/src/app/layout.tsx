import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { DemoBanner } from "@/components/DemoBanner";
import { SiteFooter } from "@/components/SiteFooter";
import { SectionTabs, ShellProvider, SiteNav } from "@/components/SiteNav";
import { demoRoster } from "@/lib/characters";
import { dataSource } from "@/lib/data";
import { SITE_NAME } from "@/lib/site";

import "./fonts.css";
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
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0d1015" },
    { media: "(prefers-color-scheme: light)", color: "#fbfaf6" },
  ],
  colorScheme: "dark light",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const demo = dataSource().mode === "demo";
  const shell = demo ? { signedIn: false, characters: demoRoster() } : null;
  return (
    <html lang="en">
      <body>
        <ShellProvider demo={shell}>
          <a className="skip" href="#main">
            Skip to content
          </a>
          {/* The owner's own picture, behind the page (public/art/README.md). */}
          <div className="art-ground" aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element -- a fixed backdrop, one file as made */}
            <img src="/art/dragon-keep.webp" alt="" decoding="async" fetchPriority="low" />
          </div>
          <header className="site-header">
            <div className="wrap header-row">
              <Link href="/" className="brand">
                <svg className="mark" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" focusable="false">
                  <path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z" />
                </svg>
                {SITE_NAME}
              </Link>
              <SiteNav />
            </div>
          </header>
          {demo ? <DemoBanner /> : null}
          <main id="main" className="wrap">
            <SectionTabs />
            {children}
          </main>
          <SiteFooter />
        </ShellProvider>
      </body>
    </html>
  );
}

import { themeCustomProperties } from "@gse/ui-tokens";
import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";

import { SiteHeader } from "@/components/layout/SiteHeader";

import "./globals.css";

export const metadata: Metadata = {
  title: "GSE-Architect",
  description:
    "Build, validate and export Gnome Sequencer Enhanced macros for World of Warcraft, with the step count and the exact lines before you paste them in game.",
};

export const viewport: Viewport = {
  colorScheme: "dark",
  themeColor: "#0B0D10",
};

/**
 * Colours are declared once, in `@gse/ui-tokens`, and applied to the document
 * element as custom properties. The package's contrast test grades exactly
 * these values. Set as a style object rather than an injected stylesheet so
 * nothing in this app writes raw HTML.
 */
const themeProperties = themeCustomProperties() as CSSProperties;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" style={themeProperties}>
      <body className="min-h-screen bg-background font-sans text-fg antialiased">
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}

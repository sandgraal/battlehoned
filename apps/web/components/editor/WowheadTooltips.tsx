"use client";

import Script from "next/script";

import { WOWHEAD_TOOLTIP_CONFIG, WOWHEAD_TOOLTIP_SRC } from "@gse/wow-data";

/**
 * Loads the official Wowhead tooltip widget so spell anchors ({@link SpellField})
 * are iconised (the icon drawn in front of the link) and tooltipped, keyed by
 * spell id. This is the app's sanctioned icon path: the committed data holds a
 * spell's icon FileDataID but no icon *name*, so no offline image URL exists
 * (`packages/wow-data/src/icon-attribution.ts`, `docs/DATA_SOURCES.md` →
 * "Wowhead tooltips"; `.claude/rules/web.md`, "Wowhead tooltips only through
 * the official tooltip script with attribution, linked by spell id").
 *
 * The loader is loaded from its documented `src`, unmodified, and its config is
 * set verbatim from the single source of truth in `@gse/wow-data`. It degrades
 * gracefully: without it (offline, or the script blocked) the anchor still
 * shows the resolved spell name — only the icon image needs the network. The
 * plain-text Wowhead credit is shown next to each resolved spell in
 * {@link SpellField}.
 */
export function WowheadTooltips() {
  return (
    <>
      <Script id="wowhead-tooltip-config" strategy="lazyOnload">
        {`window.whTooltips = ${JSON.stringify(WOWHEAD_TOOLTIP_CONFIG)};`}
      </Script>
      <Script id="wowhead-tooltip-loader" src={WOWHEAD_TOOLTIP_SRC} strategy="lazyOnload" />
    </>
  );
}

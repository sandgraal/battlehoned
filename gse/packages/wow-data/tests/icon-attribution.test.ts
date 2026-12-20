/**
 * Icon resolution + Wowhead tooltip attribution (M3-05).
 *
 * These prove the acceptance criteria without a network call and without a
 * committed image asset:
 *  - a known spell id resolves to its icon FileDataID via the merged M3-02
 *    resolver, and produces the Wowhead attribution string/markup;
 *  - the tooltip loader we emit is the unmodified documented snippet;
 *  - no Blizzard image asset is committed under this package;
 *  - the module does no network I/O (it emits strings; it imports no fetcher).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  createSpellResolver,
  resolveSpellIcon,
  WOWHEAD_ATTRIBUTION_TEXT,
  WOWHEAD_SPELL_URL_BASE,
  WOWHEAD_TOOLTIP_CONFIG,
  WOWHEAD_TOOLTIP_SCRIPT,
  WOWHEAD_TOOLTIP_SRC,
  wowheadSpellLink,
  wowheadSpellUrl,
} from "@gse/wow-data";
import { describe, expect, it } from "vitest";

// Retribution Paladin anchors, corroborated in docs/DATA_SOURCES.md. The icon
// FileDataID for Templar's Verdict is SpellMisc.SpellIconFileDataID 461860,
// verified there against ManifestInterfaceData (461860 → Spell_Paladin_templarsverdict).
const TEMPLARS_VERDICT = 85256;
const TEMPLARS_VERDICT_ICON = 461860;

const resolver = createSpellResolver(); // CURRENT_GAME_VERSION

describe("resolveSpellIcon — a known spell id → icon FileDataID + attribution", () => {
  it("resolves the icon FileDataID via the merged resolver and produces attribution markup", () => {
    const resolved = resolveSpellIcon(resolver, TEMPLARS_VERDICT);
    expect(resolved).toBeDefined();

    // The icon FileDataID comes straight through the M3-02 resolver — a fileID,
    // never a URL.
    expect(resolved!.iconFileId).toBe(TEMPLARS_VERDICT_ICON);
    expect(resolved!.iconFileId).toBe(resolver.iconOf(TEMPLARS_VERDICT));
    expect(Number.isInteger(resolved!.iconFileId)).toBe(true);

    // Something displayable: an external Wowhead render URL keyed by spell id,
    // and anchor markup the tooltip widget iconises + renders.
    expect(resolved!.wowheadUrl).toBe(`https://www.wowhead.com/spell=${TEMPLARS_VERDICT}`);
    expect(resolved!.linkMarkup).toBe(
      `<a href="https://www.wowhead.com/spell=${TEMPLARS_VERDICT}">Templar&#39;s Verdict</a>`,
    );

    // The attribution string the terms call for.
    expect(resolved!.attribution).toBe(WOWHEAD_ATTRIBUTION_TEXT);
    expect(resolved!.attribution).toMatch(/Wowhead/);
  });

  it("labels the anchor with the version's display name, HTML-escaped", () => {
    // Templar's Verdict carries an apostrophe; it must be escaped, not raw.
    const resolved = resolveSpellIcon(resolver, TEMPLARS_VERDICT)!;
    expect(resolved.linkMarkup).toContain("Templar&#39;s Verdict");
    expect(resolved.linkMarkup).not.toContain("Templar's Verdict");
  });

  it("returns undefined for an id the version holds no icon for (never guesses)", () => {
    expect(resolveSpellIcon(resolver, 999_999_999)).toBeUndefined();
    expect(resolver.iconOf(999_999_999)).toBeUndefined();
  });
});

describe("Wowhead attribution constants and helpers", () => {
  it("emits the unmodified documented tooltip loader (terms require it unmodified)", () => {
    // Verbatim from wowhead.com/tooltips (docs/DATA_SOURCES.md, 2026-09-13).
    expect(WOWHEAD_TOOLTIP_SCRIPT).toBe(
      "<script>const whTooltips = {colorLinks: true, iconizeLinks: true, renameLinks: true};</script>\n" +
        '<script src="https://wow.zamimg.com/js/tooltips.js"></script>',
    );
    // iconizeLinks is what draws the icon; it must stay on.
    expect(WOWHEAD_TOOLTIP_SCRIPT).toContain("iconizeLinks: true");
  });

  it("exposes the loader src and config as the same values the snippet embeds", () => {
    // A web client that loads the loader itself (next/script) uses these; they
    // are the two halves of WOWHEAD_TOOLTIP_SCRIPT, so keep them in step.
    expect(WOWHEAD_TOOLTIP_SRC).toBe("https://wow.zamimg.com/js/tooltips.js");
    expect(WOWHEAD_TOOLTIP_SCRIPT).toContain(`src="${WOWHEAD_TOOLTIP_SRC}"`);
    expect(WOWHEAD_TOOLTIP_CONFIG).toEqual({
      colorLinks: true,
      iconizeLinks: true,
      renameLinks: true,
    });
    expect(WOWHEAD_TOOLTIP_CONFIG.iconizeLinks).toBe(true); // draws the icon
    for (const key of Object.keys(WOWHEAD_TOOLTIP_CONFIG)) {
      expect(WOWHEAD_TOOLTIP_SCRIPT).toContain(`${key}: true`);
    }
  });

  it("builds a Wowhead spell URL from an id", () => {
    expect(wowheadSpellUrl(TEMPLARS_VERDICT)).toBe(`${WOWHEAD_SPELL_URL_BASE}${TEMPLARS_VERDICT}`);
    expect(wowheadSpellUrl(TEMPLARS_VERDICT)).toBe("https://www.wowhead.com/spell=85256");
  });

  it("builds an anchor with an id fallback label and escapes a supplied label", () => {
    expect(wowheadSpellLink(85256)).toBe(
      '<a href="https://www.wowhead.com/spell=85256">Spell #85256</a>',
    );
    expect(wowheadSpellLink(1, 'Fire & "Ice" <b>')).toBe(
      '<a href="https://www.wowhead.com/spell=1">Fire &amp; &quot;Ice&quot; &lt;b&gt;</a>',
    );
  });
});

describe("hard constraints: no committed asset, no network", () => {
  const packageRoot = join(import.meta.dirname, "..");

  it("commits no image / Blizzard art asset anywhere in the package", () => {
    const IMAGE_EXTENSIONS = new Set([
      ".blp",
      ".jpg",
      ".jpeg",
      ".png",
      ".gif",
      ".webp",
      ".tga",
      ".dds",
      ".ico",
      ".bmp",
      ".svg",
    ]);
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        if (entry === "node_modules" || entry === ".cache" || entry === "dist") continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
          continue;
        }
        const dot = entry.lastIndexOf(".");
        const ext = dot === -1 ? "" : entry.slice(dot).toLowerCase();
        if (IMAGE_EXTENSIONS.has(ext)) offenders.push(full);
      }
    };
    walk(packageRoot);
    expect(offenders, `image assets committed: ${offenders.join(", ")}`).toEqual([]);
  });

  it("the icon module does no network I/O — it emits strings, imports no fetcher", () => {
    const source = readFileSync(join(packageRoot, "src", "icon-attribution.ts"), "utf8");
    // No runtime fetch/HTTP client. (Host names appear only in string literals
    // we emit for the browser, never as a call from this module.)
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/require\(["']node:https?["']\)/);
    expect(source).not.toMatch(/from ["']node:https?["']/);
    expect(source).not.toMatch(/XMLHttpRequest/);
  });
});

/**
 * Icon resolution and Wowhead tooltip attribution (M3-05).
 *
 * `iconOf(id)` (M3-02) returns a spell's icon *FileDataID* — the raw
 * `SpellMisc.SpellIconFileDataID` a native/addon client renders directly. This
 * module turns that fact into something a *web* client can display, and pairs
 * it with the attribution the icon/tooltip source requires.
 *
 * Why not an image URL built from the FileDataID? The committed
 * `data/<game_version>/icons.json` holds only the FileDataID, never the icon
 * *name*. Blizzard's icon CDN (`wow.zamimg.com/images/wow/icons/…`) is keyed by
 * name, and resolving a FileDataID → name needs either the 142k-row
 * `ManifestInterfaceData` DB2 export (not committed — it is not a stored fact,
 * it is a media manifest) or a live `wago.tools/api/info/{fdid}` call
 * (forbidden from tests/CI; and we do not hit it at render time either). So the
 * offline, no-key, no-asset display path is the **Wowhead tooltip widget**: an
 * ordinary `<a href="https://www.wowhead.com/spell=<id>">` anchor that the
 * unmodified `tooltips.js` script iconises (draws the icon) and renders a
 * tooltip for, keyed by the spell id. That is the "external render URL … and an
 * attribution string instead of bundling images" the ticket calls for, and it
 * is why icon display and Wowhead attribution ship together. See
 * `docs/DATA_SOURCES.md` → "Icons" and "Wowhead tooltips".
 *
 * No Blizzard image asset is committed by this module; nothing here fetches
 * anything. It emits strings.
 */
import type { SpellResolver } from "@gse/core";

/** Base of a Wowhead spell page. The tooltip widget intercepts these anchors. */
export const WOWHEAD_SPELL_URL_BASE = "https://www.wowhead.com/spell=";

/**
 * The `src` of the official Wowhead tooltip loader — the one external script a
 * web client loads, unmodified, to iconise and tooltip spell anchors. A page
 * that draws icons loads exactly this URL (`docs/DATA_SOURCES.md` → "Wowhead
 * tooltips"); it is the src half of {@link WOWHEAD_TOOLTIP_SCRIPT}.
 */
export const WOWHEAD_TOOLTIP_SRC = "https://wow.zamimg.com/js/tooltips.js";

/**
 * The `whTooltips` config the loader reads before it runs. `iconizeLinks` is
 * what draws the spell icon in front of an anchor, so it must stay on for icon
 * display; the config half of {@link WOWHEAD_TOOLTIP_SCRIPT}.
 */
export const WOWHEAD_TOOLTIP_CONFIG = Object.freeze({
  colorLinks: true,
  iconizeLinks: true,
  renameLinks: true,
});

/**
 * The Wowhead tooltip loader, verbatim from the official install page
 * (`https://www.wowhead.com/tooltips`, confirmed 2026-09-13, see
 * `docs/DATA_SOURCES.md` → "Wowhead tooltips"). The terms require the
 * **unmodified** script; embed this string as-is. `iconizeLinks` is what draws
 * the spell icon in front of an anchor, so it must stay on for icon display.
 */
export const WOWHEAD_TOOLTIP_SCRIPT =
  "<script>const whTooltips = {colorLinks: true, iconizeLinks: true, renameLinks: true};</script>\n" +
  '<script src="https://wow.zamimg.com/js/tooltips.js"></script>';

/**
 * Plain-text credit to show near any tooltip-enabled UI. `docs/DATA_SOURCES.md`
 * records that no separate visible-attribution string is *mandated* by Wowhead's
 * documented install step, and resolves the doubt in favour of a plain-text
 * credit — this is that credit.
 */
export const WOWHEAD_ATTRIBUTION_TEXT = "Spell data, icons and tooltips provided by Wowhead.";

/** A spell id resolved to a displayable icon reference plus its attribution. */
export interface ResolvedSpellIcon {
  /** The spell id this was resolved from. */
  spellId: number;
  /**
   * The icon FileDataID (`SpellMisc.SpellIconFileDataID`) — what a native/addon
   * client renders directly, and the stable key a future name-resolution step
   * would use. Not an image URL; the web display path is {@link linkMarkup}.
   */
  iconFileId: number;
  /** The external Wowhead render URL for this spell (no key, no asset). */
  wowheadUrl: string;
  /**
   * Anchor markup the Wowhead widget iconises (draws the icon) and renders a
   * tooltip for. Requires {@link WOWHEAD_TOOLTIP_SCRIPT} on the page. The label
   * is the spell's display name when the version knows it, else `Spell #<id>`.
   */
  linkMarkup: string;
  /** The plain-text credit to show near the tooltip-enabled UI. */
  attribution: string;
}

/** The external Wowhead render URL for a spell id (does not check it exists). */
export function wowheadSpellUrl(spellId: number): string {
  return `${WOWHEAD_SPELL_URL_BASE}${spellId}`;
}

/**
 * Escape a string for safe interpolation into HTML text/attribute content.
 * Spell names come from committed game data, but a display name can carry `&`
 * or an apostrophe (e.g. "Templar's Verdict"), so escape rather than assume.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * A Wowhead anchor for `spellId` the tooltip widget iconises and renders. The
 * label defaults to `Spell #<id>`; pass the display name for a nicer link (the
 * widget replaces it when `renameLinks` is on, but a meaningful fallback shows
 * before the script loads and if it is blocked).
 */
export function wowheadSpellLink(spellId: number, label?: string): string {
  const text = escapeHtml(label ?? `Spell #${spellId}`);
  return `<a href="${wowheadSpellUrl(spellId)}">${text}</a>`;
}

/**
 * Resolve a spell id to a displayable icon reference plus its Wowhead
 * attribution, over a {@link SpellResolver} (from `@gse/wow-data`'s
 * `createSpellResolver`, i.e. a named `game_version`).
 *
 * Returns `undefined` when the version's data holds no icon for the id — the
 * resolver reports only what a version holds; it never guesses an icon.
 */
export function resolveSpellIcon(
  resolver: SpellResolver,
  spellId: number,
): ResolvedSpellIcon | undefined {
  const iconFileId = resolver.iconOf(spellId);
  if (iconFileId === undefined) return undefined;

  const name = resolver.nameOf(spellId);
  return {
    spellId,
    iconFileId,
    wowheadUrl: wowheadSpellUrl(spellId),
    linkMarkup: wowheadSpellLink(spellId, name),
    attribution: WOWHEAD_ATTRIBUTION_TEXT,
  };
}

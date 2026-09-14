/**
 * WCAG 2.1 relative luminance and contrast ratio.
 *
 * Implemented here rather than pulled in as a dependency so the contrast test
 * and the tokens ship together: a token file that claims AA has to be able to
 * prove it in the same package.
 *
 * Reference: WCAG 2.1, "relative luminance" and "contrast ratio".
 */

/** WCAG AA for normal-size text. */
export const AA_NORMAL_TEXT = 4.5;
/** WCAG AA for large text (>= 18.66px bold, or >= 24px). */
export const AA_LARGE_TEXT = 3;
/** WCAG AA for user-interface components and graphical objects. */
export const AA_NON_TEXT = 3;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `"#0B0D10"` or `"#abc"` → `[r, g, b]`, each 0–255. */
export function parseHex(hex: string): [number, number, number] {
  if (!HEX.test(hex)) {
    throw new TypeError(`Not a hex colour: ${JSON.stringify(hex)}`);
  }
  const body = hex.slice(1);
  const full =
    body.length === 3
      ? body
          .split("")
          .map((char) => char + char)
          .join("")
      : body;
  const value = Number.parseInt(full, 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

function channelLuminance(channel8Bit: number): number {
  const channel = channel8Bit / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** WCAG contrast ratio between two opaque colours, 1 to 21. Order does not matter. */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Does this foreground meet a threshold on this background? */
export function meetsContrast(
  foreground: string,
  background: string,
  threshold: number = AA_NORMAL_TEXT,
): boolean {
  return contrastRatio(foreground, background) >= threshold;
}

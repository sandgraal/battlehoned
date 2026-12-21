/**
 * `@gse/ui-tokens` — the only place a colour is written down.
 *
 * Dark theme by default; class colours with an accessible-on-dark variant for
 * every class. `apps/web` renders these as CSS custom properties, so a colour
 * is defined once and proved once.
 */
export * from "./contrast";
export * from "./theme";
export * from "./class-colors";

import { CLASS_COLORS } from "./class-colors";
import { cssVariableName, THEME } from "./theme";

/**
 * Every token as a `{ "--gse-…": "#…" }` map, ready to hand to a `style`
 * attribute. Generated rather than hand-written so the stylesheet cannot drift
 * from the tokens the contrast test grades.
 */
export function themeCustomProperties(): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const [token, value] of Object.entries(THEME)) {
    properties[cssVariableName(token)] = value;
  }
  for (const { classId, brand, onDark } of Object.values(CLASS_COLORS)) {
    properties[`--gse-class-${classId}`] = brand;
    properties[`--gse-class-${classId}-on-dark`] = onDark;
  }
  return properties;
}

/** The same tokens as CSS declarations, for a stylesheet or documentation. */
export function themeCssVariables(): string {
  return Object.entries(themeCustomProperties())
    .map(([name, value]) => `${name}: ${value};`)
    .join("\n  ");
}

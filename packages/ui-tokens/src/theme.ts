/**
 * Dark theme tokens.
 *
 * Dark is the default and, for now, the only theme (`docs/PRODUCT.md`,
 * principle 7 — WoW-native visual language). Nothing in the app hard-codes a
 * hex; every colour comes from here, and every text token is proved against
 * every background token by `tests/contrast.test.ts`.
 */

/** Surfaces text can sit on. Every text token must pass AA on all of them. */
export const BACKGROUNDS = {
  /** The page. */
  background: "#0B0D10",
  /** Cards, panels, the export box. */
  surface: "#14171C",
  /** Raised rows, hover states, table headers. */
  surfaceRaised: "#1C2027",
} as const;

/** Text and icon colours. */
export const FOREGROUNDS = {
  /** Body text and headings. */
  text: "#F2F5F9",
  /** Secondary text: captions, help, provenance notes. Still AA. */
  textMuted: "#A8B2C1",
  /** Links, focus rings, the primary action. */
  accent: "#7AA2F7",
  /** Validator errors (`E_…`). */
  danger: "#FF6B6B",
  /** Validator warnings (`W_…`) and "unverified" badges. */
  warning: "#FFB454",
  /** "Validated, imports cleanly". */
  success: "#5BD68B",
} as const;

/**
 * Lines and dividers. These are not text and are held to the
 * non-text AA threshold (3:1) only where they carry meaning.
 */
export const BORDERS = {
  border: "#2A303A",
  borderStrong: "#3A424F",
  /** The focus ring. Must be visible against every background. */
  focus: "#7AA2F7",
} as const;

export const THEME = {
  ...BACKGROUNDS,
  ...FOREGROUNDS,
  ...BORDERS,
} as const;

export type ThemeToken = keyof typeof THEME;
export type BackgroundToken = keyof typeof BACKGROUNDS;
export type ForegroundToken = keyof typeof FOREGROUNDS;

/** CSS custom-property name for a token: `text` → `--gse-text`. */
export function cssVariableName(token: string): string {
  return `--gse-${token.replace(/[A-Z]/g, (char) => `-${char.toLowerCase()}`)}`;
}

import { CLASSES } from "@gse/wow-data";
import { describe, expect, it } from "vitest";

import {
  AA_NON_TEXT,
  AA_NORMAL_TEXT,
  BACKGROUNDS,
  CLASS_COLORS,
  contrastRatio,
  FOREGROUNDS,
  parseHex,
  relativeLuminance,
  themeCssVariables,
  themeCustomProperties,
  THEME,
} from "../src/index";

const backgrounds = Object.entries(BACKGROUNDS);

describe("contrast maths", () => {
  it("matches the WCAG reference values", () => {
    expect(contrastRatio("#FFFFFF", "#000000")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
    // Symmetric, and short hex is the same colour as long hex.
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#fff", "#000")).toBeCloseTo(21, 5);
    expect(relativeLuminance("#000000")).toBe(0);
    expect(relativeLuminance("#FFFFFF")).toBeCloseTo(1, 5);
  });

  it("rejects anything that is not a hex colour", () => {
    expect(() => parseHex("rgb(0,0,0)")).toThrow(TypeError);
    expect(() => parseHex("#12345")).toThrow(TypeError);
  });
});

describe("dark theme tokens", () => {
  it("is all valid hex", () => {
    for (const [token, value] of Object.entries(THEME)) {
      expect(() => parseHex(value), token).not.toThrow();
    }
  });

  it("meets AA for every text token on every background", () => {
    for (const [fgName, fg] of Object.entries(FOREGROUNDS)) {
      for (const [bgName, bg] of backgrounds) {
        const ratio = contrastRatio(fg, bg);
        expect(
          ratio,
          `${fgName} (${fg}) on ${bgName} (${bg}) is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }
  });

  it("keeps the focus ring visible on every background", () => {
    for (const [bgName, bg] of backgrounds) {
      const ratio = contrastRatio(THEME.focus, bg);
      expect(ratio, `focus on ${bgName} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
        AA_NON_TEXT,
      );
    }
  });

  it("orders the surfaces from darkest to lightest", () => {
    expect(relativeLuminance(BACKGROUNDS.background)).toBeLessThan(
      relativeLuminance(BACKGROUNDS.surface),
    );
    expect(relativeLuminance(BACKGROUNDS.surface)).toBeLessThan(
      relativeLuminance(BACKGROUNDS.surfaceRaised),
    );
  });
});

describe("class colours", () => {
  it("covers every class id 1–13, and no others", () => {
    const ids = Object.values(CLASS_COLORS)
      .map((entry) => entry.classId)
      .sort((a, b) => a - b);
    expect(ids).toEqual(CLASSES.map((entry) => entry.classId));
  });

  it("meets AA on every background with its onDark variant", () => {
    for (const wowClass of CLASSES) {
      const color = CLASS_COLORS[wowClass.classId];
      expect(color, wowClass.name).toBeDefined();
      for (const [bgName, bg] of backgrounds) {
        const ratio = contrastRatio(color!.onDark, bg);
        expect(
          ratio,
          `${wowClass.name} onDark ${color!.onDark} on ${bgName} is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_NORMAL_TEXT);
      }
    }
  });

  /**
   * `brand` is Blizzard's colour and is decorative: a stripe, a swatch, a
   * chart fill, always beside the class name in text. It is deliberately NOT
   * held to 3:1 — Death Knight `#C41E3A` is 2.80:1 on the raised surface and
   * we are not going to repaint Blizzard's red. Anything where the colour
   * carries the meaning uses `onDark`, which the test above grades at AA.
   */
  it("keeps the brand colour visibly distinct from every background", () => {
    for (const wowClass of CLASSES) {
      const color = CLASS_COLORS[wowClass.classId]!;
      for (const [bgName, bg] of backgrounds) {
        const ratio = contrastRatio(color.brand, bg);
        expect(
          ratio,
          `${wowClass.name} brand ${color.brand} on ${bgName} is ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThan(2);
      }
    }
  });

  it("gives every class a distinguishable colour", () => {
    const onDark = Object.values(CLASS_COLORS).map((entry) => entry.onDark);
    expect(new Set(onDark).size).toBe(onDark.length);
  });
});

describe("custom properties", () => {
  it("names a property for every theme token and every class", () => {
    const properties = themeCustomProperties();
    expect(properties["--gse-background"]).toBe(BACKGROUNDS.background);
    expect(properties["--gse-text-muted"]).toBe(FOREGROUNDS.textMuted);
    expect(properties["--gse-surface-raised"]).toBe(BACKGROUNDS.surfaceRaised);
    for (const wowClass of CLASSES) {
      const color = CLASS_COLORS[wowClass.classId]!;
      expect(properties[`--gse-class-${wowClass.classId}`]).toBe(color.brand);
      expect(properties[`--gse-class-${wowClass.classId}-on-dark`]).toBe(color.onDark);
    }
    expect(Object.keys(properties)).toHaveLength(Object.keys(THEME).length + CLASSES.length * 2);
  });

  it("renders the same tokens as CSS declarations", () => {
    const css = themeCssVariables();
    expect(css).toContain(`--gse-background: ${BACKGROUNDS.background};`);
    expect(css).toContain("--gse-class-13-on-dark:");
  });
});

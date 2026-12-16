import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// The text tokens of globals.css against every ground they are drawn on, in
// both themes, the scrim over the worst pixel the art could put behind it.
const css = readFileSync(new URL("../../src/app/globals.css", import.meta.url), "utf8");

type Rgb = [number, number, number];

function tokens(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6}(?:[0-9a-f]{2})?);/g)].map((m) => [m[1], m[2]]),
  ) as Record<string, string>;
}

const dark = tokens(css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: light)")));
const lightStart = css.indexOf("@media (prefers-color-scheme: light)");
const light = { ...dark, ...tokens(css.slice(lightStart, css.indexOf("\n}", lightStart))) };

function rgb(hex: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}

/** A scrim (#rrggbbaa) composited over a picture's pixel. */
function over(hex: string, under: Rgb): Rgb {
  const a = parseInt(hex.slice(7, 9), 16) / 255;
  return rgb(hex).map((c, i) => c * a + (under[i] ?? 0) * (1 - a)) as Rgb;
}

function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = [
  "--text", "--muted", "--faint", "--accent", "--link", "--gold-2", "--ok",
  "--win", "--loss", "--draw", "--provisional", "--void", "--astral",
];

describe.each([
  ["dark", dark, [255, 255, 255] as Rgb],
  ["light", light, [0, 0, 0] as Rgb],
])("%s theme", (_name, theme, worstArt) => {
  const value = (token: string): string => {
    const found = theme[token];
    if (!found) throw new Error(`no ${token}`);
    return found;
  };
  const grounds: [string, Rgb][] = [
    ["scrim over art", over(value("--scrim"), worstArt)],
    ...["--surface", "--panel-2", "--hover", "--well", "--bar"].map((t) => [t, rgb(value(t))] as [string, Rgb]),
  ];

  it.each(TEXT)("%s reads at 4.5:1 on every ground", (token) => {
    for (const [name, ground] of grounds) {
      expect(contrast(rgb(value(token)), ground), `${token} on ${name}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("the primary button reads", () => {
    expect(contrast(rgb(value("--on-accent")), rgb(value("--accent-fill")))).toBeGreaterThanOrEqual(4.5);
  });

  it("the scrim is at least 0.92 opaque", () => {
    expect(parseInt(value("--scrim").slice(7, 9), 16) / 255).toBeGreaterThanOrEqual(0.92);
  });
});

// The character header over a picture: its own dark tokens, on the lightest
// stop of its shade over a white pixel.
describe("the pictured character header", () => {
  const sheet = readFileSync(new URL("../../src/app/c/character.css", import.meta.url), "utf8");
  const block = tokens(sheet.slice(sheet.indexOf(".char-hero-pictured {")).split("}")[0] ?? "");
  const shade = sheet.slice(sheet.indexOf(".char-hero-shade {")).split("}")[0] ?? "";
  const alphas = [...shade.matchAll(/\/ (0\.\d+)\)/g)].map((m) => Number(m[1]));
  const least = Math.min(...alphas);
  const ground = [8, 8, 12].map((c) => c * least + 255 * (1 - least)) as Rgb;

  it.each(["--text", "--muted", "--faint", "--accent", "--win", "--link"])("%s reads", (token) => {
    expect(alphas).toHaveLength(3);
    expect(contrast(rgb(block[token] ?? ""), ground)).toBeGreaterThanOrEqual(4.5);
  });
});

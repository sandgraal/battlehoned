// Probe from review of m30/13-site-leads-with-gear; reproduces the header's
// "More" entry (and, on a 1093 px Windows laptop at 125 %, Matches too) lying
// past the visible edge of the sideways-scrolling top row at desktop widths.
import { expect, test, type Page } from "@playwright/test";

/** How far the element's right edge sits past the visible right edge of the Site row (px). */
async function pastEdge(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const row = document.querySelector('nav[aria-label="Site"]');
    const el = row?.querySelector(sel) ?? null;
    if (!row || !el) return Number.NaN;
    return Math.round(el.getBoundingClientRect().right - row.getBoundingClientRect().right);
  }, selector);
}

for (const width of [1093, 1280, 1366, 1536]) {
  test(`at ${width} px the whole top row is in view, More included`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/characters");
    // Positive control: the first entry is fully in view.
    expect(await pastEdge(page, ":scope > a:first-child")).toBeLessThanOrEqual(0);
    // The defect: More is past the row's visible edge (cut, or hidden until scrolled).
    expect(await pastEdge(page, '[data-testid="more-button"]')).toBeLessThanOrEqual(0);
  });
}

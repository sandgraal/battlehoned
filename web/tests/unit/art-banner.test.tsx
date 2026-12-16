import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import gearRow from "../../fixtures/character/level-30/char-gear.json";
import { CharacterBanner } from "@/components/character/Banner";
import { banner } from "@/lib/character";
import { readReport } from "@/lib/reports";

// The banner uses the pinned background picture, else the class's, else the class colour (M27-06, M28-02).
const report = readReport("char gear", gearRow.body);
if (!report) throw new Error("fixture does not read");
const b = banner(report);

describe("the banner's art", () => {
  it("shows the pinned picture behind a shade, with the name still in the page", () => {
    const html = renderToStaticMarkup(
      <CharacterBanner banner={b} buttons={[]} synced={null} art="https://x.supabase.co/s/pic?t=1" />,
    );
    expect(html).toContain('src="https://x.supabase.co/s/pic?t=1"');
    expect(html).toContain("char-hero-shade");
    expect(html).toContain("Sandgraal Rizzen");
  });
  it("shows the class's backdrop without a pin", () => {
    const html = renderToStaticMarkup(<CharacterBanner banner={b} buttons={[]} synced={null} />);
    expect(html).toContain('src="/art/class-warlock.webp"');
    expect(html).toContain("char-hero-shade");
  });
  it("has no picture element for a class with no backdrop", () => {
    const other = { ...b, classToken: null };
    const html = renderToStaticMarkup(<CharacterBanner banner={other} buttons={[]} synced={null} />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("char-hero-shade");
  });
});

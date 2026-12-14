import { describe, expect, it } from "vitest";

import robots from "@/app/robots";
import { SITE_NAME } from "@/lib/site";

describe("site rules", () => {
  it("the site's name contains neither WoW nor Warcraft (Blizzard's API terms)", () => {
    expect(SITE_NAME).not.toMatch(/wow|warcraft/i);
  });

  it("robots.txt disallows every path", () => {
    expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
  });
});

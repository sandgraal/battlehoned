import { describe, expect, it } from "vitest";

import robots from "@/app/robots";
import { OLD_HOSTS, REPO, SITE_ADDRESS, SITE_DESCRIPTION, SITE_NAME } from "@/lib/site";

describe("site rules", () => {
  it("the site's name contains neither WoW nor Warcraft (Blizzard's API terms)", () => {
    expect(SITE_NAME).not.toMatch(/wow|warcraft/i);
  });

  it("is Battlehoned, with the new address in one place and the old one listed", () => {
    expect(SITE_NAME).toBe("Battlehoned");
    expect(SITE_ADDRESS).toBe("https://battlehoned.com");
    expect(OLD_HOSTS).toEqual(["wowlab-peach.vercel.app"]);
    expect(REPO).toBe("sandgraal/battlehoned");
    expect(SITE_DESCRIPTION).not.toMatch(/twink|wowlab|wow\b|warcraft/i);
  });

  it("robots.txt disallows every path", () => {
    expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
  });
});

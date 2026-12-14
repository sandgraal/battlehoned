import { describe, expect, it } from "vitest";

import { isGameId, LINKS, profileNamespace, profilePath, siteUrl, wowheadItem } from "@/lib/links";

// src/generated/links.json is written by scripts/gen_web_links.py from the
// local tool's link_sites.toml; tests/scripts/test_gen_web_links.py checks it
// is current and that Python builds every example below the same way.

describe("the generated link data", () => {
  it("rebuilds every wowhead_item example byte for byte", () => {
    const examples = LINKS.examples.filter((e) => e.link === "wowhead_item");
    expect(examples.length).toBeGreaterThan(0);
    for (const e of examples) expect(wowheadItem(e.given.id)).toBe(e.address);
  });

  it("accepts every twink_planner example as a ForeverTwinking address", () => {
    const examples = LINKS.examples.filter((e) => e.link === "twink_planner");
    expect(examples.length).toBeGreaterThan(0);
    for (const e of examples) expect(siteUrl(e.address, "forevertwinking")).toBe(e.address);
  });

  it("names the profile API's namespace and path for the site's game", () => {
    expect(profileNamespace("eu")).toBe("profile-forever-eu");
    expect(profilePath("sandgraal", "rizzen")).toBe("/profile/wow/character/sandgraal-rizzen");
  });
});

describe("siteUrl", () => {
  it("keeps an https address on exactly the site's origin", () => {
    expect(siteUrl("https://www.wowhead.com/forever/item=4344", "wowhead")).toBe(
      "https://www.wowhead.com/forever/item=4344",
    );
  });

  it.each([
    ["http://www.wowhead.com/forever/item=1", "plain http"],
    ["https://wowhead.com/forever/item=1", "another host"],
    ["https://www.wowhead.com.evil.example/item=1", "a look-alike host"],
    ["https://user:pw@www.wowhead.com/item=1", "a user name"],
    ["https://www.wowhead.com:8443/item=1", "a port"],
    ["javascript:alert(1)", "a script address"],
    ["https://www.wowhead.com/forever/item=1 x", "not written back unchanged"],
    ["", "empty"],
  ])("refuses %s (%s)", (url) => {
    expect(siteUrl(url, "wowhead")).toBeNull();
  });

  it("refuses a Wowhead address offered as ForeverTwinking's", () => {
    expect(siteUrl("https://www.wowhead.com/forever/item=1", "forevertwinking")).toBeNull();
  });
});

describe("wowheadItem", () => {
  it("builds nothing for an id the game does not use", () => {
    for (const id of [0, -1, 1.5, 2 ** 31, Number.NaN, "4344", null]) {
      expect(isGameId(id)).toBe(false);
      expect(wowheadItem(id)).toBeNull();
    }
  });
});

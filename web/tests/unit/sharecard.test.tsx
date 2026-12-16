import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ShareCardImage } from "@/components/ShareCardImage";
import { demoSummaries } from "@/lib/data";
import { toPublicRecap } from "@/lib/privacy";
import { cardText, fontHas, shareCard } from "@/lib/sharecard";
import { publicRecapFromRow } from "@/lib/validate";

import { constructedRow } from "./rows";

// ADR-0050 decision 7: the share card shows the player's own figures only,
// and never an opponent's or a killer's name.

const matches = demoSummaries();
const names = [
  ...new Set(matches.flatMap((m) => [...m.opponents.map((o) => o.name), ...m.killed_by.map((d) => d.killer_name)])),
];

describe("the share card's content", () => {
  it("the fixtures name opponents and killers, so the checks below can fail", () => {
    expect(names.length).toBeGreaterThan(3);
    expect(matches.some((m) => m.killed_by.length > 0)).toBe(true);
  });

  it.each(matches.map((m) => [m.match_id, m] as const))(
    "%s: the card data and the rendered card hold no opponent or killer name",
    (_id, m) => {
      const card = shareCard(toPublicRecap(m));
      const html = renderToStaticMarkup(<ShareCardImage card={card} />);
      for (const text of [JSON.stringify(card), html]) {
        for (const name of names) {
          if (name === m.player.name) continue;
          expect(text).not.toContain(name);
        }
      }
      // ...and it shows the player's own figures.
      expect(card.name).toBe(m.player.name);
      expect(html).toContain(m.player.name);
      expect(html).toContain(m.map);
      expect(html).toContain(m.stats.damage.toLocaleString("en-US"));
      expect(html).toContain(m.stats.healing.toLocaleString("en-US"));
      expect(card.figures.map((f) => f.label)).toEqual(["Killing blows", "Deaths", "Damage", "Healing"]);
      expect(card.figures.map((f) => f.value)).toEqual(
        [m.stats.killing_blows, m.stats.deaths, m.stats.damage, m.stats.healing].map((n) =>
          n.toLocaleString("en-US"),
        ),
      );
      expect(html).toContain(m.status === "provisional" ? "Provisional" : "Final");
    },
  );

  it("names the character only when it is claimed", () => {
    const claimed = shareCard(publicRecapFromRow(constructedRow()));
    expect(claimed.name).toBe("Tinkerspark");
    const unclaimed = shareCard(
      publicRecapFromRow({ ...constructedRow(), character_claimed: false }),
    );
    expect(unclaimed.name).toBeNull();
    const html = renderToStaticMarkup(<ShareCardImage card={unclaimed} />);
    expect(html).not.toContain("Tinkerspark");
    expect(html).toContain("An unclaimed character");
  });

  it("a match sent with no level says so on the card, never null or undefined", () => {
    // Constructed: the old matches M26-42 sends with the level marked unknown;
    // the character's level now (29) is not borrowed for it.
    const row = { ...constructedRow(), level: null, bracket: null };
    const recap = publicRecapFromRow(row);
    expect(recap.player.level).toBeNull();
    const card = shareCard(recap);
    expect(card.levelNote).toBe("level unknown");
    const html = renderToStaticMarkup(<ShareCardImage card={card} />);
    expect(html).toContain("Warsong Gulch · level unknown");
    expect(html).not.toMatch(/undefined|null/);
    // A known level or bracket adds no note.
    expect(shareCard(publicRecapFromRow(constructedRow())).levelNote).toBeNull();
  });

  it("a database row carrying opponent and killer names puts neither on the card", () => {
    // Constructed: a row a broken view might return, with private fields.
    const leaky = {
      ...constructedRow(),
      opponents: [{ name: "Grimfang" }],
      killers: [{ name: "Duskmantle" }],
      summary: { killers: [{ name: "Duskmantle" }] },
    };
    const card = shareCard(publicRecapFromRow(leaky));
    const html = renderToStaticMarkup(<ShareCardImage card={card} />);
    for (const text of [JSON.stringify(card), html]) {
      expect(text).not.toContain("Grimfang");
      expect(text).not.toContain("Duskmantle");
    }
  });
});

describe("card text", () => {
  it("shows a control or bidi character as its code, never applies it", () => {
    expect(cardText("Tinker\u202espark")).toBe("Tinker[U+202E]spark");
    expect(cardText("a\u0007b c")).toBe("a[U+0007]b[U+2028]c");
  });

  it("keeps what the bundled font draws and marks the rest, so nothing is fetched", () => {
    expect(cardText("Kärrä Ñoño Łódź")).toBe("Kärrä Ñoño Łódź");
    expect(cardText("Варсонг")).toBe("???????");
    expect(cardText("戦場")).toBe("??");
    expect(cardText("🔥")).toBe("?");
    for (const ch of cardText("x\u202ey Варсонг 🔥 Łódź")) {
      expect(fontHas(ch.codePointAt(0) ?? 0)).toBe(true);
    }
  });

  it("cuts long text with an ellipsis", () => {
    expect(cardText("a".repeat(50), 10)).toBe(`${"a".repeat(9)}…`);
    expect(cardText(42)).toBe("");
  });
});

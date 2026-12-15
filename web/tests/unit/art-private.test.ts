import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Art is for its owner's page only: no share card, public recap route or
// public API route may import it (M27-06).
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("art stays private", () => {
  const src = join(__dirname, "../../src");
  const guarded = [
    ...files(join(src, "app/r")),
    ...files(join(src, "components/share")),
    join(src, "lib/sharecard.ts"),
    join(src, "components/ShareCardImage.tsx"),
    join(src, "components/PublicRecapView.tsx"),
  ];
  it.each(guarded)("%s does not import art", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/components\/art|lib\/art|ArtSlot|player-art/);
  });
  it("only the owner's page, the art routes and the art files import art code", () => {
    const allowed = [
      "app/c/[id]/page.tsx",
      "app/api/art/route.ts",
      "app/api/art/pin/route.ts",
      "app/api/art/unpin/route.ts",
      "app/api/art/remove/route.ts",
      "components/art/ArtManager.tsx",
      "components/character/slots/Art.tsx",
      "lib/art.ts",
      "lib/artroutes.ts",
      "lib/artstorage.ts",
      "lib/playerstore.ts",
    ];
    const users = files(src)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /from "(@\/(lib\/art|components\/art|components\/character\/slots\/Art)\b[^"]*|\.\/art[a-z]*|\.\/model)"/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(src.length + 1));
    expect(users.filter((f) => !allowed.includes(f))).toEqual([]);
  });
  it("checks something", () => {
    expect(guarded.length).toBeGreaterThan(3);
  });
});

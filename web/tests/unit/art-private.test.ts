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
  it("checks something", () => {
    expect(guarded.length).toBeGreaterThan(3);
  });
});

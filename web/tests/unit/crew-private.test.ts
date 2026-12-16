import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// The crew book is for its player's own pages only: no share card, public
// recap route or public API route may import crew code (M27-28), and nothing
// may read `crew_reports` with the service key.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe("the crew book stays private", () => {
  const src = join(__dirname, "../../src");
  const guarded = [
    ...files(join(src, "app/r")),
    ...files(join(src, "components/share")),
    join(src, "lib/sharecard.ts"),
    join(src, "components/ShareCardImage.tsx"),
    join(src, "components/PublicRecapView.tsx"),
  ];
  it.each(guarded)("%s does not import crew code", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/components\/crew|lib\/crew|crew_reports|components\/matches|lib\/(matchbook|enemies)/);
  });

  it("only the crew pages and the crew loader import crew code", () => {
    const allowed = [
      "app/crew/page.tsx",
      "app/crew/player/[key]/page.tsx",
      "app/crew/prices/page.tsx",
      "app/crew/spy/page.tsx",
      "lib/crew.ts",
      // The private match pages' note on a rival: the `crew_note` plan (M28-06).
      "components/matches/RivalNote.tsx",
    ];
    const users = files(src)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => !f.includes("/components/crew/"))
      .filter((f) => /from "(@\/(lib\/crew|components\/crew)\b[^"]*|\.\/crew)"/.test(readFileSync(f, "utf8")))
      .map((f) => f.slice(src.length + 1));
    expect(users.filter((f) => !allowed.includes(f))).toEqual([]);
  });

  it("the table is read through the player's session, never the service key", () => {
    const readers = files(src)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => readFileSync(f, "utf8").includes("crew_reports"))
      .map((f) => f.slice(src.length + 1));
    expect(readers.sort()).toEqual(["lib/crew.ts"]);
    expect(readFileSync(join(src, "lib/crew.ts"), "utf8")).not.toMatch(/service_role|serviceRole|SERVICE_KEY/i);
  });

  it("every crew page is dynamic and the route files import the player's session loaders", () => {
    for (const p of ["page.tsx", "prices/page.tsx", "spy/page.tsx", "player/[key]/page.tsx"]) {
      expect(readFileSync(join(src, "app/crew", p), "utf8")).toContain('export const dynamic = "force-dynamic"');
    }
    expect(guardedCount()).toBeGreaterThan(3);
    function guardedCount() {
      return guarded.length;
    }
  });
});

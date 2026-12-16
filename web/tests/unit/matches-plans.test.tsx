import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { PlanSetup } from "@/lib/plans";

// The rival note's button (M28-06): both pages hand the plan setup down, so a
// signed-in player can queue the note.

let setup: PlanSetup = { kind: "on" };

vi.mock("@/lib/player", async (original) => ({
  ...(await original<typeof import("@/lib/player")>()),
  planSetup: () => Promise.resolve(setup),
}));
vi.mock("@/components/practice/Subhead", () => ({ characterName: () => Promise.resolve(null) }));

const Opponents = await import("@/app/c/[id]/opponents/page");
const Match = await import("@/app/c/[id]/matches/[match]/page");

const id = "sandgraal-rizzen";
const PAGES = [
  ["opponents", () => Opponents.default({ params: Promise.resolve({ id }) })],
  ["one match", () => Match.default({ params: Promise.resolve({ id, match: "demo-wsg-0006" }) })],
] as const;

describe.each(PAGES)("the rival note on %s", (_name, page) => {
  it("has its button when plans are on, and only the command when off", async () => {
    setup = { kind: "on" };
    const on = renderToStaticMarkup(await page());
    expect(on).toContain("Save the note</button>");
    setup = { kind: "off" };
    const off = renderToStaticMarkup(await page());
    expect(off).toContain('data-testid="rival-note"');
    expect(off).not.toContain("Save the note</button>");
  });
});

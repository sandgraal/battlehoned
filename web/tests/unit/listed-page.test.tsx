import { beforeEach, describe, expect, it, vi } from "vitest";

// The listed character's page in database mode: a name that is not in the
// player's own listed rows is a 404 and nothing is asked of Blizzard.

const { asked, roster } = vi.hoisted(() => ({
  asked: vi.fn(),
  roster: vi.fn(),
}));

vi.mock("@/lib/roster", () => ({ getRoster: roster }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("@/lib/listed", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/listed")>();
  return { ...real, gatedLookup: () => asked };
});

const { default: Page } = await import("../../src/app/characters/listed/[region]/[name]/page");

const props = (region: string, name: string) => ({
  params: Promise.resolve({ region, name }),
  searchParams: Promise.resolve({}),
});

beforeEach(() => {
  asked.mockReset();
  roster.mockReset();
  roster.mockResolvedValue({ kind: "ok", synced: [], listed: [{ region: "us", name: "Mine Own" }] });
});

describe("a listed character that is not the player's", () => {
  it("is a 404 and Blizzard is not asked", async () => {
    await expect(Page(props("us", "Someone%20Else"))).rejects.toMatchObject({ digest: expect.stringContaining("404") as unknown });
    expect(asked).not.toHaveBeenCalled();
  });

  it("is a 404 in another region too, and for a name that is not two names", async () => {
    await expect(Page(props("eu", "Mine%20Own"))).rejects.toMatchObject({ digest: expect.stringContaining("404") as unknown });
    await expect(Page(props("us", "Single"))).rejects.toMatchObject({ digest: expect.stringContaining("404") as unknown });
    expect(asked).not.toHaveBeenCalled();
  });

  it("asks once for a name that is the player's own", async () => {
    asked.mockResolvedValue({ status: "busy" });
    await Page(props("us", "Mine%20Own"));
    expect(asked).toHaveBeenCalledTimes(1);
  });
});
